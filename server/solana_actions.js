'use strict';

/**
 * COINCAST — Solana Actions / Blinks & Jupiter Swap Integration
 *
 * Implements:
 * 1. Solana Actions v2.2 spec (`GET /actions.json`, `GET/POST /api/actions/token/:address`)
 *    combining CoinGecko Pre-Buy Token Safety checks with real Jupiter v1 SOL->Token swaps.
 * 2. In-app swap quote & unsigned VersionedTransaction builder (`GET /api/swap/quote`,
 *    `POST /api/swap/tx`) with optional platform referral fee support (`JUPITER_FEE_BPS` +
 *    `JUPITER_FEE_ACCOUNT`).
 * 3. Dynamic OpenGraph / Twitter Card HTML injector for `/blink/:address` share links.
 */

const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const NATIVE_SOL_SENTINEL = '11111111111111111111111111111111';
const JUPITER_BASE = (process.env.JUPITER_API_BASE || 'https://lite-api.jup.ag/swap/v1').replace(/\/+$/, '');

const ACTIONS_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.2.1',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
};

function normalizeMint(address) {
  const trimmed = String(address || '').trim();
  return trimmed === NATIVE_SOL_SENTINEL ? WSOL_MINT : trimmed;
}

function fmtCompactUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '–';
  if (Math.abs(v) >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (Math.abs(v) >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toPrecision(4)}`;
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function parseKnownUsd(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parseTriBool(raw) {
  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0) return false;
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s === 'yes' || s === 'true' || s === 'on' || s === '1') return true;
    if (s === 'no' || s === 'false' || s === 'off' || s === '0') return false;
  }
  return null;
}

function summarizeTokenSafety(token) {
  const s = token?.safety || null;
  const liq = parseKnownUsd(token?.reserve_in_usd);
  const hp = parseTriBool(s?.is_honeypot);
  const mint = parseTriBool(s?.mint_authority);
  const freeze = parseTriBool(s?.freeze_authority);
  const top10 = parseKnownUsd(s?.top_10_holders_pct);
  const trustScore = parseKnownUsd(s?.trust_score ?? s?.gt_score);
  const isRegulated = Boolean(s?.is_regulated_issuer || token?.rwa);

  const issues = [];
  let danger = false;
  let caution = false;

  if (hp === true) {
    danger = true;
    issues.push('Honeypot risk detected (selling may be blocked)');
  }
  if (liq !== null && liq < 5_000) {
    danger = true;
    issues.push(`Very low pool liquidity (${fmtCompactUsd(liq)})`);
  } else if (liq !== null && liq < 25_000) {
    caution = true;
    issues.push(`Thin liquidity (${fmtCompactUsd(liq)})`);
  }
  if (!isRegulated && freeze === true) {
    danger = true;
    issues.push('Freeze authority is still enabled');
  }
  if (!isRegulated && mint === true) {
    caution = true;
    issues.push('Mint authority is still enabled');
  }
  if (!isRegulated && top10 !== null && top10 >= 40) {
    caution = true;
    issues.push(`Top 10 wallets hold ${top10.toFixed(1)}%`);
  }
  if (trustScore !== null && trustScore < 40) {
    danger = true;
    issues.push(`Low trust score (${Math.round(trustScore)}/100)`);
  } else if (trustScore !== null && trustScore < 70) {
    caution = true;
    issues.push(`Moderate trust score (${Math.round(trustScore)}/100)`);
  }

  if (danger) {
    return {
      level: 'danger',
      badge: 'Storm Warning (High Risk)',
      summary: issues.join(' · ') || 'High on-chain risk flags detected.',
      blocked: hp === true,
    };
  }
  if (caution) {
    return {
      level: 'caution',
      badge: 'Proceed with Caution',
      summary: issues.join(' · '),
      blocked: false,
    };
  }

  // Never proclaim Clear Forecast when authority audit or pool liquidity is missing/unknown
  const missing = [];
  if (!s || mint === null || freeze === null) {
    missing.push('On-chain mint/freeze authority audit unavailable');
  }
  if (liq === null) {
    missing.push('DEX pool liquidity unavailable');
  }
  if (missing.length) {
    return {
      level: 'unknown',
      badge: 'Insufficient Data',
      summary: `${missing.join(' · ')} — verify contract on Solscan before trading.`,
      blocked: false,
    };
  }

  return {
    level: 'safe',
    badge: 'Clear Forecast',
    summary: isRegulated
      ? 'Regulated issuer asset with verified pool liquidity (issuer mint/freeze authority is standard).'
      : 'Mint & freeze authority disabled, high trust score, and healthy pool liquidity.',
    blocked: false,
  };
}

function getPlatformFeeConfig() {
  const feeBps = Number(process.env.JUPITER_FEE_BPS) || 0;
  const feeAccount = String(process.env.JUPITER_FEE_ACCOUNT || '').trim();
  if (feeBps > 0 && feeBps <= 1000 && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(feeAccount)) {
    return { feeBps, feeAccount };
  }
  return { feeBps: 0, feeAccount: null };
}

async function fetchJupiterQuote({ outputMint, amountSol, slippageBps = 100, outputDecimals = null }) {
  const outMint = normalizeMint(outputMint);
  if (outMint === WSOL_MINT) {
    const err = new Error('Select a non-SOL token to swap from SOL.');
    err.status = 400;
    throw err;
  }
  const sol = Number(amountSol);
  if (!Number.isFinite(sol) || sol < 0.0001 || sol > 1000) {
    const err = new Error('Swap amount must be between 0.0001 and 1000 SOL.');
    err.status = 400;
    throw err;
  }
  const lamports = Math.round(sol * 1e9);
  const slip = Math.min(2000, Math.max(10, Math.round(Number(slippageBps) || 100)));
  const { feeBps } = getPlatformFeeConfig();

  const url = new URL(`${JUPITER_BASE}/quote`);
  url.searchParams.set('inputMint', WSOL_MINT);
  url.searchParams.set('outputMint', outMint);
  url.searchParams.set('amount', String(lamports));
  url.searchParams.set('slippageBps', String(slip));
  if (feeBps > 0) url.searchParams.set('platformFeeBps', String(feeBps));

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.outAmount) {
    const err = new Error(body?.error || body?.message || `No liquid Jupiter route found (${res.status}).`);
    err.status = res.status >= 400 && res.status < 500 ? 400 : 502;
    throw err;
  }

  const outRaw = Number(body.outAmount);
  const outUi = Number.isFinite(outputDecimals) && outputDecimals !== null
    ? outRaw / (10 ** outputDecimals)
    : null;
  const routes = Array.isArray(body.routePlan)
    ? [...new Set(body.routePlan.map((p) => p?.swapInfo?.label).filter(Boolean))]
    : [];

  return {
    input_mint: WSOL_MINT,
    output_mint: outMint,
    in_sol: sol,
    in_lamports: lamports,
    out_raw: body.outAmount,
    out_ui_amount: outUi,
    output_decimals: outputDecimals,
    slippage_bps: slip,
    price_impact_pct: Number.isFinite(Number(body.priceImpactPct)) ? Number(body.priceImpactPct) : 0,
    routes,
    platform_fee_bps: feeBps,
    quote_response: body,
  };
}

async function buildJupiterSwapTx({ quoteResponse, userPublicKey }) {
  if (!quoteResponse || !quoteResponse.outAmount) {
    const err = new Error('Missing valid quoteResponse.');
    err.status = 400;
    throw err;
  }
  const { feeAccount } = getPlatformFeeConfig();
  const payload = {
    quoteResponse,
    userPublicKey,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
    ...(feeAccount ? { feeAccount } : {}),
  };

  const res = await fetch(`${JUPITER_BASE}/swap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.swapTransaction) {
    const err = new Error(body?.error || body?.message || `Failed to build swap transaction (${res.status}).`);
    err.status = res.status >= 400 && res.status < 500 ? 400 : 502;
    throw err;
  }

  return {
    swap_transaction: body.swapTransaction,
    last_valid_block_height: body.lastValidBlockHeight ?? null,
  };
}

function getActionsJson() {
  return {
    rules: [
      { pathPattern: '/blink/*', apiPath: '/api/actions/token/*' },
      { pathPattern: '/api/actions/token/*', apiPath: '/api/actions/token/*' },
    ],
  };
}

function buildTokenActionGetResponse(token, origin) {
  const addr = normalizeMint(token.address);
  const sym = token.symbol || 'TOKEN';
  const name = token.name || sym;
  const verdict = summarizeTokenSafety(token);
  const isSol = addr === WSOL_MINT;

  const chg = Number.isFinite(token.change_24h_pct)
    ? `${token.change_24h_pct >= 0 ? '+' : ''}${token.change_24h_pct.toFixed(1)}% (24h)`
    : null;
  const buysSells = Number.isFinite(token.buys_24h) && Number.isFinite(token.sells_24h)
    ? `${token.buys_24h} buys / ${token.sells_24h} sells`
    : null;

  const statsLine = [
    token.price_usd != null ? `Price ${fmtCompactUsd(token.price_usd)}` : null,
    chg,
    token.reserve_in_usd != null ? `Liq ${fmtCompactUsd(token.reserve_in_usd)}` : null,
    buysSells,
  ].filter(Boolean).join(' · ');

  const description = [
    statsLine,
    `Safety Verdict: ${verdict.badge} — ${verdict.summary}`,
    'Data by CoinGecko API · Routed via Jupiter.',
  ].filter(Boolean).join('\n');

  const icon = addr
    ? `${origin}/share/icon/token/${encodeURIComponent(addr)}.png`
    : (token.logo && /^https?:\/\//i.test(token.logo) ? token.logo : `${origin}/icon-512.png`);

  if (verdict.blocked || isSol) {
    return {
      type: 'action',
      icon,
      title: `${name} (${sym}) · ${verdict.badge}`,
      description,
      label: isSol ? 'Already Holding SOL' : 'Swap Blocked (Honeypot Risk)',
      disabled: true,
    };
  }

  return {
    type: 'action',
    icon,
    title: `${name} (${sym}) · ${verdict.badge}`,
    description,
    label: `Swap SOL → ${sym}`,
    links: {
      actions: [
        {
          type: 'transaction',
          label: `Buy 0.1 SOL of ${sym}`,
          href: `/api/actions/token/${encodeURIComponent(addr)}?amount=0.1`,
        },
        {
          type: 'transaction',
          label: `Buy 0.5 SOL of ${sym}`,
          href: `/api/actions/token/${encodeURIComponent(addr)}?amount=0.5`,
        },
        {
          type: 'transaction',
          label: `Buy ${sym}`,
          href: `/api/actions/token/${encodeURIComponent(addr)}?amount={amount}`,
          parameters: [
            {
              name: 'amount',
              label: 'Amount in SOL (e.g. 0.25)',
              type: 'number',
              required: true,
            },
          ],
        },
      ],
    },
  };
}

function injectShareMeta(baseHtml, { title, desc, img, url, hashTarget, useAssetPageIcon = false }) {
  const safeTitle = escapeHtml(title);
  const safeDesc = escapeHtml(desc);
  const safeImg = escapeHtml(img);
  const safeUrl = escapeHtml(url);

  let html = baseHtml
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${safeDesc}">`);

  if (useAssetPageIcon && img) {
    html = html
      .replace(/<link\s+rel="icon"[^>]*>/i, `<link rel="icon" href="${safeImg}" id="app-favicon">`)
      .replace(/<link\s+rel="apple-touch-icon"[^>]*>/i, `<link rel="apple-touch-icon" href="${safeImg}" id="app-touch-icon">`);
  }

  const metaTags = [
    `<meta property="og:site_name" content="CoinCast">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${safeTitle}">`,
    `<meta property="og:description" content="${safeDesc}">`,
    `<meta property="og:image" content="${safeImg}">`,
    `<meta property="og:image:secure_url" content="${safeImg}">`,
    `<meta property="og:image:alt" content="${safeTitle}">`,
    `<meta property="og:url" content="${safeUrl}">`,
    `<meta name="twitter:card" content="summary">`,
    `<meta name="twitter:title" content="${safeTitle}">`,
    `<meta name="twitter:description" content="${safeDesc}">`,
    `<meta name="twitter:image" content="${safeImg}">`,
    hashTarget
      ? `<script>if(!location.hash)history.replaceState(null,"","/${escapeHtml(hashTarget)}");</script>`
      : '',
  ].filter(Boolean).join('\n  ');

  return html.replace('</head>', `  ${metaTags}\n</head>`);
}

function renderBlinkHtml(baseHtml, token, origin, fallbackAddress = '') {
  const addr = normalizeMint(token?.address || fallbackAddress || '');
  const sym = token?.symbol || 'Token';
  const name = token?.name || sym;
  const verdict = token ? summarizeTokenSafety(token) : { badge: 'Pre-Buy Check', summary: 'Solana token safety radar powered by CoinGecko.' };
  const title = `${name} (${sym}) — ${verdict.badge} | CoinCast`;
  const desc = token
    ? `${fmtCompactUsd(token.price_usd)} · Liq ${fmtCompactUsd(token.reserve_in_usd)} · ${verdict.summary}`
    : verdict.summary;
  const img = addr
    ? `${origin}/share/icon/token/${encodeURIComponent(addr)}.png`
    : (token?.logo && /^https?:\/\//i.test(token.logo) ? token.logo : `${origin}/icon-512.png`);
  const url = `${origin}/blink/${encodeURIComponent(addr)}`;
  return injectShareMeta(baseHtml, { title, desc, img, url, hashTarget: `#token:${addr}`, useAssetPageIcon: Boolean(addr) });
}

function renderNftShareHtml(baseHtml, nft, id, origin) {
  const cleanId = String(nft?.id || id || '').trim();
  const name = nft?.name || cleanId || 'Solana NFT';
  const title = `${name} — Solana NFT | CoinCast`;
  const desc = nft
    ? `Floor ${fmtCompactUsd(nft.floor_price_usd)} · 24h Vol ${fmtCompactUsd(nft.volume_24h_usd)} · MCap ${fmtCompactUsd(nft.market_cap_usd)}`
    : 'Solana NFT floor price, 24h volume & momentum powered by CoinGecko.';
  const img = cleanId
    ? `${origin}/share/icon/nft/${encodeURIComponent(cleanId)}.png`
    : (nft?.image && /^https?:\/\//i.test(nft.image) ? nft.image : `${origin}/icon-512.png`);
  const url = `${origin}/share/nft/${encodeURIComponent(cleanId)}`;
  return injectShareMeta(baseHtml, { title, desc, img, url, hashTarget: `#nft:${encodeURIComponent(cleanId)}`, useAssetPageIcon: Boolean(cleanId) });
}

function renderWalletShareHtml(baseHtml, portfolio, address, origin) {
  const short = address && address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
  const valStr = portfolio?.total_value_usd != null ? ` (${fmtCompactUsd(portfolio.total_value_usd)})` : '';
  const title = `Solana Wallet ${short}${valStr} | CoinCast`;
  const count = Array.isArray(portfolio?.holdings) ? portfolio.holdings.length : null;
  const desc = count != null
    ? `Portfolio value ${fmtCompactUsd(portfolio.total_value_usd)} across ${count} SPL tokens · PnL, RWA & Safety Radar on CoinCast.`
    : 'Read-only Solana wallet balances, PnL, RWA & token safety radar on CoinCast.';
  const img = `${origin}/icon-512.png`;
  const url = `${origin}/share/wallet/${encodeURIComponent(address)}`;
  return injectShareMeta(baseHtml, { title, desc, img, url, hashTarget: `#${address}`, useAssetPageIcon: false });
}

function renderCoinShareHtml(baseHtml, coin, id, origin) {
  const cleanId = String(coin?.id || id || '').trim().toLowerCase();
  const sym = coin?.symbol || String(cleanId || 'COIN').toUpperCase();
  const name = coin?.name || sym;
  const rankTag = coin?.rank != null ? `#${coin.rank} · ` : '';
  const title = `${name} (${sym}) — ${rankTag}Global Market | CoinCast`;
  const chg = Number.isFinite(coin?.change_24h_pct)
    ? `${coin.change_24h_pct >= 0 ? '+' : ''}${coin.change_24h_pct.toFixed(1)}% (24h)`
    : null;
  const desc = coin
    ? [
        coin.price_usd != null ? `Price ${fmtCompactUsd(coin.price_usd)}` : null,
        chg,
        coin.market_cap_usd != null ? `MCap ${fmtCompactUsd(coin.market_cap_usd)}` : null,
        coin.volume_24h_usd != null ? `24h Vol ${fmtCompactUsd(coin.volume_24h_usd)}` : null,
      ].filter(Boolean).join(' · ')
    : 'Global crypto market stats & 7-day candlestick chart powered by CoinGecko on CoinCast.';
  const img = cleanId
    ? `${origin}/share/icon/coin/${encodeURIComponent(cleanId)}.png`
    : (coin?.logo && /^https?:\/\//i.test(coin.logo) ? coin.logo : `${origin}/icon-512.png`);
  const url = `${origin}/share/coin/${encodeURIComponent(cleanId)}`;
  return injectShareMeta(baseHtml, { title, desc, img, url, hashTarget: `#coin:${encodeURIComponent(cleanId)}`, useAssetPageIcon: Boolean(cleanId) });
}

async function broadcastSignedTransaction(signedTransactionBase64) {
  const txBase64 = String(signedTransactionBase64 || '').trim();
  if (!txBase64 || txBase64.length < 64) {
    const err = new Error('Missing valid signedTransaction payload.');
    err.status = 400;
    throw err;
  }
  const rpcUrl = String(process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com').trim();
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'sendTransaction',
      params: [
        txBase64,
        { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.error || !body?.result) {
    const msg = body?.error?.message || `Solana RPC rejected broadcast (${res.status}).`;
    const err = new Error(msg);
    err.status = 400;
    throw err;
  }
  return { signature: body.result };
}

module.exports = {
  WSOL_MINT,
  ACTIONS_CORS_HEADERS,
  normalizeMint,
  summarizeTokenSafety,
  getPlatformFeeConfig,
  fetchJupiterQuote,
  buildJupiterSwapTx,
  broadcastSignedTransaction,
  getActionsJson,
  buildTokenActionGetResponse,
  renderBlinkHtml,
  renderNftShareHtml,
  renderWalletShareHtml,
  renderCoinShareHtml,
};
