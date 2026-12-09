#!/usr/bin/env node
'use strict';

/**
 * Live smoke test: boots nothing, expects the server to be running.
 *   npm start            (terminal 1)
 *   npm run smoke        (terminal 2)
 *
 * Hits every documented endpoint, prints status + a small sample, and exits
 * non-zero if any endpoint fails. A random-but-valid Solana address is used for
 * /api/portfolio: it almost certainly holds nothing, which is a correct result.
 */

const crypto = require('node:crypto');

const BASE = process.env.SMOKE_BASE_URL || `http://localhost:${process.env.PORT || 8140}`;
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function randomSolanaAddress() {
  let out = '';
  for (const byte of crypto.randomBytes(44)) out += BASE58[byte % BASE58.length];
  return out;
}

const clip = (value, limit = 420) => {
  const text = JSON.stringify(value);
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
};

async function hit(label, path, check, expectedStatus = 200) {
  const startedAt = Date.now();
  try {
    const response = await fetch(BASE + path, { signal: AbortSignal.timeout(60_000) });
    const body = await response.json().catch(() => null);
    const ms = Date.now() - startedAt;
    const statusOk = response.status === expectedStatus;
    const problem = statusOk ? check?.(body) : `expected HTTP ${expectedStatus}, got ${response.status}`;
    const status = problem ? 'FAIL' : 'PASS';
    console.log(`\n${status} ${label} — GET ${path} → ${response.status} in ${ms}ms (cache: ${response.headers.get('x-cache') ?? '-'})`);
    console.log(`  ${problem ? `problem: ${problem}` : `sample: ${clip(body?.sample ?? body)}`}`);
    return !problem;
  } catch (err) {
    console.log(`\nFAIL ${label} — GET ${path} → ${err.message}`);
    return false;
  }
}

(async () => {
  const address = randomSolanaAddress();
  const nonEmpty = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
  console.log(`COINCAST smoke test against ${BASE}`);
  console.log(`random wallet: ${address}`);

  const results = [];
  // Diisi oleh callback di bawah: dipakai untuk menguji token & NFT yang
  // memang sedang tampil di layar, bukan id yang di-hardcode dan bisa hilang.
  let lastGems = [];
  let lastNftId = null;
  results.push(await hit('health', '/api/health', (b) => {
    if (b.ok !== true) return 'health.ok is not true';
    b.sample = { ok: b.ok, gecko_says: b.gecko_says, latency_ms: b.latency_ms, has_api_key: b.has_api_key };
    return null;
  }));

  results.push(await hit('portfolio (random wallet)', `/api/portfolio?address=${address}`, (b) => {
    if (!Array.isArray(b.holdings)) return 'holdings is not an array';
    if (typeof b.total_value_usd !== 'number') return 'total_value_usd is not a number';
    b.sample = { address: b.address, total_value_usd: b.total_value_usd, holdings: b.holdings.length, meta: b.meta };
    return null;
  }));

  results.push(await hit('portfolio (known funded wallet)', `/api/portfolio?address=${nonEmpty}`, (b) => {
    if (!Array.isArray(b.holdings) || b.holdings.length === 0) return 'expected holdings for a funded wallet';
    b.sample = { total_value_usd: b.total_value_usd, holdings: b.holdings.length, top: b.holdings[0] };
    return null;
  }));

  results.push(await hit('volume', '/api/volume', (b) => {
    if (!(b.total_volume_24h_usd > 0)) return 'total_volume_24h_usd missing';
    if (!b.tokens?.[0]?.token_address) return 'top volume token missing Solana token_address';
    b.sample = {
      total_volume_24h_usd: b.total_volume_24h_usd,
      native_volume_24h_usd: b.native_volume_24h_usd,
      token_count: b.token_count,
      top: b.tokens?.[0],
    };
    return null;
  }));

  results.push(await hit('gems', '/api/gems', (b) => {
    if (!Array.isArray(b.gems)) return 'gems is not an array';
    // Setiap kartu wajib punya age_hours (null boleh) dan name yang tidak kosong:
    // field yang hilang itulah yang membuat frontend mencetak "undefined".
    for (const gem of b.gems) {
      if (!Object.prototype.hasOwnProperty.call(gem, 'age_hours')) return `gem ${gem.pool_address} has no age_hours key`;
      if (typeof gem.name !== 'string' || !gem.name.trim()) return `gem ${gem.pool_address} has an empty name`;
      if (gem.age_hours !== null && !Number.isFinite(gem.age_hours)) return `gem ${gem.pool_address} age_hours is not a number/null`;
    }
    b.sample = { count: b.count, pools_scanned: b.pools_scanned, first: b.gems[0] };
    lastGems = b.gems;
    return null;
  }));

  results.push(await hit('nfts', '/api/nfts', (b) => {
    if (!Array.isArray(b.collections) || b.collections.length === 0) return 'no collections returned';
    b.sample = { count: b.count, first: b.collections[0] };
    lastNftId = b.collections[0].id;
    return null;
  }));

  results.push(await hit('trends', '/api/trends', (b) => {
    if (!Array.isArray(b.trending)) return 'trending is not an array';
    if (!Array.isArray(b.signals)) return 'signals is not an array';
    // Kartu sinyal: name + description selalu string terisi, tidak pernah null.
    for (const card of [...b.signals, ...b.trending]) {
      if (typeof card.name !== 'string' || !card.name.trim()) return `card ${card.pool_address} has an empty name`;
      if (typeof card.description !== 'string' || !card.description.trim()) {
        return `card ${card.pool_address} has an empty description`;
      }
    }
    b.sample = { market: b.market, signals: b.signals.length, first_signal: b.signals[0], first_trending: b.trending[0] };
    return null;
  }));

  results.push(await hit('greed', '/api/greed', (b) => {
    if (!Number.isFinite(b.score) || b.score < 0 || b.score > 100) return `score out of range: ${b.score}`;
    if (typeof b.label !== 'string' || !b.label.trim()) return 'label is empty';
    if (typeof b.sentiment !== 'string' || !b.sentiment.trim()) return 'sentiment is empty';
    if (b.source !== 'CoinGecko Fear and Greed Index') return `unexpected source: ${b.source}`;
    if (!b.updated_at) return 'updated_at missing';
    if (!Array.isArray(b.history)) return 'history is not an array';
    // Chart CoinGecko bisa cuma 6 hari tepat setelah ganti hari UTC; server
    // menambal dengan nilai hari ini. Jadi 1..7 item semuanya sah.
    if (b.history.length < 1) return 'history is empty';
    if (b.history.length > 7) return `history has ${b.history.length} items, expected 1..7`;
    for (let i = 0; i < b.history.length; i++) {
      const point = b.history[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(point.date ?? '')) return `history date is not YYYY-MM-DD: ${point.date}`;
      if (i > 0 && point.date <= b.history[i - 1].date) {
        return `history dates not strictly chronological: ${b.history[i - 1].date} -> ${point.date}`;
      }
      if (!Number.isFinite(point.value) || point.value < 0 || point.value > 100) {
        return `history value out of range on ${point.date}: ${point.value}`;
      }
      if (typeof point.sentiment !== 'string' || !point.sentiment.trim()) {
        return `history sentiment is empty on ${point.date}`;
      }
    }
    const todayUtc = new Date().toISOString().slice(0, 10);
    const lastDate = b.history[b.history.length - 1]?.date;
    if (lastDate !== todayUtc) return `expected latest history date ${todayUtc}, got ${lastDate}`;
    b.sample = { ...b };
    return null;
  }));

  // Token yang sudah terdaftar di CoinGecko (BONK) dan satu token dari kartu
  // gems (sering belum terdaftar, jadi jalur GeckoTerminal yang diuji).
  const unlisted = lastGems?.[0]?.base_token_address;
  results.push(await hit('token (listed)', `/api/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`, (b) => {
    const missing = ['address', 'name', 'symbol', 'logo', 'links', 'price_usd', 'fdv_usd', 'market_cap_usd', 'volume_24h_usd', 'pool_created_at', 'age_hours', 'holders']
      .filter((key) => !Object.prototype.hasOwnProperty.call(b, key));
    if (missing.length) return `missing keys: ${missing.join(', ')}`;
    b.sample = { ...b };
    return null;
  }));

  if (unlisted) {
    results.push(await hit('token (from gems)', `/api/token/${unlisted}`, (b) => {
      if (!b.name && !b.symbol) return 'no name and no symbol';
      if (b.holders !== null && !Number.isFinite(b.holders)) return 'holders is neither a number nor null';
      b.sample = { ...b };
      return null;
    }));
  }

  results.push(await hit('nft detail', `/api/nfts/${lastNftId}`, (b) => {
    const missing = ['id', 'name', 'symbol', 'image', 'creator', 'floor_price_usd', 'floor_price_native', 'volume_24h_usd', 'market_cap_usd', 'total_supply', 'owners']
      .filter((key) => !Object.prototype.hasOwnProperty.call(b, key));
    if (missing.length) return `missing keys: ${missing.join(', ')}`;
    b.sample = { ...b };
    return null;
  }));

  results.push(await hit('bad address → 400', '/api/portfolio?address=not-a-wallet', (b) => {
    if (b?.error?.code !== 'INVALID_ADDRESS') return `expected INVALID_ADDRESS, got ${clip(b, 120)}`;
    b.sample = b.error;
    return null;
  }, 400));

  results.push(await hit('solana actions manifest', '/actions.json', (b) => {
    if (!Array.isArray(b?.rules) || !b.rules.length) return 'rules array missing in /actions.json';
    b.sample = { ...b };
    return null;
  }));

  results.push(await hit('solana blink metadata (BONK)', '/api/actions/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', (b) => {
    if (b?.type !== 'action' || !b?.title || !b?.description) return `invalid ActionGetResponse: ${clip(b, 120)}`;
    if (!Array.isArray(b?.links?.actions) || !b.links.actions.length) return 'links.actions missing on BONK blink';
    b.sample = { title: b.title, label: b.label, actions: b.links.actions.length };
    return null;
  }));

  results.push(await hit('token 7d chart (BONK)', '/api/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/chart', (b) => {
    if (!Array.isArray(b?.candles) || b.candles.length < 2) return 'candles array too short';
    for (let i = 0; i < b.candles.length; i++) {
      const ts = b.candles[i][0];
      if (!Number.isFinite(ts) || ts < 1e12) return `expected ms timestamp at index ${i}, got ${ts}`;
      if (i > 0 && ts < b.candles[i - 1][0]) return `candles not sorted oldest->newest at index ${i}`;
    }
    b.sample = { count: b.candles.length, first_ts: b.candles[0][0], last_ts: b.candles[b.candles.length - 1][0] };
    return null;
  }));

  results.push(await hit('jupiter swap quote (BONK)', '/api/swap/quote?outputMint=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263&amountSol=0.1', (b) => {
    if (!b?.out_raw || !(Number(b.out_raw) > 0)) return `missing out_raw in quote: ${clip(b, 120)}`;
    if (!b?.quote_response?.outAmount) return 'quote_response missing';
    b.sample = { in_sol: b.in_sol, out_ui_amount: b.out_ui_amount, routes: b.routes, impact: b.price_impact_pct };
    return null;
  }));

  results.push(await hit('all market global overview', '/api/market/global', (b) => {
    if (!(b?.overview?.total_market_cap_usd > 0)) return 'overview.total_market_cap_usd missing';
    if (!Array.isArray(b?.top_coins) || b.top_coins.length < 20) return 'top_coins missing or too short';
    if (!Array.isArray(b?.gainers) || b.gainers.length === 0) return 'gainers missing';
    if (!Array.isArray(b?.most_traded) || b.most_traded.length === 0) return 'most_traded missing';
    const solRow = b.top_coins.find((c) => c.id === 'solana');
    if (!solRow || !solRow.is_solana_spotlight) return 'solana row missing or not marked is_solana_spotlight';
    b.sample = { overview: b.overview, top_1: b.top_coins[0]?.id, sol_spotlight: solRow.is_solana_spotlight };
    return null;
  }));

  results.push(await hit('global coin detail (bitcoin)', '/api/coin/bitcoin', (b) => {
    if (b?.id !== 'bitcoin' || !(b?.price_usd > 0) || !(b?.market_cap_usd > 0)) return `invalid bitcoin payload: ${clip(b, 120)}`;
    b.sample = { id: b.id, rank: b.rank, price_usd: b.price_usd, market_cap_usd: b.market_cap_usd, ath_usd: b.ath_usd };
    return null;
  }));

  results.push(await hit('global coin 7d chart (bitcoin)', '/api/coin/bitcoin/chart', (b) => {
    if (!Array.isArray(b?.candles) || b.candles.length < 2) return 'bitcoin candles missing or too short';
    for (let i = 1; i < b.candles.length; i++) {
      if (b.candles[i][0] < b.candles[i - 1][0]) return `bitcoin candles not chronological at ${i}`;
    }
    b.sample = { id: b.id, candles: b.candles.length };
    return null;
  }));

  // Non-JSON static & share preview icon checks
  async function hitRaw(label, path, verify) {
    const startedAt = Date.now();
    try {
      const response = await fetch(BASE + path, { signal: AbortSignal.timeout(20_000) });
      const buf = Buffer.from(await response.arrayBuffer());
      const ms = Date.now() - startedAt;
      const problem = response.status === 200 ? verify(response, buf) : `expected HTTP 200, got ${response.status}`;
      const status = problem ? 'FAIL' : 'PASS';
      console.log(`\n${status} ${label} — GET ${path} → ${response.status} in ${ms}ms (${response.headers.get('content-type')}, ${buf.length}B)`);
      if (problem) console.log(`  problem: ${problem}`);
      return !problem;
    } catch (err) {
      console.log(`\nFAIL ${label} — GET ${path} → ${err.message}`);
      return false;
    }
  }

  let fallbackBytes = 0;
  results.push(await hitRaw('monochrome browser favicon svg', '/icon.svg', (res, buf) => {
    const svg = buf.toString('utf8');
    if (!/image\/svg\+xml/i.test(res.headers.get('content-type') || '')) return 'expected image/svg+xml';
    if (/#0284c7|#14b8a6/i.test(svg)) return 'old blue/teal gradient still present in icon.svg';
    return null;
  }));

  results.push(await hitRaw('monochrome fallback png icon', '/icon-512.png', (res, buf) => {
    if (!/image\/png/i.test(res.headers.get('content-type') || '')) return 'expected image/png';
    if (buf.length < 1000) return 'icon-512.png unexpectedly small';
    fallbackBytes = buf.length;
    return null;
  }));

  results.push(await hitRaw('blink share html uses BONK coin icon', '/blink/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', (_res, buf) => {
    const html = buf.toString('utf8');
    if (!html.includes('/share/icon/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263.png')) {
      return 'blink HTML missing /share/icon/token/<BONK>.png meta tag';
    }
    return null;
  }));

  results.push(await hitRaw('share icon proxy serves BONK logo', '/share/icon/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263.png', (res, buf) => {
    const ct = res.headers.get('content-type') || '';
    if (!/^image\//i.test(ct)) return `expected image/* content-type, got ${ct}`;
    if (buf.length < 500) return 'BONK share icon payload too small';
    if (fallbackBytes && buf.length === fallbackBytes) return 'served fallback icon instead of BONK coin logo';
    return null;
  }));

  results.push(await hitRaw('share icon proxy serves BTC logo', '/share/icon/coin/bitcoin.png', (res, buf) => {
    const ct = res.headers.get('content-type') || '';
    if (!/^image\//i.test(ct)) return `expected image/* content-type, got ${ct}`;
    if (buf.length < 500) return 'BTC share icon payload too small';
    if (fallbackBytes && buf.length === fallbackBytes) return 'served fallback icon instead of BTC coin logo';
    return null;
  }));

  // P0 Safety Scanner honesty assertions (null safety / null liquidity must never false-positive as Clear Forecast or $0)
  results.push((() => {
    const { summarizeTokenSafety } = require('../solana_actions');
    const noSafety = summarizeTokenSafety({ reserve_in_usd: 150_000, safety: null });
    const nullLiq = summarizeTokenSafety({
      reserve_in_usd: null,
      safety: { mint_authority: false, freeze_authority: false, is_honeypot: null },
    });
    const verifiedSafe = summarizeTokenSafety({
      reserve_in_usd: 150_000,
      safety: { mint_authority: false, freeze_authority: false, is_honeypot: null },
    });
    let problem = null;
    if (noSafety.level !== 'unknown' || noSafety.badge !== 'Insufficient Data') {
      problem = `expected Insufficient Data when safety=null, got ${JSON.stringify(noSafety)}`;
    } else if (nullLiq.level !== 'unknown' || /\$0\b/.test(nullLiq.summary)) {
      problem = `expected Insufficient Data (not $0) when reserve_in_usd=null, got ${JSON.stringify(nullLiq)}`;
    } else if (verifiedSafe.level !== 'safe' || verifiedSafe.badge !== 'Clear Forecast') {
      problem = `expected Clear Forecast when authorities=false & liq=150k, got ${JSON.stringify(verifiedSafe)}`;
    }
    console.log(`\n${problem ? 'FAIL' : 'PASS'} P0 safety tri-state & null-liquidity guard — summarizeTokenSafety()`);
    if (problem) console.log(`  problem: ${problem}`);
    return !problem;
  })());

  // P1 Rate-limit & abuse-protection checks
  results.push(await hitRaw('P1 API rate-limit headers present', '/api/alerts/status', (res) => {
    const limit = Number(res.headers.get('ratelimit-limit'));
    const rem = Number(res.headers.get('ratelimit-remaining'));
    if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(rem)) {
      return `missing RateLimit-* headers (limit=${res.headers.get('ratelimit-limit')})`;
    }
    return null;
  }));

  results.push(await (async () => {
    const startedAt = Date.now();
    try {
      const res = await fetch(BASE + '/api/swap/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTransaction: '' }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = await res.json().catch(() => null);
      const ms = Date.now() - startedAt;
      const limit = res.headers.get('ratelimit-limit');
      const ok = res.status === 400 && body?.error?.code === 'INVALID_SIGNED_TX' && limit === '12';
      console.log(`\n${ok ? 'PASS' : 'FAIL'} P1 swap/send payload guard & 12/min rate limit — POST /api/swap/send → ${res.status} in ${ms}ms (limit: ${limit})`);
      return ok;
    } catch (err) {
      console.log(`\nFAIL P1 swap/send payload guard — ${err.message}`);
      return false;
    }
  })());

  results.push(await (async () => {
    const startedAt = Date.now();
    try {
      const res = await fetch(BASE + '/api/alerts/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: '@testchannel', text: 'smoke test' }),
        signal: AbortSignal.timeout(10_000),
      });
      const ms = Date.now() - startedAt;
      const limit = res.headers.get('ratelimit-limit');
      const ok = [400, 401, 403].includes(res.status) && limit === '5';
      console.log(`\n${ok ? 'PASS' : 'FAIL'} P1 telegram endpoint locked & 5/min rate limit — POST /api/alerts/telegram → ${res.status} in ${ms}ms (limit: ${limit})`);
      return ok;
    } catch (err) {
      console.log(`\nFAIL P1 telegram endpoint lock — ${err.message}`);
      return false;
    }
  })());

  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
