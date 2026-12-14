'use strict';

/**
 * Every CoinGecko call COINCAST makes, plus the shaping that turns raw
 * CoinGecko Pro & Onchain payloads into the flat objects `web/` consumes.
 *
 * Rules baked in here:
 *  - The API key lives only in process.env.COINGECKO_API_KEY and is only ever
 *    put in the x-cg-pro-api-key header. It is never logged, echoed in errors,
 *    or included in a response body.
 *  - Numbers come back as numbers (CoinGecko sends most of them as strings).
 *  - Anything missing stays null. We never invent a price, a market cap or a
 *    forecast: a signal is computed from real observations and labelled as one.
 */

const BASE_URL = 'https://pro-api.coingecko.com/api/v3';
const SOLANA_RPC_URL = String(process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com').trim();
const SOLANA_RPC_TIMEOUT_MS = 4_000;
const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_DELAY_MS = 600;

class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
  }
}

function readApiKey() {
  const key = process.env.COINGECKO_API_KEY;
  if (!key || !key.trim()) {
    throw new UpstreamError('COINGECKO_API_KEY is not set on the server', 503);
  }
  return key.trim();
}

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Whole hours since an ISO timestamp, rounded down. null when it is missing or unparsable. */
function hoursSince(createdAt) {
  if (!createdAt) return null;
  const startedAt = new Date(createdAt).getTime();
  if (!Number.isFinite(startedAt)) return null;
  return Math.max(0, Math.floor((Date.now() - startedAt) / 3_600_000));
}

const trimNumber = (value, digits) => String(Number(value.toFixed(digits)));

/** 1240000 → "1.24 million USD". Used in human sentences, never in numeric fields. */
function formatUsdShort(value) {
  const n = num(value);
  if (n === null) return null;
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${trimNumber(n / 1_000_000_000, 2)} billion USD`;
  if (abs >= 1_000_000) return `${trimNumber(n / 1_000_000, 2)} million USD`;
  if (abs >= 1_000) return `${trimNumber(n / 1_000, 1)} thousand USD`;
  return `${Math.round(n)} USD`;
}

function formatPctShort(value) {
  const n = num(value);
  if (n === null) return null;
  const abs = Math.abs(n);
  return trimNumber(abs, abs < 10 ? 1 : 0);
}

/** Display name that is never empty and never the literal "Unknown pool"/"undefined". */
function displayName(pool) {
  const junk = new Set(['unknown pool', 'undefined', 'null', 'unknown']);
  for (const candidate of [pool.base_name, pool.base_symbol, pool.name]) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (trimmed && !junk.has(trimmed.toLowerCase())) return trimmed;
  }
  return 'Token';
}

/**
 * One Indonesian sentence built only from numbers we actually have. The card
 * needs a description even when age or price change is missing, so the last
 * branch is a neutral observation instead of an empty string.
 */
function describePool(pool) {
  const volume = formatUsdShort(pool.volume_24h_usd);
  const age = num(pool.age_hours);

  if (age !== null && age <= 48) {
    const ageText = age < 1 ? 'less than 1 hour old' : `${Math.round(age)} hours old`;
    return `New coin, ${ageText}, 24h volume ${volume ?? 'not yet recorded'}.`;
  }

  const change = num(pool.change_24h_pct);
  const direction = change === null ? null : change > 0.5 ? 'up' : change < -0.5 ? 'down' : 'flat';
  if (direction === 'flat' && volume) return `Price stable over 24h, 24h volume ${volume}.`;
  if (direction && volume) {
    return `Price ${direction} ${formatPctShort(change)}% in 24h, 24h volume ${volume}.`;
  }
  if (volume) return `24h volume ${volume}.`;
  if (pool.reserve_in_usd !== null) return `Pool liquidity ${formatUsdShort(pool.reserve_in_usd)}.`;
  return 'Market data still limited; watch volume and liquidity.';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function cgGet(path, params = {}, attempt = 0) {
  const key = readApiKey();
  const url = new URL(BASE_URL + path);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, String(value));
  }

  let response;
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json', 'x-cg-pro-api-key': key },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (cause) {
    if (attempt === 0) {
      await sleep(RETRY_DELAY_MS);
      return cgGet(path, params, 1);
    }
    throw new UpstreamError(`CoinGecko request failed (${path}): ${cause.name}`, 504);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let detail = body.slice(0, 200);
    try {
      detail = JSON.parse(body)?.status?.error_message ?? detail;
    } catch {
      /* plain-text error body, keep it */
    }
    const retryable = response.status === 429 || response.status >= 500;
    if (retryable && attempt === 0) {
      await sleep(RETRY_DELAY_MS);
      return cgGet(path, params, 1);
    }
    const status = response.status === 404 ? 404 : response.status === 429 ? 429 : 502;
    throw new UpstreamError(`CoinGecko ${response.status} on ${path}: ${detail}`, status);
  }

  return response.json();
}

/** Direct Solana JSON-RPC mint query used only when CoinGecko lacks authority fields. */
async function rpcSolanaMintInfo(address) {
  if (!address || address === NATIVE_SOL_SYSTEM) return null;
  const response = await fetch(SOLANA_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getAccountInfo',
      params: [address, { encoding: 'jsonParsed' }],
    }),
    signal: AbortSignal.timeout(SOLANA_RPC_TIMEOUT_MS),
  });
  if (!response.ok) return null;
  const payload = await response.json();
  const parsed = payload?.result?.value?.data?.parsed;
  if (!parsed || parsed.type !== 'mint' || !parsed.info) return null;
  return {
    mint_authority: Boolean(parsed.info.mintAuthority),
    freeze_authority: Boolean(parsed.info.freezeAuthority),
  };
}

/* ------------------------------------------------------------------ */
/* Raw endpoints                                                       */
/* ------------------------------------------------------------------ */

const ping = () => cgGet('/ping');

const walletBalances = (address, { network = 'solana', page = 1, perPage = 100 } = {}) =>
  cgGet(`/onchain/wallets/${encodeURIComponent(address)}/balances`, {
    networks: network,
    page,
    per_page: perPage,
  });

const coinMarkets = ({ category, ids, order = 'volume_desc', perPage = 250, page = 1, vsCurrency = 'usd' }) =>
  cgGet('/coins/markets', {
    vs_currency: vsCurrency,
    ids,
    category,
    order,
    per_page: perPage,
    page,
    price_change_percentage: '1h,24h,7d',
  });

const coinCategories = () => cgGet('/coins/categories');
const coinsListWithPlatform = () => cgGet('/coins/list', { include_platform: 'true' });

const newPools = (page = 1, network = 'solana') =>
  cgGet(`/onchain/networks/${network}/new_pools`, { page, include: 'base_token,quote_token,dex' });

const megaFilter = ({
  page = 1,
  sort = 'h24_volume_usd_desc',
  network = 'solana',
  fdvUsdMin,
  maxPoolAgeHours,
  minReserveUsd,
  minVolumeUsd,
} = {}) =>
  cgGet('/onchain/pools/megafilter', {
    networks: network,
    sort,
    page,
    include: 'base_token,quote_token,dex',
    // Filter di server CoinGecko, bukan di sini: halaman 1..4 tanpa filter
    // didominasi pool lama ber-volume besar, jadi pool 48 jam terakhir tidak
    // pernah muncul di jendela hasil.
    fdv_usd_min: fdvUsdMin,
    pool_created_hour_max: maxPoolAgeHours,
    reserve_in_usd_min: minReserveUsd,
    h24_volume_usd_min: minVolumeUsd,
  });

const trendingPools = (page = 1, network = 'solana') =>
  cgGet(`/onchain/networks/${network}/trending_pools`, { page, include: 'base_token,quote_token,dex' });

const coinOhlc = (coinId, days = 1) =>
  cgGet(`/coins/${encodeURIComponent(coinId)}/ohlc`, { vs_currency: 'usd', days });

const nftMarkets = ({ platform = 'solana', order = 'h24_volume_usd_desc', perPage = 50, page = 1 } = {}) => {
  const params = { order, per_page: perPage, page };
  if (platform) params.asset_platform_id = platform;
  return cgGet('/nfts/markets', params);
};

const solMarketChart = ({ days = 365, interval = 'daily' } = {}) =>
  cgGet('/coins/solana/market_chart', { vs_currency: 'usd', days, interval });

/** Global market data. `data.fear_and_greed_index` is the platform-wide index. */
const globalMarket = () => cgGet('/global');

const coinById = (id) =>
  cgGet(`/coins/${encodeURIComponent(id)}`, {
    localization: 'false',
    tickers: 'false',
    market_data: 'true',
    community_data: 'false',
    developer_data: 'false',
    sparkline: 'false',
  });

/** Official Fear and Greed history: rows of [timestamp_ms, value, sentiment]. */
const greedChart = (days = 7) => cgGet('/global/fear_and_greed_chart', { days });

const coinContract = (address) => cgGet(`/coins/solana/contract/${encodeURIComponent(address)}`);

const nftById = (id) => cgGet(`/nfts/${encodeURIComponent(id)}`);

const walletPnl = (address, { network = 'solana', perPage = 300 } = {}) =>
  cgGet(`/onchain/wallets/${encodeURIComponent(address)}/pnl`, {
    networks: network,
    per_page: perPage,
  });

const onchainToken = (address) => cgGet(`/onchain/networks/solana/tokens/${encodeURIComponent(address)}`);

const onchainTokenInfo = (address) => cgGet(`/onchain/networks/solana/tokens/${encodeURIComponent(address)}/info`);

const onchainTokenPools = (address) =>
  cgGet(`/onchain/networks/solana/tokens/${encodeURIComponent(address)}/pools`, { page: 1, include: 'dex' });

const onchainSearchPools = (query, { network = 'solana', page = 1 } = {}) =>
  cgGet('/onchain/search/pools', {
    query,
    network,
    include: 'base_token,dex',
    page,
  });

const catalogSearch = (query) => cgGet('/search', { query });

const tokensMulti = (addresses) =>
  cgGet(`/onchain/networks/solana/tokens/multi/${encodeURIComponent(addresses)}`, {
    include: 'top_pools',
  });

const tokenOhlcvHour = (address, { aggregate = 4, limit = 42 } = {}) =>
  cgGet(`/onchain/networks/solana/tokens/${encodeURIComponent(address)}/ohlcv/hour`, {
    aggregate,
    limit,
  });

const rwaIssuers = () => cgGet('/rwas/issuers/list');
const rwaIssuer = (id) => cgGet(`/rwas/issuers/${encodeURIComponent(id)}`);

/* ------------------------------------------------------------------ */
/* Shared shaping helpers                                              */
/* ------------------------------------------------------------------ */

/**
 * Picks the first valid HTTP(S) image URL and rejects upstream
 * literal `"missing.png"` placeholders so fallback chains keep searching.
 */
function validImageUrl(...candidates) {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!/^https?:\/\//i.test(trimmed)) continue;
    if (/missing\.png/i.test(trimmed)) continue;
    return trimmed;
  }
  return null;
}

const SOLANA_ICON_URL = 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png';

/** Indexes a CoinGecko Onchain JSON:API `included` array so pools can be joined to tokens. */
function indexIncluded(included) {
  const map = new Map();
  for (const item of Array.isArray(included) ? included : []) map.set(item.id, item);
  return map;
}

function humanizePoolName(name) {
  return typeof name === 'string' ? name.replace(/\s*\/\s*/g, ' / ') : 'Unknown pool';
}

/**
 * One row per token, not per pool: the same pair often trades in several pools
 * and a consumer screen showing "STONK" twice looks broken. Keeps the pool with
 * the higher ranking value (usually 24h volume).
 */
function dedupeBy(items, keyOf, scoreOf) {
  const best = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const current = best.get(key);
    if (!current || (scoreOf(item) ?? -Infinity) > (scoreOf(current) ?? -Infinity)) best.set(key, item);
  }
  return [...best.values()];
}

function poolSummary(pool, included) {
  const attrs = pool?.attributes ?? {};
  const base = included.get(pool?.relationships?.base_token?.data?.id);
  const quote = included.get(pool?.relationships?.quote_token?.data?.id);
  const dex = included.get(pool?.relationships?.dex?.data?.id);
  const createdAt = attrs.pool_created_at ?? null;

  return {
    pool_address: attrs.address ?? null,
    name: humanizePoolName(attrs.name),
    base_symbol: base?.attributes?.symbol ?? null,
    base_name: base?.attributes?.name ?? null,
    base_token_address: base?.attributes?.address ?? null,
    quote_symbol: quote?.attributes?.symbol ?? null,
    image: validImageUrl(base?.attributes?.image_url),
    coingecko_coin_id: base?.attributes?.coingecko_coin_id ?? null,
    dex: dex?.attributes?.name ?? dex?.id ?? null,
    created_at: createdAt,
    age_hours: createdAt ? round((Date.now() - new Date(createdAt).getTime()) / 3_600_000, 1) : null,
    fdv_usd: num(attrs.fdv_usd),
    market_cap_usd: num(attrs.market_cap_usd),
    reserve_in_usd: num(attrs.reserve_in_usd),
    volume_24h_usd: num(attrs.volume_usd?.h24),
    volume_1h_usd: num(attrs.volume_usd?.h1),
    price_usd: num(attrs.base_token_price_usd),
    change_24h_pct: num(attrs.price_change_percentage?.h24),
    change_1h_pct: num(attrs.price_change_percentage?.h1),
    buys_24h: num(attrs.transactions?.h24?.buys),
    sells_24h: num(attrs.transactions?.h24?.sells),
    url: attrs.address ? `https://solscan.io/account/${attrs.address}` : null,
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/portfolio                                                  */
/* ------------------------------------------------------------------ */

const MAX_HOLDINGS = 100; // pokok yang ditampilkan; sisanya dihitung di total
const HOLDINGS_PAGE_SIZE = 100; // batas maksimum per_page dari CoinGecko
const MAX_HOLDING_PAGES = 3; // 300 baris cukup untuk wallet konsumen

/**
 * CoinGecko membatasi 50 baris per halaman kalau `per_page` tidak dikirim, dan
 * wallet aktif bisa punya ribuan token kecil. Ambil beberapa halaman (urut nilai
 * terbesar dulu dari CoinGecko) supaya "holdings lain" tidak hilang diam-diam.
 */
async function fetchBalances(address) {
  const rows = [];
  let firstAttrs = {};
  let total = null;

  for (let page = 1; page <= MAX_HOLDING_PAGES; page += 1) {
    const payload = await walletBalances(address, { page, perPage: HOLDINGS_PAGE_SIZE });
    const attrs = payload?.data?.attributes ?? {};
    if (page === 1) firstAttrs = attrs;
    total = num(attrs.total_holdings) ?? total;
    const batch = Array.isArray(attrs.balances) ? attrs.balances : [];
    rows.push(...batch);
    if (batch.length < HOLDINGS_PAGE_SIZE) break;
    if (total !== null && rows.length >= total) break;
  }

  return { attrs: firstAttrs, rows, total };
}

async function getPortfolio(address) {
  const { attrs, rows, total } = await fetchBalances(address);
  const totalValue = num(attrs.total_value_usd);
  const totalHoldings = total ?? rows.length;

  // The same coin can appear several times: the wallet may hold multiple token
  // accounts of one mint, and pagination pages can repeat a token. Merge by
  // contract address (sum balances, fill missing price/value/change).
  const mergedRows = [];
  const byAddr = new Map();
  for (const token of rows) {
    const key = token.address || null;
    if (!key) {
      mergedRows.push(token);
      continue;
    }
    const prev = byAddr.get(key);
    if (!prev) {
      byAddr.set(key, token);
      mergedRows.push(token);
      continue;
    }
    const b1 = num(prev.balance);
    const b2 = num(token.balance);
    const v1 = num(prev.value_usd);
    const v2 = num(token.value_usd);
    prev.balance = b1 !== null && b2 !== null ? b1 + b2 : (b1 ?? b2);
    prev.value_usd = v1 !== null && v2 !== null ? v1 + v2 : (v1 ?? v2);
    prev.price_usd = num(prev.price_usd) ?? num(token.price_usd);
    prev.total_reserve_in_usd = num(prev.total_reserve_in_usd) ?? num(token.total_reserve_in_usd);
    prev.h24_price_change_percentage =
      num(prev.h24_price_change_percentage) ?? num(token.h24_price_change_percentage);
    prev.symbol = prev.symbol ?? token.symbol;
    prev.name = prev.name ?? token.name;
    prev.coingecko_coin_id = prev.coingecko_coin_id ?? token.coingecko_coin_id;
  }

  const holdings = mergedRows
    // Empty token accounts (balance exactly 0) add noise, not information.
    .filter((token) => !(num(token.balance) === 0 && (num(token.value_usd) ?? 0) === 0))
    .map((token) => {
      const addr = token.address ?? null;
      const sym = token.symbol ?? null;
      const valUsd = num(token.value_usd);
      const resUsd = num(token.total_reserve_in_usd);
      const spoof = isSpoofedCanonicalMint(sym, addr);
      const illiquid = spoof || valUsd === null || (resUsd !== null && resUsd < 100);
      return {
        symbol: sym,
        name: token.name ?? null,
        token_address: addr,
        token_type: token.token_type ?? null,
        coingecko_id: token.coingecko_coin_id ?? null,
        image:
          addr === '11111111111111111111111111111111' ||
          addr === 'So11111111111111111111111111111111111111112'
            ? SOLANA_ICON_URL
            : spoof
              ? null
              : validImageUrl(token.image_url, token.logo),
        balance: num(token.balance),
        price_usd: spoof ? null : num(token.price_usd),
        value_usd: spoof ? null : valUsd,
        reserve_in_usd: resUsd,
        change_24h_pct: spoof ? null : num(token.h24_price_change_percentage),
        is_spoof_symbol: spoof,
        is_unpriced_or_illiquid: illiquid,
      };
    })
    // Priced liquid positions first (largest USD value first), followed by dust / unpriced / spoof tokens.
    .sort((a, b) => {
      if (a.is_unpriced_or_illiquid !== b.is_unpriced_or_illiquid) {
        return a.is_unpriced_or_illiquid ? 1 : -1;
      }
      return (b.value_usd ?? -1) - (a.value_usd ?? -1);
    });

  const shown = holdings.slice(0, MAX_HOLDINGS).map((holding) => ({
    ...holding,
    share_pct:
      totalValue && totalValue > 0 && holding.value_usd !== null
        ? round((holding.value_usd / totalValue) * 100, 2)
        : null,
  }));

  return {
    address: attrs.wallet_address ?? address,
    network: 'solana',
    total_value_usd: totalValue ?? holdings.reduce((sum, h) => sum + (h.value_usd ?? 0), 0),
    total_holdings: totalHoldings,
    holdings_with_value: holdings.filter((h) => (h.value_usd ?? 0) > 0).length,
    shown: shown.length,
    truncated: totalHoldings > shown.length,
    holdings: shown,
    updated_at: attrs.networks?.[0]?.last_updated_at ?? null,
    note: 'Read-only balances for fungible SPL tokens on Solana. NFT holdings are not included by CoinGecko.',
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/volume                                                     */
/* ------------------------------------------------------------------ */

// Category `solana-ecosystem` mixes in tokens that are merely listed on Solana
// (USDT, USDC, LINK…). These symbols are stripped out of the "native" number so
// the app can show both figures honestly instead of pretending the category is
// pure Solana activity.
const STABLECOINS = new Set(['USDT', 'USDC', 'USDS', 'USD1', 'DAI', 'FDUSD', 'PYUSD', 'USDE', 'EURC', 'USDG']);
const MAX_TOKENS = 25;
const SOLANA_MINT_MAP_TTL_MS = 6 * 3_600_000;
const PLATFORM_COLD_WAIT_MS = 1_500;

// Canonical Solana contract addresses for major tickers commonly spoofed by scam airdrops & fake pools.
const CANONICAL_SOLANA_SYMBOL_MINTS = new Map([
  ['SOL', new Set(['11111111111111111111111111111111', 'So11111111111111111111111111111111111111112'])],
  ['WSOL', new Set(['So11111111111111111111111111111111111111112'])],
  ['USDC', new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'])],
  ['USDT', new Set(['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'])],
  ['PYUSD', new Set(['2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'])],
  ['USDS', new Set(['USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA'])],
  ['USD1', new Set(['USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB'])],
  ['EURC', new Set(['HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr'])],
]);

// Regulated fiat-backed stablecoin mints where issuer mint/freeze authority is standard compliance, not a rug flag.
const REGULATED_STABLECOIN_MINTS = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // Circle USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // Tether USDT
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PayPal PYUSD
  'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA', // Sky USDS
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', // USD1
  'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', // Circle EURC
]);

let cachedRwaMap = null;
let cachedRwaAt = 0;
let lastSolSpot = { price_usd: null, change_24h_pct: null, ts: 0 };

function recordSolSpot(priceUsd, change24hPct = null) {
  const p = num(priceUsd);
  if (p !== null && p > 0) {
    lastSolSpot = {
      price_usd: p,
      change_24h_pct: num(change24hPct) ?? lastSolSpot.change_24h_pct,
      ts: Date.now(),
    };
  }
}

async function getLiveSolSpot() {
  if (lastSolSpot.price_usd && Date.now() - lastSolSpot.ts < 60_000) {
    return lastSolSpot;
  }
  try {
    const rows = await coinMarkets({ ids: 'solana', perPage: 1, page: 1 });
    const sol = Array.isArray(rows) ? rows[0] : null;
    if (sol) {
      recordSolSpot(sol.current_price, sol.price_change_percentage_24h_in_currency);
    }
  } catch {
    /* keep previous lastSolSpot if available */
  }
  return lastSolSpot;
}

function isSpoofedCanonicalMint(symbol, address) {
  const sym = String(symbol ?? '').trim().toUpperCase();
  const allowed = CANONICAL_SOLANA_SYMBOL_MINTS.get(sym);
  if (!allowed || !address) return false;
  return !allowed.has(address);
}

function isRegulatedIssuerMint(address) {
  if (!address) return false;
  if (REGULATED_STABLECOIN_MINTS.has(address)) return true;
  if (cachedRwaMap && cachedRwaMap[address]) return true;
  return false;
}

const SEED_SOLANA_MINTS = [
  ['solana', 'So11111111111111111111111111111111111111112'],
  ['wrapped-solana', 'So11111111111111111111111111111111111111112'],
  ['tether', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'],
  ['usd-coin', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
  ['bonk', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
  ['jupiter-exchange-solana', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'],
  ['pump-fun', 'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn'],
  ['render-token', 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof'],
  ['dogwifcoin', 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'],
  ['raydium', '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R'],
  ['pyth-network', 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3'],
  ['jito-governance-token', 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL'],
  ['official-trump', '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN'],
  ['pudgy-penguins', '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv'],
  ['popcat', '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr'],
  ['grass', 'Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs'],
  ['paypal-usd', '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'],
  ['usds', 'USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA'],
  ['chainlink', 'CWE8jPTUYhdCTZYWPTe1o5DFqfdjzWKc9WKz6rSjQUdG'],
];

const SEED_SOLANA_NATIVE = [
  'solana',
  'wrapped-solana',
  'bonk',
  'jupiter-exchange-solana',
  'pump-fun',
  'render-token',
  'dogwifcoin',
  'raydium',
  'pyth-network',
  'jito-governance-token',
  'official-trump',
  'pudgy-penguins',
  'popcat',
  'grass',
  'helium',
  'fartcoin',
];

let solanaMintMapState = { map: null, nativeSet: null, expiresAt: 0, pending: null };

function buildSeedPlatformData() {
  return {
    map: new Map(SEED_SOLANA_MINTS),
    nativeSet: new Set(SEED_SOLANA_NATIVE),
  };
}

function refreshSolanaPlatformData() {
  if (solanaMintMapState.pending) return solanaMintMapState.pending;

  solanaMintMapState.pending = (async () => {
    try {
      const list = await coinsListWithPlatform();
      const { map, nativeSet } = buildSeedPlatformData();
      if (Array.isArray(list)) {
        for (const item of list) {
          const platforms = item?.platforms;
          const mint = platforms?.solana;
          if (item?.id && typeof mint === 'string' && mint.trim()) {
            map.set(item.id, mint.trim());
            const keys = Object.keys(platforms).filter((k) => k && typeof platforms[k] === 'string' && platforms[k].trim());
            if (keys[0] === 'solana') nativeSet.add(item.id);
          }
        }
      }
      solanaMintMapState = { map, nativeSet, expiresAt: Date.now() + SOLANA_MINT_MAP_TTL_MS, pending: null };
      return { map, nativeSet };
    } catch {
      solanaMintMapState.pending = null;
      if (solanaMintMapState.map) {
        return { map: solanaMintMapState.map, nativeSet: solanaMintMapState.nativeSet };
      }
      return buildSeedPlatformData();
    }
  })();

  return solanaMintMapState.pending;
}

async function getSolanaPlatformData() {
  const now = Date.now();
  if (solanaMintMapState.map) {
    // Stale-while-revalidate: never block user requests on 6h refresh of the 17k-coin platform list
    if (now >= solanaMintMapState.expiresAt && !solanaMintMapState.pending) {
      refreshSolanaPlatformData();
    }
    return { map: solanaMintMapState.map, nativeSet: solanaMintMapState.nativeSet };
  }

  const refreshPromise = refreshSolanaPlatformData();
  const timed = await Promise.race([
    refreshPromise,
    sleep(PLATFORM_COLD_WAIT_MS).then(() => null),
  ]);
  return timed || (solanaMintMapState.map
    ? { map: solanaMintMapState.map, nativeSet: solanaMintMapState.nativeSet }
    : buildSeedPlatformData());
}

async function getSolanaMintMap() {
  const { map } = await getSolanaPlatformData();
  return map;
}

async function getVolume() {
  const [markets, categories, mintMap] = await Promise.all([
    coinMarkets({ category: 'solana-ecosystem', order: 'volume_desc', perPage: 250, page: 1 }),
    coinCategories().catch(() => []),
    getSolanaMintMap(),
  ]);

  if (!Array.isArray(markets)) throw new UpstreamError('Unexpected /coins/markets payload');

  const totalVolume = markets.reduce((sum, coin) => sum + (num(coin.total_volume) ?? 0), 0);
  const nativeVolume = markets
    .filter((coin) => !STABLECOINS.has(String(coin.symbol ?? '').toUpperCase()))
    .reduce((sum, coin) => sum + (num(coin.total_volume) ?? 0), 0);

  const solMarketRow = markets.find((c) => c.id === 'solana');
  if (solMarketRow) {
    recordSolSpot(solMarketRow.current_price, solMarketRow.price_change_percentage_24h_in_currency);
  }

  const tokens = markets.slice(0, MAX_TOKENS).map((coin) => ({
    id: coin.id,
    token_address: mintMap.get(coin.id) ?? null,
    symbol: String(coin.symbol ?? '').toUpperCase(),
    name: coin.name,
    image: coin.image ?? null,
    price_usd: num(coin.current_price),
    market_cap_usd: num(coin.market_cap),
    volume_24h_usd: num(coin.total_volume),
    share_pct: totalVolume > 0 ? round(((num(coin.total_volume) ?? 0) / totalVolume) * 100, 2) : null,
    change_1h_pct: num(coin.price_change_percentage_1h_in_currency),
    change_24h_pct: num(coin.price_change_percentage_24h_in_currency),
    change_7d_pct: num(coin.price_change_percentage_7d_in_currency),
  }));

  const solanaCategories = (Array.isArray(categories) ? categories : [])
    .filter((category) => typeof category.id === 'string' && category.id.startsWith('solana'))
    .map((category) => ({
      id: category.id,
      name: category.name,
      market_cap_usd: num(category.market_cap),
      volume_24h_usd: num(category.volume_24h),
      market_cap_change_24h_pct: num(category.market_cap_change_24h),
    }));

  const marketCapTotal = markets.reduce((sum, coin) => sum + (num(coin.market_cap) ?? 0), 0);
  const rawEcosystem = solanaCategories.find((category) => category.id === 'solana-ecosystem') ?? null;
  // /coins/categories mengirim market_cap dan volume_24h bernilai null untuk
  // solana-ecosystem. Jangan tampilkan "null" ke UI: isi dari penjumlahan token
  // di kategori itu dan tandai `derived_from_tokens` supaya jelas asalnya.
  const ecosystemDerived =
    rawEcosystem === null || rawEcosystem.volume_24h_usd === null || rawEcosystem.market_cap_usd === null;
  const ecosystem = {
    id: rawEcosystem?.id ?? 'solana-ecosystem',
    name: rawEcosystem?.name ?? 'Solana Ecosystem',
    volume_24h_usd: rawEcosystem?.volume_24h_usd ?? round(totalVolume, 2),
    market_cap_usd: rawEcosystem?.market_cap_usd ?? round(marketCapTotal, 2),
    market_cap_change_24h_pct: rawEcosystem?.market_cap_change_24h_pct ?? null,
    derived_from_tokens: ecosystemDerived,
  };

  return {
    total_volume_24h_usd: round(totalVolume, 2),
    native_volume_24h_usd: round(nativeVolume, 2),
    stablecoin_volume_24h_usd: round(totalVolume - nativeVolume, 2),
    token_count: markets.length,
    top_gainer_change_24h_pct: markets.reduce((best, coin) => {
      const change = num(coin.price_change_percentage_24h_in_currency);
      return change !== null && (best === null || change > best) ? change : best;
    }, null),
    category: ecosystem,
    related_categories: solanaCategories
      .filter((category) => category.id !== 'solana-ecosystem')
      .sort((a, b) => (b.volume_24h_usd ?? 0) - (a.volume_24h_usd ?? 0))
      .slice(0, 8),
    tokens,
    note: 'Total includes multi-chain assets on Solana; Native excludes stablecoins.',
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/market/global + GET /api/coin/:id (+ chart & multi)        */
/* ------------------------------------------------------------------ */

const GLOBAL_MARKET_FETCH = 150;
const GLOBAL_TOP_COINS = 50;
const GLOBAL_GAINERS_LIMIT = 25;
const GLOBAL_VOLUME_LIMIT = 25;

function shapeGlobalMarketCoin(coin, mintMap, nativeSet) {
  const sym = String(coin.symbol ?? '').toUpperCase();
  const solMint = mintMap.get(coin.id) ?? null;
  const isSolSpotlight = nativeSet.has(coin.id);
  return {
    id: coin.id,
    symbol: sym,
    name: coin.name ?? sym,
    image: validImageUrl(coin.image),
    rank: num(coin.market_cap_rank),
    price_usd: num(coin.current_price),
    market_cap_usd: num(coin.market_cap),
    fdv_usd: num(coin.fully_diluted_valuation),
    volume_24h_usd: num(coin.total_volume),
    high_24h_usd: num(coin.high_24h),
    low_24h_usd: num(coin.low_24h),
    ath_usd: num(coin.ath),
    ath_change_pct: num(coin.ath_change_percentage),
    change_1h_pct: num(coin.price_change_percentage_1h_in_currency),
    change_24h_pct: num(coin.price_change_percentage_24h_in_currency),
    change_7d_pct: num(coin.price_change_percentage_7d_in_currency),
    solana_address: solMint,
    is_solana_spotlight: isSolSpotlight,
  };
}

async function getGlobalMarket() {
  const [globalRes, markets, platformData] = await Promise.all([
    globalMarket(),
    coinMarkets({ order: 'market_cap_desc', perPage: GLOBAL_MARKET_FETCH, page: 1 }),
    getSolanaPlatformData(),
  ]);

  if (!Array.isArray(markets)) throw new UpstreamError('Unexpected /coins/markets payload');
  const gData = globalRes?.data ?? {};
  const { map: mintMap, nativeSet } = platformData;

  const solGlobalRow = markets.find((c) => c.id === 'solana');
  if (solGlobalRow) {
    recordSolSpot(solGlobalRow.current_price, solGlobalRow.price_change_percentage_24h_in_currency);
  }

  const shaped = markets.map((c) => shapeGlobalMarketCoin(c, mintMap, nativeSet));
  const topCoins = shaped.slice(0, GLOBAL_TOP_COINS);
  const gainers = [...shaped]
    .filter((c) => !STABLECOINS.has(c.symbol) && c.change_24h_pct !== null)
    .sort((a, b) => (b.change_24h_pct ?? -Infinity) - (a.change_24h_pct ?? -Infinity))
    .slice(0, GLOBAL_GAINERS_LIMIT);
  const mostTraded = [...shaped]
    .filter((c) => (c.volume_24h_usd ?? 0) > 0)
    .sort((a, b) => (b.volume_24h_usd ?? 0) - (a.volume_24h_usd ?? 0))
    .slice(0, GLOBAL_VOLUME_LIMIT);

  return {
    overview: {
      total_market_cap_usd: num(gData.total_market_cap?.usd),
      total_volume_24h_usd: num(gData.total_volume?.usd),
      market_cap_change_24h_pct: num(gData.market_cap_change_percentage_24h_usd),
      btc_dominance_pct: round(num(gData.market_cap_percentage?.btc), 2),
      eth_dominance_pct: round(num(gData.market_cap_percentage?.eth), 2),
      sol_dominance_pct: round(num(gData.market_cap_percentage?.sol), 2),
      active_cryptocurrencies: num(gData.active_cryptocurrencies),
      markets: num(gData.markets),
    },
    top_coins: topCoins,
    gainers,
    most_traded: mostTraded,
    updated_at: new Date().toISOString(),
    note: 'Global cryptocurrency market overview powered by CoinGecko API. Solana-native assets remain highlighted for instant on-chain inspection.',
  };
}

function pickPrimaryCategory(categories) {
  if (!Array.isArray(categories)) return null;
  const ignore = /holdings|portfolio|alleged|ftx|alameda|multicoin|pantera|coinbase ventures|binance labs|index/i;
  return categories.find((c) => typeof c === 'string' && c.trim() && !ignore.test(c)) ?? categories[0] ?? null;
}

function resolveTrueFdv({ price, rawMcap, rawFdv, totalSupply, maxSupply, circSupply }) {
  const supplyBasis = maxSupply ?? totalSupply;
  if (
    price !== null &&
    price > 0 &&
    supplyBasis !== null &&
    supplyBasis > 0 &&
    (rawFdv === null ||
      (rawMcap !== null &&
        Math.abs(rawFdv - rawMcap) <= Math.max(1, rawMcap * 0.0005) &&
        circSupply !== null &&
        circSupply > 0 &&
        supplyBasis > circSupply * 1.005))
  ) {
    return round(price * supplyBasis, 2);
  }
  return rawFdv;
}

async function getCoin(id) {
  const [coin, platformData] = await Promise.all([
    coinById(id),
    getSolanaPlatformData(),
  ]);
  if (!coin || typeof coin !== 'object' || !coin.id) {
    throw new UpstreamError(`Coin ${id} not found`, 404);
  }
  const market = coin.market_data ?? {};
  const homepage = Array.isArray(coin.links?.homepage)
    ? coin.links.homepage.find((u) => typeof u === 'string' && u.trim()) ?? null
    : null;
  const explorer = Array.isArray(coin.links?.blockchain_site)
    ? coin.links.blockchain_site.find((u) => typeof u === 'string' && u.trim()) ?? null
    : null;
  const twitterHandle = typeof coin.links?.twitter_screen_name === 'string' && coin.links.twitter_screen_name.trim()
    ? coin.links.twitter_screen_name.trim()
    : null;
  const rawSolMint = typeof coin.platforms?.solana === 'string' && coin.platforms.solana.trim()
    ? coin.platforms.solana.trim()
    : (platformData.map.get(coin.id) ?? (coin.id === 'solana' ? NATIVE_SOL_SYSTEM : null));
  const isSolanaSpotlight =
    coin.id === 'solana' ||
    coin.id === 'wrapped-solana' ||
    coin.asset_platform_id === 'solana' ||
    platformData.nativeSet.has(coin.id);

  let solInfoAttrs = null;
  let solPoolAttrs = null;
  let solDexName = null;
  let solRpcMint = null;
  const lookupSolMint = rawSolMint ? resolveMintAddress(rawSolMint) : null;
  if (lookupSolMint) {
    const [cgInfo, cgPools] = await Promise.all([
      onchainTokenInfo(lookupSolMint).catch(() => null),
      onchainTokenPools(lookupSolMint).catch(() => null),
    ]);
    solInfoAttrs = cgInfo?.data?.attributes ?? null;
    solPoolAttrs = topPoolAttributes(cgPools);
    const poolRows = Array.isArray(cgPools?.data) ? cgPools.data : [];
    const poolIncluded = indexIncluded(cgPools?.included);
    const poolWithAge =
      poolRows.find((row) => typeof row?.attributes?.pool_created_at === 'string' && row.attributes.pool_created_at) ??
      poolRows[0];
    solDexName = poolIncluded.get(poolWithAge?.relationships?.dex?.data?.id)?.attributes?.name ?? null;
    if (!solInfoAttrs || (parseTriFlag(solInfoAttrs.mint_authority) === null && parseTriFlag(solInfoAttrs.freeze_authority) === null)) {
      solRpcMint = await rpcSolanaMintInfo(lookupSolMint).catch(() => null);
    }
  }

  const safetyAttrs = solInfoAttrs || solRpcMint
    ? {
        ...(solInfoAttrs || {}),
        mint_authority: solInfoAttrs?.mint_authority ?? solRpcMint?.mint_authority ?? null,
        freeze_authority: solInfoAttrs?.freeze_authority ?? solRpcMint?.freeze_authority ?? null,
      }
    : null;

  const priceUsd = num(market.current_price?.usd);
  const rawMcap = num(market.market_cap?.usd);
  const rawFdv = num(market.fully_diluted_valuation?.usd);
  const circSupply = num(market.circulating_supply);
  const totalSupply = num(market.total_supply);
  const maxSupply = num(market.max_supply);
  const poolCreatedAt = solPoolAttrs?.pool_created_at ?? null;
  if (rawSolMint && (!cachedRwaMap || Date.now() - cachedRwaAt > 30 * 60_000)) {
    await getRwas().catch(() => null);
  }

  return {
    id: coin.id,
    address: rawSolMint,
    name: coin.name ?? coin.id,
    symbol: coin.symbol ? String(coin.symbol).toUpperCase() : null,
    logo: validImageUrl(coin.image?.large, coin.image?.small, coin.image?.thumb),
    rank: num(coin.market_cap_rank),
    category: pickPrimaryCategory(coin.categories),
    asset_platform_id: coin.asset_platform_id ?? null,
    solana_address: rawSolMint,
    is_solana_spotlight: isSolanaSpotlight,
    dex: solDexName,
    price_usd: priceUsd,
    change_24h_pct: num(market.price_change_percentage_24h),
    change_7d_pct: num(market.price_change_percentage_7d),
    market_cap_usd: rawMcap,
    fdv_usd: resolveTrueFdv({ price: priceUsd, rawMcap, rawFdv, totalSupply, maxSupply, circSupply }),
    volume_24h_usd: num(market.total_volume?.usd),
    reserve_in_usd: num(solPoolAttrs?.reserve_in_usd),
    buys_24h: num(solPoolAttrs?.transactions?.h24?.buys),
    sells_24h: num(solPoolAttrs?.transactions?.h24?.sells),
    pool_created_at: poolCreatedAt,
    age_hours: hoursSince(poolCreatedAt),
    holders: num(solInfoAttrs?.holders?.count),
    high_24h_usd: num(market.high_24h?.usd),
    low_24h_usd: num(market.low_24h?.usd),
    ath_usd: num(market.ath?.usd),
    ath_change_pct: num(market.ath_change_percentage?.usd),
    circulating_supply: circSupply,
    total_supply: totalSupply,
    max_supply: maxSupply,
    rwa: rawSolMint ? (cachedRwaMap?.[resolveMintAddress(rawSolMint)] ?? null) : null,
    safety: safetyAttrs && rawSolMint ? shapeTokenSafety(safetyAttrs, resolveMintAddress(rawSolMint)) : null,
    links: {
      website: homepage,
      twitter: twitterHandle ? `https://x.com/${twitterHandle}` : null,
      solscan: rawSolMint ? `https://solscan.io/token/${resolveMintAddress(rawSolMint)}` : null,
      explorer,
      coingecko: `https://www.coingecko.com/en/coins/${encodeURIComponent(coin.id)}`,
    },
    updated_at: new Date().toISOString(),
  };
}

async function getCoinChart(id, days = 7) {
  const rows = await coinOhlc(id, days);
  const candles = sortOhlcAsc(rows);
  return {
    id,
    days,
    source: 'coingecko_ohlc',
    candles,
    updated_at: new Date().toISOString(),
  };
}

async function getCoinsMulti(ids) {
  const cleanIds = [...new Set(ids.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))].slice(0, 30);
  if (!cleanIds.length) return { count: 0, coins: [] };
  const [markets, platformData] = await Promise.all([
    coinMarkets({ ids: cleanIds.join(','), perPage: cleanIds.length, page: 1 }),
    getSolanaPlatformData(),
  ]);
  const coins = (Array.isArray(markets) ? markets : []).map((c) =>
    shapeGlobalMarketCoin(c, platformData.map, platformData.nativeSet),
  );
  return { count: coins.length, coins };
}

/* ------------------------------------------------------------------ */
/* GET /api/greed                                                      */
/* ------------------------------------------------------------------ */

const GREED_HISTORY_DAYS = 7;
const GREED_HISTORY_ITEMS = 7;

/** Today's UTC day, the same format the chart points use (YYYY-MM-DD). */
function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

/** extreme_fear → "Extreme Fear", extreme_greed → "Extreme Greed". */
function greedLabel(sentiment) {
  const text = String(sentiment ?? '').trim().toLowerCase();
  if (!text) return 'Unknown';
  return text
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * One chart row. CoinGecko sends `[timestamp_ms, value, sentiment]`; the date is
 * the UTC day so the 7 points line up with what CoinGecko shows.
 */
function greedHistoryPoint(row) {
  if (!Array.isArray(row)) return null;
  const [timestamp, value, sentiment] = row;
  const ms = num(timestamp);
  const at = ms === null ? null : new Date(ms);
  return {
    date: at && Number.isFinite(at.getTime()) ? at.toISOString().slice(0, 10) : null,
    value: num(value),
    sentiment: typeof sentiment === 'string' && sentiment.trim() ? sentiment.trim() : null,
  };
}

/**
 * Official CoinGecko Fear and Greed Index. `/global` carries the current value
 * and sentiment; `/global/fear_and_greed_chart?days=7` carries the daily
 * history. No volume formula of our own any more — the number is CoinGecko's.
 *
 * The chart is not guaranteed to hold a full 7 rows: CoinGecko drops the oldest
 * row for a while right after UTC midnight, and an upstream hiccup can empty it
 * entirely. Neither is a reason to blank the weather card, so the chart is
 * tolerated as-is (>= 1 row) and today's /global value is appended as the last
 * point to keep the trend at 7 points whenever possible. Only when there is no
 * history at all *and* /global fails does the endpoint report 502.
 */
async function getGreed() {
  const [overviewResult, chartResult] = await Promise.allSettled([
    globalMarket(),
    greedChart(GREED_HISTORY_DAYS),
  ]);

  const overview = overviewResult.status === 'fulfilled' ? overviewResult.value : null;
  const chart = chartResult.status === 'fulfilled' ? chartResult.value : null;

  const latest = overview?.data?.fear_and_greed_index ?? null;
  const globalScore = num(latest?.value);
  const globalSentiment = typeof latest?.sentiment === 'string' ? latest.sentiment.trim() : null;
  const globalValid = globalScore !== null && globalScore >= 0 && globalScore <= 100 && Boolean(globalSentiment);

  const rows = Array.isArray(chart?.fear_and_greed) ? chart.fear_and_greed : [];
  const byDate = new Map();
  for (const point of rows.map(greedHistoryPoint)) {
    if (point && point.date && point.value !== null && point.sentiment) {
      byDate.set(point.date, point);
    }
  }
  const sortedHistory = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  // Score/label come from /global; when that call failed the newest chart row
  // still carries the same two numbers, so the card can stay filled.
  const newest = sortedHistory.length ? sortedHistory[sortedHistory.length - 1] : null;
  const score = globalValid ? globalScore : newest?.value ?? null;
  const sentiment = globalValid ? globalSentiment : newest?.sentiment ?? null;

  if (score === null || score < 0 || score > 100 || !sentiment) {
    throw new UpstreamError('CoinGecko Fear and Greed Index is unavailable', 502);
  }

  // CoinGecko's /fear_and_greed_chart?days=7 returns the 7 completed UTC days
  // (ending yesterday), while /global carries today's live score. Always upsert
  // today's UTC date BEFORE slicing to the latest 7 days so every weekday lines up.
  if (globalValid) {
    const today = todayUtc();
    const todayEntry = { date: today, value: Math.round(score), sentiment };
    const existingIdx = sortedHistory.findIndex((p) => p.date === today);
    if (existingIdx >= 0) sortedHistory[existingIdx] = todayEntry;
    else sortedHistory.push(todayEntry);
  }
  const history = sortedHistory.slice(-GREED_HISTORY_ITEMS);

  return {
    score: Math.round(score),
    label: greedLabel(sentiment),
    sentiment,
    source: 'CoinGecko Fear and Greed Index',
    history,
    updated_at: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/token/:address                                             */
/* ------------------------------------------------------------------ */

/**
 * Attributes of the token's top pool (CoinGecko Onchain sorts by 24h volume). For
 * tokens CoinGecko has not listed, this is the only source of price, FDV and
 * volume — `/tokens/{address}/info` has metadata but no market numbers.
 */
function topPoolAttributes(payload) {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const withAge = rows.find((row) => typeof row?.attributes?.pool_created_at === 'string' && row.attributes.pool_created_at);
  return (withAge ?? rows[0])?.attributes ?? null;
}

const NATIVE_SOL_SYSTEM = '11111111111111111111111111111111';
const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112';

function resolveMintAddress(address) {
  return address === NATIVE_SOL_SYSTEM ? WRAPPED_SOL_MINT : address;
}

/**
 * Full CoinGecko Pro contract & on-chain pool metadata, enriched directly via
 * Solana JSON-RPC mint authorities whenever CoinGecko lacks authority fields.
 */
async function getToken(address) {
  const lookupAddr = resolveMintAddress(address);
  const [contract, cgToken, cgInfo, cgPools] = await Promise.all([
    coinContract(lookupAddr).catch((err) => {
      if (err.status === 404) return null;
      throw err;
    }),
    onchainToken(lookupAddr).catch(() => null),
    onchainTokenInfo(lookupAddr).catch(() => null),
    onchainTokenPools(lookupAddr).catch(() => null),
  ]);

  const pools = cgPools;
  const poolRows = Array.isArray(pools?.data) ? pools.data : [];
  if (!contract && !cgToken?.data && !cgInfo?.data && !poolRows.length) {
    throw new UpstreamError(`Token ${address} not found`, 404);
  }

  const cgTokenAttrs = cgToken?.data?.attributes ?? null;
  const cgAttrs = cgInfo?.data?.attributes ?? null;
  const poolIncluded = indexIncluded(pools?.included);
  const poolAttrs = topPoolAttributes(pools);
  const poolWithAge = poolRows.find((row) => typeof row?.attributes?.pool_created_at === 'string' && row.attributes.pool_created_at) ?? poolRows[0];
  const dexName = poolIncluded.get(poolWithAge?.relationships?.dex?.data?.id)?.attributes?.name ?? null;
  const baseToken = poolIncluded.get(poolRows[0]?.relationships?.base_token?.data?.id);
  const baseAttrs = baseToken?.attributes ?? null;
  const poolBaseName = (attrs) => {
    const n = attrs?.name;
    if (typeof n !== 'string') return null;
    const base = n.split('/')[0].trim();
    return base || null;
  };
  const market = contract?.market_data ?? null;
  const poolCreatedAt = poolAttrs?.pool_created_at ?? null;
  const twitterHandle = contract?.links?.twitter_screen_name || cgAttrs?.twitter_handle || null;
  const homepage = contract?.links?.homepage?.find((url) => typeof url === 'string' && url);
  const resolvedAddress = contract?.platforms?.solana ?? cgTokenAttrs?.address ?? cgAttrs?.address ?? baseAttrs?.address ?? lookupAddr;
  const resolvedLogo = validImageUrl(
    contract?.image?.large,
    contract?.image?.small,
    cgTokenAttrs?.image_url,
    cgAttrs?.image?.large,
    cgAttrs?.image_url,
    baseAttrs?.image_url,
  );

  const needsRpcAuthorities =
    !cgAttrs ||
    (parseTriFlag(cgAttrs.mint_authority) === null && parseTriFlag(cgAttrs.freeze_authority) === null);
  const rpcMint = needsRpcAuthorities ? await rpcSolanaMintInfo(resolvedAddress).catch(() => null) : null;
  const safetyAttrs = cgAttrs || rpcMint
    ? {
        ...(cgAttrs || {}),
        mint_authority: cgAttrs?.mint_authority ?? rpcMint?.mint_authority ?? null,
        freeze_authority: cgAttrs?.freeze_authority ?? rpcMint?.freeze_authority ?? null,
      }
    : null;

  const priceUsd = num(market?.current_price?.usd) ?? num(cgTokenAttrs?.price_usd) ?? num(poolAttrs?.base_token_price_usd);
  const rawMcap = num(market?.market_cap?.usd) ?? num(cgTokenAttrs?.market_cap_usd) ?? num(poolAttrs?.market_cap_usd);
  const rawFdv = num(market?.fully_diluted_valuation?.usd) ?? num(cgTokenAttrs?.fdv_usd) ?? num(poolAttrs?.fdv_usd);
  const circSupply = num(market?.circulating_supply);
  const totalSupply = num(market?.total_supply) ?? num(cgTokenAttrs?.normalized_total_supply);
  const maxSupply = num(market?.max_supply);
  const fdvUsd = resolveTrueFdv({ price: priceUsd, rawMcap, rawFdv, totalSupply, maxSupply, circSupply });

  return {
    id: contract?.id ?? null,
    address: resolvedAddress,
    solana_address: resolvedAddress,
    rank: num(contract?.market_cap_rank),
    name: contract?.name ?? cgTokenAttrs?.name ?? cgAttrs?.name ?? baseAttrs?.name ?? poolBaseName(poolAttrs),
    symbol: contract?.symbol
      ? String(contract.symbol).toUpperCase()
      : cgTokenAttrs?.symbol
        ? String(cgTokenAttrs.symbol).toUpperCase()
        : cgAttrs?.symbol
          ? String(cgAttrs.symbol).toUpperCase()
          : baseAttrs?.symbol ?? (poolBaseName(poolAttrs) ? poolBaseName(poolAttrs).toUpperCase() : null),
    logo: resolvedLogo,
    dex: dexName,
    links: {
      website: homepage ?? cgAttrs?.websites?.[0] ?? baseAttrs?.websites?.[0] ?? null,
      twitter: twitterHandle ? `https://x.com/${twitterHandle}` : null,
      solscan: `https://solscan.io/token/${resolvedAddress}`,
      coingecko: contract?.id ? `https://www.coingecko.com/en/coins/${contract.id}` : null,
    },
    price_usd: priceUsd,
    fdv_usd: fdvUsd,
    market_cap_usd: rawMcap,
    volume_24h_usd:
      num(market?.total_volume?.usd) ?? num(cgTokenAttrs?.volume_usd?.h24) ?? num(poolAttrs?.volume_usd?.h24),
    reserve_in_usd: num(poolAttrs?.reserve_in_usd) ?? num(cgTokenAttrs?.total_reserve_in_usd),
    change_24h_pct: num(market?.price_change_percentage_24h) ?? num(poolAttrs?.price_change_percentage?.h24),
    change_7d_pct: num(market?.price_change_percentage_7d),
    high_24h_usd: num(market?.high_24h?.usd),
    low_24h_usd: num(market?.low_24h?.usd),
    ath_usd: num(market?.ath?.usd),
    ath_change_pct: num(market?.ath_change_percentage?.usd),
    circulating_supply: circSupply,
    total_supply: totalSupply,
    max_supply: maxSupply,
    buys_24h: num(poolAttrs?.transactions?.h24?.buys),
    sells_24h: num(poolAttrs?.transactions?.h24?.sells),
    pool_created_at: poolCreatedAt,
    age_hours: hoursSince(poolCreatedAt),
    holders: num(cgAttrs?.holders?.count),
    rwa: cachedRwaMap?.[resolvedAddress] ?? null,
    safety: safetyAttrs ? shapeTokenSafety(safetyAttrs, resolvedAddress) : null,
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/pnl                                                        */
/* ------------------------------------------------------------------ */

/**
 * Wallet PnL from CoinGecko's onchain PnL endpoint: realized/unrealized totals
 * and per-token stats (average buy/sell prices, trade counts). The page uses it
 * to show what a wallet actually made — not a prediction.
 */
async function getPnl(address) {
  const payload = await walletPnl(address);
  const attrs = payload?.data?.attributes ?? {};
  const stats = Array.isArray(attrs.token_stats) ? attrs.token_stats : [];

  const tokens = stats.map((token) => ({
    address: token.address ?? null,
    symbol: token.symbol ?? null,
    name: token.name ?? null,
    realized_pnl_usd: num(token.realized_pnl_usd),
    unrealized_pnl_usd: num(token.unrealized_pnl_usd),
    total_pnl_usd: num(token.total_pnl_usd),
    avg_buy_price: num(token.avg_buy_price),
    avg_sell_price: num(token.avg_sell_price),
    buy_count: num(token.buy_count),
    sell_count: num(token.sell_count),
  }));

  const realized = num(attrs.total_realized_pnl_usd);
  const unrealized = num(attrs.total_unrealized_pnl_usd);

  return {
    address: attrs.wallet_address ?? address,
    network: 'solana',
    total_realized_pnl_usd: realized,
    total_unrealized_pnl_usd: unrealized,
    total_pnl_usd:
      num(attrs.total_pnl_usd) ??
      (realized === null && unrealized === null ? null : (realized ?? 0) + (unrealized ?? 0)),
    total_tokens: num(attrs.total_tokens) ?? tokens.length,
    tokens,
    updated_at: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/safety                                                     */
/* ------------------------------------------------------------------ */

const SAFETY_CHECK_LIMIT = 8;

function parseTriFlag(value) {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'yes' || normalized === 'true' || normalized === 'on' || normalized === '1') return true;
    if (normalized === 'no' || normalized === 'false' || normalized === 'off' || normalized === '0') return false;
  }
  return null;
}

function isFlagYes(value) {
  return parseTriFlag(value) === true;
}

function safetyFlagsFor(attrs, regulated = false) {
  const flags = [];
  if (!regulated && isFlagYes(attrs.mint_authority)) flags.push('mint_authority');
  if (!regulated && isFlagYes(attrs.freeze_authority)) flags.push('freeze_authority');
  if (isFlagYes(attrs.is_honeypot)) flags.push('honeypot');
  return flags;
}

/** Normalizes CoinGecko on-chain token info safety attributes into one tri-state shape (true | false | null). */
function shapeTokenSafety(attrs, address, regulatedOverride = null) {
  const isRegulated = regulatedOverride !== null ? Boolean(regulatedOverride) : isRegulatedIssuerMint(address);
  if (!attrs) {
    return {
      address,
      symbol: null,
      name: null,
      image: null,
      safety_verified: false,
      is_regulated_issuer: isRegulated,
      trust_score: null,
      trust_verified: false,
      is_honeypot: null,
      honeypot_status: null,
      mint_authority: null,
      freeze_authority: null,
      developer_holding_percentage: null,
      top_10_holders_pct: null,
      holders_count: null,
      flags: [],
    };
  }
  const mintTri = parseTriFlag(attrs.mint_authority);
  const freezeTri = parseTriFlag(attrs.freeze_authority);
  const hpTri = parseTriFlag(attrs.is_honeypot);
  const issuerAuthorities = [];
  if (isRegulated && mintTri === true) issuerAuthorities.push('mint_authority');
  if (isRegulated && freezeTri === true) issuerAuthorities.push('freeze_authority');
  return {
    address,
    symbol: attrs.symbol ?? null,
    name: attrs.name ?? null,
    image:
      address === NATIVE_SOL_SYSTEM || address === WRAPPED_SOL_MINT
        ? SOLANA_ICON_URL
        : validImageUrl(attrs.image_url),
    safety_verified: mintTri !== null && freezeTri !== null,
    is_regulated_issuer: isRegulated,
    issuer_authorities: issuerAuthorities,
    trust_score: num(attrs.gt_score ?? attrs.trust_score),
    trust_verified: Boolean(attrs.gt_verified ?? attrs.trust_verified),
    is_honeypot: hpTri,
    honeypot_status:
      typeof attrs.is_honeypot === 'string'
        ? attrs.is_honeypot
        : hpTri === true
          ? 'yes'
          : hpTri === false
            ? 'no'
            : null,
    mint_authority: mintTri,
    freeze_authority: freezeTri,
    developer_holding_percentage: num(attrs.developer_holding_percentage),
    top_10_holders_pct: num(attrs.holders?.distribution_percentage?.top_10),
    holders_count: num(attrs.holders?.count),
    flags: safetyFlagsFor(attrs, isRegulated),
  };
}

/**
 * One read of a wallet's top holdings for red flags: mint/freeze authority,
 * honeypot flag and trust score. Checks the biggest positions up front (the rest
 * are checked when their row is expanded) so the summary costs ~9 calls,
 * cached for 60s like everything else.
 */
async function getSafety(address) {
  if (!cachedRwaMap || Date.now() - cachedRwaAt > 30 * 60_000) {
    await getRwas().catch(() => null);
  }
  const { rows } = await fetchBalances(address);
  const ranked = rows
    .filter((token) => token.address && !isSpoofedCanonicalMint(token.symbol, token.address))
    .sort((a, b) => (num(b.value_usd) ?? 0) - (num(a.value_usd) ?? 0))
    .slice(0, SAFETY_CHECK_LIMIT);

  const results = await Promise.all(
    ranked.map((token) =>
      onchainTokenInfo(resolveMintAddress(token.address))
        .then((info) => ({ address: token.address, info }))
        .catch(() => ({ address: token.address, info: null })),
    ),
  );

  const tokens = results.map(({ address: tokenAddr, info }) =>
    shapeTokenSafety(info?.data?.attributes ?? null, tokenAddr),
  );

  const flagged = tokens.filter(
    (token) => token.flags.length || (token.trust_score !== null && token.trust_score < 40),
  );

  return {
    checked: tokens.length,
    flagged_count: flagged.length,
    flagged_addresses: flagged.map((token) => token.address),
    tokens,
    note: 'Top holdings checked for unrenounced mint/freeze authority (excluding regulated stablecoins & verified RWAs where issuer authority is standard), honeypot status and trust score (< 40 flagged).',
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/rwas                                                       */
/* ------------------------------------------------------------------ */

const RWA_ISSUER_LIMIT = 40;

/**
 * Tokenized stocks/gold issuers, flattened into an address index (Solana only)
 * so the frontend can flag a holding by exact contract match — the same rule
 * the reference build uses, without guessing from names.
 */
async function getRwas() {
  const issuers = await rwaIssuers();
  if (!Array.isArray(issuers)) throw new UpstreamError('Unexpected /rwas/issuers/list payload');

  const details = await Promise.all(
    issuers.slice(0, RWA_ISSUER_LIMIT).map((issuer) => rwaIssuer(issuer.id).catch(() => null)),
  );

  const byAddress = {};
  let tokenCount = 0;
  issuers.slice(0, RWA_ISSUER_LIMIT).forEach((issuer, index) => {
    const detail = details[index];
    const tokens = Array.isArray(detail?.tokens) ? detail.tokens : [];
    for (const token of tokens) {
      const address = token?.platforms?.solana ?? null;
      if (!address) continue;
      tokenCount += 1;
      byAddress[address] = {
        issuer_id: issuer.id,
        issuer: issuer.name,
        token_id: token.id ?? null,
        symbol: token.symbol ?? null,
        name: token.name ?? null,
      };
    }
  });

  cachedRwaMap = byAddress;
  cachedRwaAt = Date.now();

  return {
    issuer_count: Math.min(issuers.length, RWA_ISSUER_LIMIT),
    token_count: tokenCount,
    by_address: byAddress,
    note: 'Tokenized real-world assets (stocks, gold) matched by exact Solana contract address.',
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/tokens/multi + GET /api/token/:address/chart               */
/* ------------------------------------------------------------------ */

/**
 * Batch token metadata for up to 30 addresses (the reference build's
 * tokens/multi call): logos, names, symbols and the CoinGecko coin id.
 * Used to enrich portfolio rows with real icons instead of initials.
 */
async function getTokensMulti(addresses) {
  const normalized = [...new Set(addresses.map(resolveMintAddress))];
  const includesSol = normalized.includes(WRAPPED_SOL_MINT) || addresses.includes(NATIVE_SOL_SYSTEM);
  const [payload, solSpot] = await Promise.all([
    tokensMulti(normalized.join(',')),
    includesSol ? getLiveSolSpot() : Promise.resolve(null),
  ]);
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const includedMap = indexIncluded(payload?.included);
  const tokens = rows.map((token) => {
    const attrs = token?.attributes ?? {};
    const poolRefs = Array.isArray(token?.relationships?.top_pools?.data)
      ? token.relationships.top_pools.data
      : [];
    let change24h = null;
    for (const ref of poolRefs) {
      const pool = includedMap.get(ref.id);
      if (pool?.relationships?.base_token?.data?.id === token.id) {
        change24h = num(pool?.attributes?.price_change_percentage?.h24);
        if (change24h !== null) break;
      }
    }
    const isWsol = attrs.address === WRAPPED_SOL_MINT;
    return {
      address: attrs.address ?? null,
      symbol: attrs.symbol ? String(attrs.symbol).toUpperCase() : null,
      name: attrs.name ?? null,
      image: isWsol ? (validImageUrl(attrs.image_url) || SOLANA_ICON_URL) : validImageUrl(attrs.image_url),
      coingecko_id: attrs.coingecko_coin_id ?? (isWsol ? 'solana' : null),
      decimals: num(attrs.decimals),
      price_usd: isWsol && solSpot?.price_usd != null ? solSpot.price_usd : num(attrs.price_usd),
      change_24h_pct: isWsol && solSpot?.change_24h_pct != null ? solSpot.change_24h_pct : change24h,
      fdv_usd: num(attrs.fdv_usd),
      market_cap_usd: num(attrs.market_cap_usd),
      reserve_in_usd: num(attrs.total_reserve_in_usd),
      volume_24h_usd: num(attrs.volume_usd?.h24),
    };
  });

  // Fallback for quote-dominant blue-chips (e.g. USDC/USDT) whose top pool lists them as quote token
  const missingIds = [
    ...new Set(tokens.filter((t) => t.change_24h_pct === null && t.coingecko_id).map((t) => t.coingecko_id)),
  ];
  if (missingIds.length) {
    try {
      const markets = await coinMarkets({ ids: missingIds.join(','), perPage: missingIds.length });
      if (Array.isArray(markets)) {
        const byId = new Map(markets.map((m) => [m.id, m]));
        for (const t of tokens) {
          const m = t.coingecko_id ? byId.get(t.coingecko_id) : null;
          if (!m) continue;
          if (t.change_24h_pct === null) t.change_24h_pct = num(m.price_change_percentage_24h_in_currency);
          if (t.price_usd === null) t.price_usd = num(m.current_price);
        }
      }
    } catch {
      // Non-fatal: still return token market figures if CoinGecko markets fallback fails
    }
  }

  // Mirror Wrapped SOL back onto the Native SOL system address when requested by wallet holdings / watchlist
  if (addresses.includes(NATIVE_SOL_SYSTEM) && !tokens.some((t) => t.address === NATIVE_SOL_SYSTEM)) {
    const wsol = tokens.find((t) => t.address === WRAPPED_SOL_MINT);
    if (wsol) {
      tokens.push({
        ...wsol,
        address: NATIVE_SOL_SYSTEM,
        name: 'Solana',
        coingecko_id: 'solana',
        image: wsol.image || SOLANA_ICON_URL,
      });
    }
  }

  return { count: tokens.length, tokens, note: 'Batch metadata and market figures for the requested Solana token addresses.' };
}

/**
 * Per-token candlesticks from the token's most liquid pool (onchain OHLCV
 * hourly, aggregated to 4h bars ≈ 7 days). This is the chart the reference
 * build loads per expanded holding.
 */
async function getTokenChart(address) {
  const payload = await tokenOhlcvHour(resolveMintAddress(address));
  const list = Array.isArray(payload?.data?.attributes?.ohlcv_list)
    ? payload.data.attributes.ohlcv_list
    : [];
  // CoinGecko /ohlcv/hour returns candles newest-first with Unix-second timestamps.
  // Normalize to Unix milliseconds and sort ascending (oldest -> newest) so the
  // 7-day chart reads chronologically left-to-right and 7d % change is accurate.
  const candles = list
    .map((c) => {
      const t = num(c[0]);
      const ms = t === null ? null : (t < 1e12 ? t * 1000 : t);
      return [ms, num(c[1]), num(c[2]), num(c[3]), num(c[4])];
    })
    .filter((c) => c.every((v) => v !== null))
    .sort((a, b) => a[0] - b[0]);
  return {
    address,
    network: 'solana',
    source: 'onchain_ohlcv_hour',
    aggregate_hours: 4,
    candles,
    updated_at: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/nfts/:id                                                   */
/* ------------------------------------------------------------------ */

function reconcileNftFloorUsd(rawFloorUsd, rawFloorSol, solPriceUsd) {
  const floorUsd = num(rawFloorUsd);
  const floorSol = num(rawFloorSol);
  if (floorSol !== null && floorSol > 0 && solPriceUsd && solPriceUsd > 0) {
    const derivedUsd = round(floorSol * solPriceUsd, 2);
    // CoinGecko's NFT endpoint can cache stale SOL/USD conversion rates for weeks;
    // when USD floor drifts >8% from native SOL floor * live SOL spot, use live conversion.
    if (floorUsd === null || Math.abs(floorUsd / derivedUsd - 1) > 0.08) {
      return derivedUsd;
    }
  }
  return floorUsd;
}

async function getNft(id) {
  // /nfts/:id is the slowest endpoint we call and can time out upstream, so a
  // stray failure must not blank the detail sheet. Race it against a timeout
  // and fall back to the market list (same payload shape) when it loses.
  const [nftResult, solSpot] = await Promise.all([
    Promise.race([
      nftById(id),
      new Promise((_, reject) =>
        setTimeout(() => reject(new UpstreamError('NFT detail timeout', 504)), 18_000),
      ),
    ]).catch(() => null),
    getLiveSolSpot(),
  ]);
  let nft = nftResult;
  if (!nft || typeof nft !== 'object') {
    const rows = await nftMarkets({ order: 'h24_volume_usd_desc', perPage: 250, page: 1 }).catch(() => null);
    nft = (Array.isArray(rows) ? rows.find((row) => row.id === id) : null) ?? null;
  }
  if (!nft || typeof nft !== 'object') throw new UpstreamError('NFT collection not found', 404);

  const floorNative = num(nft.floor_price?.native_currency);
  const floorUsd = reconcileNftFloorUsd(nft.floor_price?.usd, floorNative, solSpot?.price_usd);
  const supply = num(nft.total_supply);
  const rawMcap = num(nft.market_cap?.usd);
  const derivedMcap =
    floorUsd !== null && supply !== null && supply > 0 && rawMcap !== null && Math.abs(rawMcap / (floorUsd * supply) - 1) > 0.12
      ? round(floorUsd * supply, 0)
      : rawMcap;

  return {
    id: nft.id ?? id,
    name: nft.name ?? null,
    symbol: nft.symbol ?? null,
    image: validImageUrl(nft.image?.small_2x, nft.image?.large, nft.image?.small),
    // CoinGecko's NFT payload has no creator field today; stays null so the UI
    // can hide the row instead of rendering an empty label.
    creator: nft.creator ?? null,
    floor_price_usd: floorUsd,
    floor_price_native: floorNative,
    floor_change_24h_pct: num(nft.floor_price_in_usd_24h_percentage_change ?? nft.floor_price_24h_percentage_change?.usd),
    volume_24h_usd: num(nft.volume_24h?.usd),
    volume_change_24h_pct: num(nft.volume_in_usd_24h_percentage_change ?? nft.volume_24h_percentage_change?.usd),
    market_cap_usd: derivedMcap,
    total_supply: supply,
    owners: num(nft.number_of_unique_addresses),
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/gems                                                       */
/* ------------------------------------------------------------------ */

const GEM_WINDOW_HOURS = 48;
const GEM_MIN_FDV_USD = 1_000_000;
const GEM_FALLBACK_FDV_USD = 250_000;
const GEM_MAX_RESULTS = 30;
const GEM_MIN_LIQUIDITY_USD = 12_000;
const GEM_MIN_VOLUME_USD = 5_000;
const GEM_MAX_ABS_CHANGE_PCT = 2_500;
const GEM_MAX_DROP_PCT = -45;
const GEM_FALLBACK_MAX_DROP_PCT = -55;

// Established non-Solana L1s, major blue-chips & stablecoins frequently impersonated by fake <48h SPL mints.
const IMPERSONATED_MAJOR_TOKENS = new Set([
  'BTC', 'BITCOIN', 'WBTC', 'ETH', 'ETHEREUM', 'WETH', 'SOL', 'SOLANA', 'WSOL',
  'USDC', 'USD COIN', 'USDT', 'TETHER', 'DAI', 'PYUSD', 'USDS', 'FDUSD', 'USD1', 'EURC',
  'XMR', 'MONERO', 'XLM', 'STELLAR', 'HBAR', 'HEDERA', 'HYPE', 'HYPERLIQUID',
  'XRP', 'RIPPLE', 'ADA', 'CARDANO', 'DOGE', 'DOGECOIN', 'BNB', 'BINANCE',
  'TRX', 'TRON', 'LTC', 'LITECOIN', 'DOT', 'POLKADOT', 'AVAX', 'AVALANCHE',
  'TON', 'TONCOIN', 'SHIB', 'LINK', 'CHAINLINK', 'UNI', 'UNISWAP', 'ATOM', 'COSMOS',
  'NEAR', 'BCH', 'ETC', 'FIL', 'FILECOIN', 'ICP', 'APT', 'APTOS', 'ARB', 'ARBITRUM',
  'OP', 'OPTIMISM', 'SUI', 'SEI', 'TIA', 'CELESTIA', 'INJ', 'INJECTIVE', 'PEPE',
  'AAVE', 'MKR', 'KAS', 'KASPA', 'TAO', 'BITTENSOR', 'ONDO', 'ENA', 'ETHENA',
]);

function isImpersonatorOrLegacyPool(pool, establishedCoinIds) {
  // An already-listed CoinGecko coin opening a secondary DEX pool is NOT a new <48h token launch.
  if (pool.coingecko_coin_id && establishedCoinIds.has(pool.coingecko_coin_id)) return true;
  const sym = String(pool.base_symbol ?? '').trim().toUpperCase().replace(/^\$/, '');
  const nm = String(pool.base_name ?? '').trim().toUpperCase();
  if (!pool.coingecko_coin_id && (IMPERSONATED_MAJOR_TOKENS.has(sym) || IMPERSONATED_MAJOR_TOKENS.has(nm))) {
    return true;
  }
  return false;
}

function passesOrganicGemChecks(
  pool,
  establishedCoinIds,
  { minFdv = GEM_MIN_FDV_USD, minTxns = 60, minChangePct = GEM_MAX_DROP_PCT, minBuyRatio = 0.42 } = {},
) {
  if (!Number.isFinite(pool.fdv_usd) || pool.fdv_usd < minFdv) return false;
  if (pool.age_hours === null || !Number.isFinite(pool.age_hours) || pool.age_hours > GEM_WINDOW_HOURS) return false;
  if ((pool.volume_24h_usd ?? 0) < GEM_MIN_VOLUME_USD) return false;
  if ((pool.reserve_in_usd ?? 0) < GEM_MIN_LIQUIDITY_USD) return false;
  if (isImpersonatorOrLegacyPool(pool, establishedCoinIds)) return false;

  // Reject pool-initialization math glitches (+13,858,731%) and heavy >45-55% bleed/dump pools.
  if (pool.change_24h_pct !== null && Math.abs(pool.change_24h_pct) > GEM_MAX_ABS_CHANGE_PCT) return false;
  if (pool.change_24h_pct !== null && pool.change_24h_pct < minChangePct) return false;

  // Reject single-sided CLMM fake reserves (scammers park 90-100% of supply in one CLMM tick to spoof $80M-$1.8B liquidity)
  // as well as ultra-thin fake FDVs (<0.35% of FDV backed by pool reserve).
  const liqToFdv = pool.reserve_in_usd / pool.fdv_usd;
  if (liqToFdv > 0.68 || liqToFdv < 0.0035) return false;
  if (!pool.coingecko_coin_id && pool.reserve_in_usd > 15_000_000) return false;

  // Require organic two-way retail trading (blocks 0-sell honeypots, heavy one-way sell-offs, & wash-trading bots).
  const buys = pool.buys_24h ?? 0;
  const sells = pool.sells_24h ?? 0;
  const totalTxns = buys + sells;
  if (totalTxns < minTxns || buys < Math.max(12, Math.floor(minTxns * 0.25)) || sells < Math.max(8, Math.floor(minTxns * 0.15))) {
    return false;
  }
  if (buys / totalTxns < minBuyRatio) return false;
  const avgTradeUsd = pool.volume_24h_usd / Math.max(1, totalTxns);
  if (avgTradeUsd > 15_000) return false;

  return true;
}

function gemQualityScore(pool) {
  const vol = Math.max(0, pool.volume_24h_usd ?? 0);
  const liq = Math.max(0, pool.reserve_in_usd ?? 0);
  const buys = pool.buys_24h ?? 0;
  const sells = pool.sells_24h ?? 0;
  const total = buys + sells;
  const buyRatio = total > 0 ? buys / total : 0.5;
  const chg = pool.change_24h_pct ?? 0;
  const momentumMult = chg >= 0 ? 1 + Math.min(chg, 300) / 400 : Math.max(0.25, 1 + chg / 80);
  const buyMult = 0.65 + buyRatio * 0.7;
  return (Math.log10(vol + 1) * 0.55 + Math.log10(liq + 1) * 0.45) * momentumMult * buyMult;
}

async function getGems() {
  const [newPoolPages, txSortedPages, volSortedPages, platformData] = await Promise.all([
    Promise.all([1, 2].map((page) => newPools(page).catch(() => null))),
    Promise.all(
      [1, 2].map((page) =>
        megaFilter({
          page,
          sort: 'h24_tx_count_desc',
          fdvUsdMin: GEM_FALLBACK_FDV_USD,
          maxPoolAgeHours: GEM_WINDOW_HOURS,
          minReserveUsd: GEM_MIN_LIQUIDITY_USD,
          minVolumeUsd: GEM_MIN_VOLUME_USD,
        }).catch(() => null),
      ),
    ),
    Promise.all(
      [1, 2].map((page) =>
        megaFilter({
          page,
          sort: 'h24_volume_usd_desc',
          fdvUsdMin: GEM_MIN_FDV_USD,
          maxPoolAgeHours: GEM_WINDOW_HOURS,
          minReserveUsd: GEM_MIN_LIQUIDITY_USD,
          minVolumeUsd: GEM_MIN_VOLUME_USD,
        }).catch(() => null),
      ),
    ),
    getSolanaPlatformData(),
  ]);

  const establishedCoinIds = platformData?.map ? new Set(platformData.map.keys()) : new Set();
  const pools = new Map();
  const included = new Map();
  for (const page of [...newPoolPages, ...txSortedPages, ...volSortedPages]) {
    if (!page || !Array.isArray(page.data)) continue;
    for (const pool of page.data) pools.set(pool.id, pool);
    for (const [id, item] of indexIncluded(page.included)) included.set(id, item);
  }

  const allSummaries = [...pools.values()].map((pool) => poolSummary(pool, included));
  let filtered = allSummaries.filter((p) =>
    passesOrganicGemChecks(p, establishedCoinIds, { minFdv: GEM_MIN_FDV_USD, minTxns: 80 }),
  );
  if (filtered.length < 6) {
    const strictAddrs = new Set(filtered.map((p) => p.pool_address));
    const relaxed = allSummaries.filter(
      (p) =>
        !strictAddrs.has(p.pool_address) &&
        passesOrganicGemChecks(p, establishedCoinIds, {
          minFdv: GEM_FALLBACK_FDV_USD,
          minTxns: 35,
          minChangePct: GEM_FALLBACK_MAX_DROP_PCT,
          minBuyRatio: 0.35,
        }),
    );
    filtered = [...filtered, ...relaxed];
  }

  const gems = dedupeBy(
    filtered,
    (pool) => String(pool.base_symbol ?? pool.base_token_address ?? pool.pool_address ?? '').toUpperCase(),
    (pool) => pool.volume_24h_usd,
  )
    .map((pool) => {
      const liquidityToVolume =
        pool.reserve_in_usd !== null && (pool.volume_24h_usd ?? 0) > 0
          ? round((pool.reserve_in_usd / pool.volume_24h_usd) * 100, 3)
          : null;
      return {
        ...pool,
        name: pool.name && pool.name.trim() ? pool.name : displayName(pool),
        base_symbol: pool.base_symbol || null,
        base_name: pool.base_name || null,
        image: pool.image || null,
        dex: pool.dex || null,
        created_at: pool.created_at || null,
        age_hours: pool.age_hours === null ? null : round(pool.age_hours, 1),
        liquidity_to_volume_pct: liquidityToVolume,
        thin_liquidity: liquidityToVolume !== null && liquidityToVolume < 1,
      };
    })
    .sort((a, b) => gemQualityScore(b) - gemQualityScore(a))
    .slice(0, GEM_MAX_RESULTS);

  return {
    window_hours: GEM_WINDOW_HOURS,
    min_fdv_usd: GEM_MIN_FDV_USD,
    min_liquidity_usd: GEM_MIN_LIQUIDITY_USD,
    min_volume_24h_usd: GEM_MIN_VOLUME_USD,
    pools_scanned: pools.size,
    count: gems.length,
    gems,
    note: 'Organic new Solana pools from the last 48h filtered against L1 ticker impersonators, single-sided CLMM fake reserves, and low-trade wash-trading bots.',
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/nfts                                                       */
/* ------------------------------------------------------------------ */

const NFT_LIMIT = 30;
const NFT_MIN_VOLUME_USD = 1_500;

async function getNfts() {
  const [rows, solSpot] = await Promise.all([
    nftMarkets({ order: 'h24_volume_usd_desc', perPage: 50, page: 1 }),
    getLiveSolSpot(),
  ]);
  if (!Array.isArray(rows)) throw new UpstreamError('Unexpected /nfts/markets payload');

  const solPrice = solSpot?.price_usd ?? null;
  const shaped = rows.map((nft) => {
    const floorSol = num(nft.floor_price?.native_currency);
    const floorUsd = reconcileNftFloorUsd(nft.floor_price?.usd, floorSol, solPrice);
    const supply = num(nft.total_supply);
    const rawMcap = num(nft.market_cap?.usd);
    const derivedMcap =
      floorUsd !== null && supply !== null && supply > 0 && rawMcap !== null && Math.abs(rawMcap / (floorUsd * supply) - 1) > 0.12
        ? round(floorUsd * supply, 0)
        : rawMcap;
    return {
      id: nft.id,
      name: nft.name,
      symbol: nft.symbol ?? null,
      image: validImageUrl(nft.image?.small_2x, nft.image?.large, nft.image?.small),
      floor_price_usd: floorUsd,
      floor_price_sol: floorSol,
      market_cap_usd: derivedMcap,
      volume_24h_usd: num(nft.volume_24h?.usd),
      volume_change_24h_pct: num(nft.volume_in_usd_24h_percentage_change ?? nft.volume_24h_percentage_change?.usd),
      floor_change_24h_pct: num(nft.floor_price_in_usd_24h_percentage_change ?? nft.floor_price_24h_percentage_change?.usd),
      sales_24h: num(nft.one_day_sales),
      sales_change_24h_pct: num(nft.one_day_sales_24h_percentage_change),
      unique_holders: num(nft.number_of_unique_addresses),
      total_supply: supply,
      url: `https://www.coingecko.com/en/nft/${nft.id}`,
    };
  });

  // Require real trading activity (>= $1.5K 24h volume and >= 3 sales when reported) and rank by 24h USD volume
  // so 1-sale +2,480% low-base volume spikes do not masquerade as top market movers.
  let filtered = shaped.filter(
    (nft) => (nft.volume_24h_usd ?? 0) >= NFT_MIN_VOLUME_USD && (nft.sales_24h === null || nft.sales_24h >= 3),
  );
  if (filtered.length < 4) {
    filtered = shaped.filter((nft) => (nft.volume_24h_usd ?? 0) >= 500);
  }

  const collections = filtered
    .sort((a, b) => (b.volume_24h_usd ?? 0) - (a.volume_24h_usd ?? 0))
    .slice(0, NFT_LIMIT);

  return {
    count: collections.length,
    sol_price_usd: solPrice,
    collections,
    note: 'Curated CoinGecko Solana NFT collections ranked by 24h USD volume, with USD floors reconciled against live SOL spot.',
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/nfts/global                                                */
/* ------------------------------------------------------------------ */

async function getGlobalNfts() {
  const rows = await nftMarkets({ platform: null, order: 'h24_volume_usd_desc', perPage: 30, page: 1 });
  if (!Array.isArray(rows)) throw new UpstreamError('Unexpected global /nfts/markets payload');
  const collections = rows
    .filter((nft) => nft && nft.id && (num(nft.volume_24h?.usd) ?? 0) > 0)
    .map((nft) => ({
      id: nft.id,
      name: nft.name,
      symbol: nft.symbol ?? null,
      asset_platform_id: nft.asset_platform_id ?? null,
      native_currency_symbol: nft.native_currency_symbol ?? null,
      image: validImageUrl(nft.image?.small_2x, nft.image?.large, nft.image?.small),
      floor_price_usd: num(nft.floor_price?.usd),
      floor_price_native: num(nft.floor_price?.native_currency),
      market_cap_usd: num(nft.market_cap?.usd),
      volume_24h_usd: num(nft.volume_24h?.usd),
      floor_change_24h_pct: num(nft.floor_price_in_usd_24h_percentage_change ?? nft.floor_price_24h_percentage_change?.usd),
      total_supply: num(nft.total_supply),
      url: `https://www.coingecko.com/en/nft/${nft.id}`,
    }))
    .slice(0, 20);
  return { count: collections.length, collections };
}

/* ------------------------------------------------------------------ */
/* GET /api/trends                                                     */
/* ------------------------------------------------------------------ */

const OHLC_LOOKUPS = 10;

/**
 * Trend signal, computed from observations only:
 *   momentum   — the base token's 24h change on its pool (56%)
 *   structure  — close-to-close change across the 30m candles (44%)
 *   activity   — 24h volume relative to pool liquidity (strength only)
 * A score of 0 means "no directional edge observed". It is a description of
 * the last 24 hours, never a price prediction, and every component is returned
 * with the number so the UI can show its work.
 */
function buildSignal({ change24h, ohlcChangePct, volume24h, reserve }) {
  const momentum = clamp((change24h ?? 0) / 50, -1, 1) * 100;
  const structure = ohlcChangePct === null || ohlcChangePct === undefined
    ? momentum
    : clamp(ohlcChangePct / 25, -1, 1) * 100;
  const directional = round(momentum * 0.56 + structure * 0.44, 1);

  const mixedDivergence =
    change24h !== null &&
    ohlcChangePct !== null &&
    ((change24h >= 3 && directional <= -5) || (change24h <= -3 && directional >= 5));

  // Label sengaja memakai kata "momentum", bukan "naik/turun": skor ini
  // merangkum 24 jam yang SUDAH lewat, dan tidak dibaca sebagai ramalan harga.
  let label;
  let direction;
  if (mixedDivergence) {
    label = 'Mixed momentum';
    direction = 'flat';
  } else {
    if (directional >= 45) label = 'Strong upward momentum';
    else if (directional >= 20) label = 'Upward momentum';
    else if (directional >= 5) label = 'Slight upward momentum';
    else if (directional > -5) label = 'Flat';
    else if (directional > -20) label = 'Slight downward momentum';
    else if (directional > -45) label = 'Downward momentum';
    else label = 'Strong downward momentum';
    direction = directional >= 5 ? 'up' : directional <= -5 ? 'down' : 'flat';
  }

  const turnover = reserve && reserve > 0 ? clamp((volume24h ?? 0) / reserve / 8, 0, 1) * 100 : 0;

  return {
    label,
    direction,
    score: mixedDivergence ? round(momentum * 0.25, 1) : directional,
    activity_pct: round(turnover, 1),
    confidence: turnover >= 60 ? 'high' : turnover >= 20 ? 'medium' : 'low',
    basis: {
      change_24h_pct: change24h,
      ohlc_change_pct: ohlcChangePct,
      volume_24h_usd: volume24h,
      liquidity_usd: reserve,
    },
  };
}

function sortOhlcAsc(rows) {
  if (!Array.isArray(rows)) return [];
  return [...rows]
    .map((c) => {
      if (!Array.isArray(c)) return null;
      const t = num(c[0]);
      const ms = t === null ? null : (t < 1e12 ? t * 1000 : t);
      return [ms, num(c[1]), num(c[2]), num(c[3]), num(c[4])];
    })
    .filter((c) => c && c.every((v) => v !== null))
    .sort((a, b) => a[0] - b[0]);
}

function ohlcChange(candles) {
  const ordered = sortOhlcAsc(candles);
  if (ordered.length < 2) return null;
  const first = num(ordered[0]?.[4]);
  const last = num(ordered[ordered.length - 1]?.[4]);
  if (first === null || last === null || first === 0) return null;
  return round(((last - first) / first) * 100, 2);
}

async function getTrends() {
  const [trending, solCandles, solSpot] = await Promise.all([
    trendingPools(1),
    coinOhlc('solana', 1).catch(() => null),
    getLiveSolSpot(),
  ]);

  if (!Array.isArray(trending?.data)) throw new UpstreamError('Unexpected /trending_pools payload');
  const included = indexIncluded(trending.included);

  const pools = trending.data.map((pool) => poolSummary(pool, included));

  const signalCandidates = pools.filter(
    (pool) =>
      pool.coingecko_coin_id &&
      (pool.volume_24h_usd ?? 0) >= 5_000 &&
      (pool.reserve_in_usd ?? 0) >= 12_000 &&
      (pool.fdv_usd ?? 0) >= 100_000 &&
      (pool.change_24h_pct === null || pool.change_24h_pct >= -45),
  );
  const effectiveCandidates =
    signalCandidates.length >= 4
      ? signalCandidates
      : pools.filter(
          (pool) =>
            pool.coingecko_coin_id &&
            (pool.volume_24h_usd ?? 0) > 0 &&
            (pool.reserve_in_usd ?? 0) >= 5_000 &&
            (pool.change_24h_pct === null || pool.change_24h_pct >= -55),
        );

  const lookupIds = [...new Set(effectiveCandidates.map((pool) => pool.coingecko_coin_id))].slice(0, OHLC_LOOKUPS);

  const candleResults = await Promise.all(
    lookupIds.map((id) => coinOhlc(id, 1).catch(() => null)),
  );
  const candlesById = new Map(lookupIds.map((id, index) => [id, candleResults[index]]));

  const signals = dedupeBy(
    effectiveCandidates
      .filter((pool) => candlesById.get(pool.coingecko_coin_id))
      .map((pool) => {
        const candles = candlesById.get(pool.coingecko_coin_id);
        const change = ohlcChange(candles);
        return {
          coingecko_coin_id: pool.coingecko_coin_id,
          base_token_address: pool.base_token_address ?? null,
          symbol: pool.base_symbol ?? null,
          name: displayName(pool),
          // Kartu sinyal selalu punya kalimat yang terisi; tidak pernah null.
          description: describePool(pool),
          age_hours: pool.age_hours,
          image: pool.image,
          price_usd: pool.price_usd,
          fdv_usd: pool.fdv_usd,
          reserve_in_usd: pool.reserve_in_usd,
          pool_address: pool.pool_address,
          candles: Array.isArray(candles) ? candles.length : 0,
          // Deret OHLC mentah (30 menit, 24 jam terakhir) supaya web/ bisa
          // menggambar grafik tanpa memanggil CoinGecko sendiri.
          ohlc: Array.isArray(candles) ? candles : [],
          high_24h_usd: Array.isArray(candles) ? Math.max(...candles.map((c) => num(c[2]) ?? 0)) : null,
          low_24h_usd: Array.isArray(candles) ? Math.min(...candles.map((c) => num(c[3]) ?? Infinity)) : null,
          signal: buildSignal({
            change24h: pool.change_24h_pct,
            ohlcChangePct: change,
            volume24h: pool.volume_24h_usd,
            reserve: pool.reserve_in_usd,
          }),
        };
      }),
    (signal) => String(signal.symbol ?? signal.coingecko_coin_id ?? signal.base_token_address ?? '').toUpperCase(),
    (signal) => signal.signal.basis.volume_24h_usd,
  )
    // Strongest observed momentum first — that is the whole page's job.
    .sort((a, b) => b.signal.score - a.signal.score);

  const ranked = dedupeBy(
    pools.filter((pool) => (pool.reserve_in_usd ?? 0) >= 5_000),
    (pool) => String(pool.base_symbol ?? pool.base_token_address ?? pool.pool_address ?? '').toUpperCase(),
    (pool) => pool.volume_24h_usd,
  )
    .slice(0, 20)
    .map((pool) => ({
      ...pool,
      name: displayName(pool),
      pool_name: pool.name,
      description: describePool(pool),
      signal: buildSignal({
        change24h: pool.change_24h_pct,
        ohlcChangePct: candlesById.get(pool.coingecko_coin_id) ? ohlcChange(candlesById.get(pool.coingecko_coin_id)) : null,
        volume24h: pool.volume_24h_usd,
        reserve: pool.reserve_in_usd,
      }),
    }));

  const solChange = ohlcChange(solCandles);
  const candlePrice = Array.isArray(solCandles) && solCandles.length ? num(solCandles[solCandles.length - 1][4]) : null;

  return {
    market: {
      symbol: 'SOL',
      price_usd: solSpot?.price_usd ?? candlePrice,
      change_24h_pct: solSpot?.change_24h_pct ?? solChange,
      candles: Array.isArray(solCandles) ? solCandles.length : 0,
      // OHLC SOL 24 jam terakhir: bahan grafik di beranda, bukan ramalan.
      ohlc: Array.isArray(solCandles) ? solCandles : [],
    },
    signals,
    trending: ranked,
    methodology: {
      window: 'last 24 hours',
      inputs: ['pool price change over 24h', '30-minute candle movement (OHLC)', '24h volume vs pool liquidity'],
      weights: { momentum_pool_24h: 0.56, ohlc_structure: 0.44, activity: 'extra information, not a direction' },
    },
    disclaimer:
      'Trend signals are computed from past market data (momentum, volume, liquidity). They are not price predictions.',
  };
}

async function searchAssets(rawQuery) {
  const q = String(rawQuery ?? '').trim();
  if (!q) return { query: '', count: 0, results: [] };

  const [catalogRes, poolsRes, platformData] = await Promise.all([
    catalogSearch(q).catch((err) => {
      if (err.status === 429) throw err;
      return null;
    }),
    onchainSearchPools(q, { network: 'solana', page: 1 }).catch(() => null),
    getSolanaPlatformData().catch(() => null),
  ]);

  const included = indexIncluded(poolsRes?.included);
  const rawPools = Array.isArray(poolsRes?.data) ? poolsRes.data : [];
  const poolTokens = dedupeBy(
    rawPools.map((pool) => poolSummary(pool, included)).filter((p) => p.base_token_address),
    (p) => p.base_token_address,
    (p) => p.volume_24h_usd,
  ).map((p) => ({
    kind: 'token',
    id: p.coingecko_coin_id ?? null,
    address: p.base_token_address,
    symbol: p.base_symbol ? String(p.base_symbol).toUpperCase() : 'SPL',
    name: p.base_name || p.name || p.base_symbol || 'Solana Token',
    image: p.image,
    price_usd: p.price_usd,
    fdv_usd: p.fdv_usd,
    market_cap_usd: p.market_cap_usd,
    liquidity_usd: p.reserve_in_usd,
    volume_24h_usd: p.volume_24h_usd,
    change_24h_pct: p.change_24h_pct,
    dex: p.dex,
    rank: null,
  }));

  const seenCoinIds = new Set(poolTokens.map((t) => t.id).filter(Boolean));
  const rawCoins = Array.isArray(catalogRes?.coins) ? catalogRes.coins : [];
  const coinResults = [];
  for (const c of rawCoins.slice(0, 12)) {
    if (!c?.id) continue;
    const solMint = platformData?.map?.get(c.id) ?? null;
    if (solMint && poolTokens.some((t) => t.address === solMint)) {
      const existing = poolTokens.find((t) => t.address === solMint);
      if (existing && !existing.rank) existing.rank = num(c.market_cap_rank);
      if (existing && !existing.image) existing.image = validImageUrl(c.large, c.thumb);
      continue;
    }
    if (seenCoinIds.has(c.id)) continue;
    coinResults.push({
      kind: solMint ? 'token' : 'coin',
      id: c.id,
      address: solMint,
      symbol: c.symbol ? String(c.symbol).toUpperCase() : String(c.id).toUpperCase(),
      name: c.name || c.id,
      image: validImageUrl(c.large, c.thumb),
      price_usd: null,
      fdv_usd: null,
      market_cap_usd: null,
      liquidity_usd: null,
      volume_24h_usd: null,
      change_24h_pct: null,
      dex: null,
      rank: num(c.market_cap_rank),
    });
  }

  const rawNfts = Array.isArray(catalogRes?.nfts) ? catalogRes.nfts : [];
  const nftResults = rawNfts.slice(0, 5).map((n) => ({
    kind: 'nft',
    id: n.id,
    address: null,
    symbol: n.symbol ? String(n.symbol).toUpperCase() : 'NFT',
    name: n.name || n.id,
    image: validImageUrl(n.thumb),
    price_usd: null,
    fdv_usd: null,
    market_cap_usd: null,
    liquidity_usd: null,
    volume_24h_usd: null,
    change_24h_pct: null,
    dex: null,
    rank: null,
  })).filter((n) => n.id);

  const combined = [...poolTokens, ...coinResults, ...nftResults];
  const symStats = new Map();
  for (const item of combined) {
    const sym = String(item.symbol || '').toUpperCase();
    if (!sym) continue;
    const st = symStats.get(sym) || { count: 0, maxFdv: 0 };
    st.count += 1;
    const val = item.fdv_usd ?? item.market_cap_usd ?? 0;
    if (val > st.maxFdv) st.maxFdv = val;
    symStats.set(sym, st);
  }
  const ql = q.toLowerCase();
  const scored = combined.map((item) => {
    const sym = String(item.symbol || '').toUpperCase();
    const st = symStats.get(sym);
    const val = item.fdv_usd ?? item.market_cap_usd ?? 0;
    const isDup = Boolean(st && st.count > 1);
    const isLowFdvClone = Boolean(isDup && st.maxFdv >= 500_000 && val > 0 && val < st.maxFdv * 0.02);
    const symL = sym.toLowerCase();
    const nameL = String(item.name || '').toLowerCase();
    let score = 0;
    if (symL === ql) score += 100;
    else if (nameL === ql) score += 95;
    else if (symL.startsWith(ql)) score += 80;
    else if (nameL.startsWith(ql)) score += 70;
    else score += 40;
    if (item.rank !== null && item.rank > 0) score += Math.max(1, 30 - Math.log10(item.rank) * 8);
    if (item.volume_24h_usd) score += Math.min(25, Math.log10(item.volume_24h_usd + 1) * 3.5);
    if (isLowFdvClone) score -= 25;
    return {
      ...item,
      is_duplicate_symbol: isDup,
      is_low_fdv_clone: isLowFdvClone,
      _score: score,
    };
  }).sort((a, b) => b._score - a._score).slice(0, 18).map(({ _score, ...rest }) => rest);

  return {
    query: q,
    count: scored.length,
    results: scored,
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/health                                                     */
/* ------------------------------------------------------------------ */

async function getHealth(cacheStats) {
  const startedAt = Date.now();
  let pingPayload = null;
  let upstream = 'ok';
  let error = null;
  try {
    pingPayload = await ping();
  } catch (err) {
    upstream = 'error';
    error = err.message;
  }

  return {
    ok: upstream === 'ok',
    upstream,
    gecko_says: pingPayload?.gecko_says ?? null,
    latency_ms: Date.now() - startedAt,
    has_api_key: Boolean(process.env.COINGECKO_API_KEY),
    cache: cacheStats ?? null,
    server_time: new Date().toISOString(),
    error,
  };
}

module.exports = {
  UpstreamError,
  warmSolanaPlatformData: refreshSolanaPlatformData,
  getPortfolio,
  getVolume,
  getGlobalMarket,
  getCoin,
  getCoinChart,
  getCoinsMulti,
  searchAssets,
  getGems,
  getNfts,
  getGlobalNfts,
  getTrends,
  getGreed,
  getToken,
  getNft,
  getPnl,
  getSafety,
  getRwas,
  getTokensMulti,
  getTokenChart,
  getHealth,
  // exported for tests/tools
  num,
  round,
  buildSignal,
  ohlcChange,
  greedLabel,
  hoursSince,
  describePool,
};
