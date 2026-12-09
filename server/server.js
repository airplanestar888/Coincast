'use strict';

/**
 * COINCAST backend: one small Express proxy in front of CoinGecko.
 *
 * The CoinGecko key never leaves this process, so `web/` can be served from the
 * same origin and call `/api/...` — no key, no CORS, no secret in the browser.
 *
 *   GET /api/portfolio?address=<solana wallet>
 *   GET /api/volume
 *   GET /api/gems
 *   GET /api/nfts
 *   GET /api/nfts/:id
 *   GET /api/trends
 *   GET /api/greed
 *   GET /api/token/:address
 *   GET /api/health
 *
 * Every data endpoint is cached for 60s (CACHE_TTL_MS), so six tabs polling
 * every few seconds still cost at most one CoinGecko call per minute each.
 */

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');

// Root .env first (shared with the repo), then server/.env for local overrides.
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '.env') });

const cacheLib = require('./cache');
const cg = require('./coingecko');
const actions = require('./solana_actions');

const PORT = Number(process.env.PORT) || 8140;
const HOST = process.env.HOST || '0.0.0.0';
const WEB_DIR = path.join(__dirname, '..', 'web');
const STALE_IF_ERROR_MS = 10 * 60_000;
const MAX_BODY = '8kb';

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// CoinGecko NFT and coin ids are slugs: letters, digits, hyphens and underscores.
const NFT_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,119}$/;
const COIN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;

const cache = new cacheLib.TTLCache();
const iconCache = new cacheLib.TTLCache(3_600_000, 120);
const SAFE_RASTER_CONTENT_TYPE = /^image\/(png|jpe?g|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon)\b/i;
const MAX_SHARE_ICON_BYTES = 4 * 1024 * 1024;
let fallbackIconBuf = null;

function getFallbackIconBuffer() {
  if (fallbackIconBuf) return fallbackIconBuf;
  try {
    fallbackIconBuf = fs.readFileSync(path.join(WEB_DIR, 'icon-512.png'));
  } catch {
    fallbackIconBuf = null;
  }
  return fallbackIconBuf;
}

function expandShareIconCandidates(rawUrl) {
  if (typeof rawUrl !== 'string') return [];
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed) || /missing\.png/i.test(trimmed)) return [];
  const upgraded = trimmed.replace(
    /(\/\/(?:coin-images|assets)\.coingecko\.com\/coins\/images\/\d+\/)(?:small|thumb)(\/)/i,
    '$1large$2',
  );
  return upgraded !== trimmed ? [upgraded, trimmed] : [trimmed];
}

async function serveShareIcon(res, upstreamUrl) {
  res.set('Access-Control-Allow-Origin', '*');
  const candidates = expandShareIconCandidates(upstreamUrl);
  const now = Date.now();
  if (candidates.length) {
    const cacheKey = candidates[0];
    const hit = iconCache.get(cacheKey, now);
    if (hit) {
      res.set('Content-Type', hit.value.contentType);
      res.set('Cache-Control', 'public, max-age=86400');
      res.set('X-Cache', 'HIT');
      return res.send(hit.value.buf);
    }
    for (const url of candidates) {
      try {
        const upstream = await fetch(url, {
          headers: {
            Accept: 'image/png,image/jpeg,image/webp,image/*;q=0.9,*/*;q=0.5',
            'User-Agent': 'CoinCast/1.0 (+https://coincast.envi.web.id)',
          },
          signal: AbortSignal.timeout(8_000),
        });
        if (!upstream.ok) continue;
        const rawCt = String(upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!SAFE_RASTER_CONTENT_TYPE.test(rawCt)) continue;
        const arr = await upstream.arrayBuffer();
        if (!arr.byteLength || arr.byteLength > MAX_SHARE_ICON_BYTES) continue;
        const buf = Buffer.from(arr);
        iconCache.set(cacheKey, { buf, contentType: rawCt }, 3_600_000, Date.now());
        res.set('Content-Type', rawCt);
        res.set('Cache-Control', 'public, max-age=86400');
        res.set('X-Cache', 'MISS');
        return res.send(buf);
      } catch {
        // try next candidate or monochrome fallback
      }
    }
  }
  const fb = getFallbackIconBuffer();
  if (fb) {
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=300');
    return res.send(fb);
  }
  return res.status(404).end();
}

/**
 * Wraps an endpoint with cache + honest cache headers.
 * Fresh hit → served from memory. Upstream error with a recent entry → serve it
 * stale and say so, rather than showing the user a blank screen.
 */
function cached(key, ttlMs, load) {
  return async (req, res, next) => {
    const now = Date.now();
    const hit = cache.get(key, now);

    if (hit) {
      res.set('X-Cache', 'HIT');
      res.set('X-Cache-Age', String(Math.round(hit.ageMs / 1000)));
      res.set('Cache-Control', `public, max-age=${Math.max(0, Math.round((ttlMs - hit.ageMs) / 1000))}`);
      res.json({ ...hit.value, meta: { cached: true, age_seconds: Math.round(hit.ageMs / 1000), served_at: new Date(now).toISOString() } });
      return;
    }

    try {
      const data = await load(req);
      cache.set(key, data, ttlMs, now);
      res.set('X-Cache', 'MISS');
      res.set('X-Cache-Age', '0');
      res.set('Cache-Control', `public, max-age=${Math.round(ttlMs / 1000)}`);
      res.json({ ...data, meta: { cached: false, age_seconds: 0, served_at: new Date(now).toISOString() } });
    } catch (err) {
      const stale = cache.getStale(key, STALE_IF_ERROR_MS, now);
      if (stale) {
        const ageSeconds = Math.round(stale.ageMs / 1000);
        res.set('X-Cache', 'STALE');
        res.set('X-Cache-Age', String(ageSeconds));
        res.set('Cache-Control', 'no-cache');
        res.json({
          ...stale.value,
          meta: { cached: true, stale: true, age_seconds: ageSeconds, served_at: new Date(now).toISOString(), upstream_error: err.message },
        });
        return;
      }
      // Express 4 does not catch rejected promises: forward to the error handler.
      next(err);
    }
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: MAX_BODY }));

/**
 * Memory-bounded per-IP fixed-window rate limiter (zero external dependencies).
 * Emits standard RateLimit-* and Retry-After headers and returns HTTP 429 on excess.
 */
function createRateLimiter({ windowMs = 60_000, max = 120, maxEntries = 8_192, message = 'Too many requests — please slow down.' } = {}) {
  const buckets = new Map();
  let lastSweep = Date.now();

  return (req, res, next) => {
    const now = Date.now();
    if (now - lastSweep > windowMs || buckets.size > maxEntries) {
      for (const [k, b] of buckets) {
        if (now >= b.resetAt) buckets.delete(k);
      }
      while (buckets.size > maxEntries) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }
      lastSweep = now;
    }

    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    let entry = buckets.get(ip);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, entry);
    }
    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const resetSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(remaining));
    res.set('RateLimit-Reset', String(resetSec));

    if (entry.count > max) {
      res.set('Retry-After', String(resetSec));
      return res.status(429).json({
        message,
        error: { code: 'RATE_LIMITED', message, retry_after_seconds: resetSec },
      });
    }
    return next();
  };
}

const apiBaselineLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 180,
  message: 'API rate limit exceeded (180 requests/min). Please wait a moment.',
});
const multiLookupLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 45,
  message: 'Batch token lookup limit exceeded (45 requests/min).',
});
const swapBuildLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Swap quote/build rate limit exceeded (30 requests/min).',
});
const swapBroadcastLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 12,
  message: 'Transaction broadcast rate limit exceeded (12 requests/min).',
});
const telegramAlertLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 5,
  message: 'Telegram alert rate limit exceeded (5 requests/min).',
});

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Read-only public data: letting another origin (a preview deploy) fetch it is
// harmless and keeps the frontend deployable separately from this proxy.
app.use('/api', (req, res, next) => {
  res.set(actions.ACTIONS_CORS_HEADERS);
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return apiBaselineLimiter(req, res, next);
});

function requestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  return `${proto}://${req.get('host')}`;
}

async function getTokenCached(address) {
  const key = `token:${address}`;
  const now = Date.now();
  const hit = cache.get(key, now);
  if (hit) return hit.value;
  const data = await cg.getToken(address);
  cache.set(key, data, cacheLib.DEFAULT_TTL_MS, now);
  return data;
}

async function getTokenDecimalsCached(address) {
  const mint = actions.normalizeMint(address);
  if (mint === actions.WSOL_MINT) return 9;
  const key = `decimals:${mint}`;
  const now = Date.now();
  const hit = cache.get(key, now);
  if (hit) return hit.value;
  try {
    const multi = await cg.getTokensMulti([mint]);
    const dec = multi?.tokens?.[0]?.decimals ?? null;
    if (Number.isFinite(dec)) cache.set(key, dec, 3_600_000, now);
    return dec;
  } catch {
    return null;
  }
}

/* ------------------------ Solana Actions (actions.json) ----------------- */

app.options('/actions.json', (req, res) => {
  res.set(actions.ACTIONS_CORS_HEADERS).sendStatus(204);
});

app.get('/actions.json', (req, res) => {
  res.set(actions.ACTIONS_CORS_HEADERS);
  res.json(actions.getActionsJson());
});

/* ------------------------------ API routes ------------------------------ */

app.get('/api', (req, res) => {
  res.json({
    name: 'COINCAST API',
    attribution: 'Data by CoinGecko — https://www.coingecko.com',
    endpoints: {
      '/api/portfolio?address=<solana wallet>': 'Balances for a Solana wallet (read-only)',
      '/api/volume': '24h Solana ecosystem trading volume + top tokens',
      '/api/market/global': 'Global crypto pulse (total market cap, dominance) + top global coins, gainers & most traded',
      '/api/coin/:id': 'Global coin market overview (rank, price, MCap, FDV, ATH, supply & links)',
      '/api/coin/:id/chart': '7-day CoinGecko OHLC candlestick bars for any global coin',
      '/api/coins/multi?ids=<csv>': 'Batch live market figures for up to 30 global CoinGecko coin IDs',
      '/api/gems': 'New Solana pools (<48h) with FDV >= $1M',
      '/api/nfts': 'Solana NFT collections ordered by 24h volume momentum',
      '/api/nfts/:id': 'Metadata for one CoinGecko NFT collection',
      '/api/trends': 'Trending pools + OHLC-based trend signals (not price predictions)',
      '/api/greed': 'CoinGecko Fear and Greed Index score (0-100) + 7-day history',
      '/api/token/:address': 'Metadata + market data for one Solana token contract',
      '/api/pnl?address=<solana wallet>': 'Realized/unrealized PnL for a wallet (read-only)',
      '/api/safety?address=<solana wallet>': 'Red-flag check of a wallet top holdings (read-only)',
      '/api/rwas': 'Tokenized RWA issuers flattened into a Solana address index',
      '/api/tokens/multi?addresses=<csv>': 'Batch token metadata (logos, names) for up to 30 Solana addresses',
      '/api/token/:address/chart': 'Per-token OHLCV candles (4h bars, ~7 days) from the most liquid pool',
      '/api/swap/quote?outputMint=<mint>&amountSol=<sol>': 'Live Jupiter SOL->token quote + route & impact',
      'POST /api/swap/tx': 'Build unsigned Jupiter VersionedTransaction for wallet signing',
      '/actions.json': 'Solana Actions / Blinks routing manifest',
      'GET|POST /api/actions/token/:address': 'Solana Blink pre-buy safety check + Jupiter swap action',
      '/api/alerts/status': 'Server alert capabilities & platform fee configuration',
      '/api/health': 'Key + upstream status',
    },
    cache_ttl_seconds: Math.round(cacheLib.DEFAULT_TTL_MS / 1000),
  });
});

app.get('/api/health', cached('health', cacheLib.DEFAULT_TTL_MS, () => cg.getHealth(cache.stats())));

app.get('/api/portfolio', (req, res, next) => {
  const address = String(req.query.address ?? '').trim();
  if (!address) {
    return res.status(400).json({
      error: { code: 'MISSING_ADDRESS', message: 'Provide ?address=<solana wallet address>.' },
    });
  }
  if (!SOLANA_ADDRESS.test(address)) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Solana address must be 32–44 base58 characters.' },
    });
  }
  return cached(`portfolio:${address}`, cacheLib.DEFAULT_TTL_MS, () => cg.getPortfolio(address))(req, res, next);
});

app.get('/api/volume', cached('volume', cacheLib.DEFAULT_TTL_MS, () => cg.getVolume()));
app.get('/api/market/global', cached('market:global', cacheLib.DEFAULT_TTL_MS, () => cg.getGlobalMarket()));
app.get('/api/gems', cached('gems', cacheLib.DEFAULT_TTL_MS, () => cg.getGems()));
app.get('/api/nfts', cached('nfts', cacheLib.DEFAULT_TTL_MS, () => cg.getNfts()));
app.get('/api/trends', cached('trends', cacheLib.DEFAULT_TTL_MS, () => cg.getTrends()));
app.get('/api/greed', cached('greed', cacheLib.DEFAULT_TTL_MS, () => cg.getGreed()));

app.get('/api/coin/:id', (req, res, next) => {
  const id = String(req.params.id ?? '').trim().toLowerCase();
  if (!COIN_ID.test(id)) {
    return res.status(400).json({
      error: { code: 'INVALID_COIN_ID', message: 'Coin id may only contain letters, digits, hyphens and underscores.' },
    });
  }
  return cached(`coin:${id}`, cacheLib.DEFAULT_TTL_MS, () => cg.getCoin(id))(req, res, next);
});

app.get('/api/coin/:id/chart', (req, res, next) => {
  const id = String(req.params.id ?? '').trim().toLowerCase();
  if (!COIN_ID.test(id)) {
    return res.status(400).json({
      error: { code: 'INVALID_COIN_ID', message: 'Coin id may only contain letters, digits, hyphens and underscores.' },
    });
  }
  return cached(`coin-chart:${id}`, cacheLib.DEFAULT_TTL_MS, () => cg.getCoinChart(id, 7))(req, res, next);
});

app.get('/api/coins/multi', multiLookupLimiter, (req, res, next) => {
  const raw = String(req.query.ids ?? '').trim().toLowerCase();
  const ids = raw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30);
  if (!ids.length || ids.some((id) => !COIN_ID.test(id))) {
    return res.status(400).json({
      error: { code: 'INVALID_COIN_ID', message: 'Provide ?ids=<comma-separated CoinGecko coin IDs>.' },
    });
  }
  const normKey = [...new Set(ids)].sort().join(',');
  return cached(`coins-multi:${normKey}`, cacheLib.DEFAULT_TTL_MS, () => cg.getCoinsMulti(ids))(req, res, next);
});

app.get('/api/nfts/:id', (req, res, next) => {
  const id = String(req.params.id ?? '').trim();
  if (!NFT_ID.test(id)) {
    return res.status(400).json({
      error: { code: 'INVALID_NFT_ID', message: 'NFT id may only contain letters, digits and hyphens.' },
    });
  }
  return cached(`nft:${id}`, cacheLib.DEFAULT_TTL_MS, () => cg.getNft(id))(req, res, next);
});

app.get('/api/token/:address', (req, res, next) => {
  const address = String(req.params.address ?? '').trim();
  if (!SOLANA_ADDRESS.test(address)) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Solana address must be 32–44 base58 characters.' },
    });
  }
  return cached(`token:${address}`, cacheLib.DEFAULT_TTL_MS, () => cg.getToken(address))(req, res, next);
});

app.get('/api/pnl', (req, res, next) => {
  const address = String(req.query.address ?? '').trim();
  if (!address || !SOLANA_ADDRESS.test(address)) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Solana address must be 32–44 base58 characters.' },
    });
  }
  return cached(`pnl:${address}`, cacheLib.DEFAULT_TTL_MS, () => cg.getPnl(address))(req, res, next);
});

app.get('/api/safety', (req, res, next) => {
  const address = String(req.query.address ?? '').trim();
  if (!address || !SOLANA_ADDRESS.test(address)) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Solana address must be 32–44 base58 characters.' },
    });
  }
  return cached(`safety:${address}`, cacheLib.DEFAULT_TTL_MS, () => cg.getSafety(address))(req, res, next);
});

// RWA index is heavy (tens of issuer calls) but changes rarely: refresh hourly.
app.get('/api/rwas', cached('rwas', 3_600_000, () => cg.getRwas()));

app.get('/api/tokens/multi', multiLookupLimiter, (req, res, next) => {
  const raw = String(req.query.addresses ?? '').trim();
  const addresses = raw.split(',').map((a) => a.trim()).filter(Boolean).slice(0, 30);
  if (!addresses.length || addresses.some((a) => !SOLANA_ADDRESS.test(a))) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Provide ?addresses=<comma-separated Solana addresses> (32–44 base58 characters each).' },
    });
  }
  const normKey = [...new Set(addresses)].sort().join(',');
  return cached(`tokens-multi:${normKey}`, cacheLib.DEFAULT_TTL_MS, () => cg.getTokensMulti(addresses))(req, res, next);
});

app.get('/api/token/:address/chart', (req, res, next) => {
  const address = String(req.params.address ?? '').trim();
  if (!SOLANA_ADDRESS.test(address)) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Solana address must be 32–44 base58 characters.' },
    });
  }
  return cached(`token-chart:${address}`, cacheLib.DEFAULT_TTL_MS, () => cg.getTokenChart(address))(req, res, next);
});

/* ------------------- Jupiter In-App Swap & Solana Blinks ---------------- */

app.get('/api/swap/quote', swapBuildLimiter, async (req, res, next) => {
  const outputMint = String(req.query.outputMint ?? '').trim();
  const amountSol = req.query.amountSol ?? req.query.amount ?? '0.1';
  const slippageBps = req.query.slippageBps ?? '100';
  if (!SOLANA_ADDRESS.test(outputMint)) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Provide a valid Solana outputMint address.' },
    });
  }
  try {
    const decimals = await getTokenDecimalsCached(outputMint);
    const quote = await actions.fetchJupiterQuote({
      outputMint,
      amountSol,
      slippageBps,
      outputDecimals: decimals,
    });
    res.json({ ...quote, meta: { cached: false, served_at: new Date().toISOString() } });
  } catch (err) {
    next(err);
  }
});

app.post('/api/swap/tx', swapBuildLimiter, async (req, res, next) => {
  const userPublicKey = String(req.body?.userPublicKey ?? '').trim();
  const quoteResponse = req.body?.quoteResponse;
  if (!SOLANA_ADDRESS.test(userPublicKey)) {
    return res.status(400).json({
      error: { code: 'INVALID_ADDRESS', message: 'Provide a valid Solana userPublicKey.' },
    });
  }
  try {
    const tx = await actions.buildJupiterSwapTx({ quoteResponse, userPublicKey });
    res.json({ ...tx, meta: { served_at: new Date().toISOString() } });
  } catch (err) {
    next(err);
  }
});

app.post('/api/swap/send', swapBroadcastLimiter, async (req, res, next) => {
  const signedTx = req.body?.signedTransaction;
  if (typeof signedTx !== 'string' || signedTx.length < 32 || signedTx.length > 4096) {
    return res.status(400).json({
      error: { code: 'INVALID_SIGNED_TX', message: 'Provide a valid base64 signedTransaction (max 4 KB).' },
    });
  }
  try {
    const sent = await actions.broadcastSignedTransaction(signedTx);
    res.json({ ...sent, meta: { served_at: new Date().toISOString() } });
  } catch (err) {
    next(err);
  }
});

app.get('/api/actions/token/:address', async (req, res) => {
  const address = String(req.params.address ?? '').trim();
  if (!SOLANA_ADDRESS.test(address)) {
    return res.status(400).json({ message: 'Invalid Solana token mint address.' });
  }
  try {
    const token = await getTokenCached(address);
    res.json(actions.buildTokenActionGetResponse(token, requestOrigin(req)));
  } catch (err) {
    res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({
      message: 'Token safety data is temporarily unavailable. Please try again.',
    });
  }
});

app.post('/api/actions/token/:address', swapBuildLimiter, async (req, res) => {
  const address = String(req.params.address ?? '').trim();
  const account = String(req.body?.account ?? '').trim();
  const amountSol = Number(req.query.amount ?? '0.1');
  if (!SOLANA_ADDRESS.test(address)) {
    return res.status(400).json({ message: 'Invalid Solana token mint address.' });
  }
  if (!SOLANA_ADDRESS.test(account)) {
    return res.status(400).json({ message: 'Provide a valid Solana wallet account in the Action POST body.' });
  }
  try {
    const [token, decimals] = await Promise.all([
      getTokenCached(address),
      getTokenDecimalsCached(address),
    ]);
    const verdict = actions.summarizeTokenSafety(token);
    if (verdict.blocked) {
      return res.status(400).json({ message: 'Swap blocked: CoinCast detected honeypot risk on this token.' });
    }
    const quote = await actions.fetchJupiterQuote({
      outputMint: address,
      amountSol,
      slippageBps: 100,
      outputDecimals: decimals,
    });
    const swap = await actions.buildJupiterSwapTx({
      quoteResponse: quote.quote_response,
      userPublicKey: account,
    });
    const sym = token?.symbol || 'tokens';
    const est = quote.out_ui_amount != null
      ? `~${quote.out_ui_amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${sym}`
      : sym;
    res.json({
      type: 'transaction',
      transaction: swap.swap_transaction,
      message: `Swap ${quote.in_sol} SOL → ${est} (${verdict.badge} · CoinGecko + Jupiter)`,
    });
  } catch (err) {
    res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({
      message: err.message || 'Unable to build swap transaction right now.',
    });
  }
});

/* -------------------------- Alerts Status / Bot ------------------------- */

app.get('/api/alerts/status', (req, res) => {
  const { feeBps } = actions.getPlatformFeeConfig();
  res.json({
    telegram_bot_configured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    platform_fee_bps: feeBps,
  });
});

app.post('/api/alerts/telegram', telegramAlertLimiter, async (req, res, next) => {
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return res.status(400).json({
      error: {
        code: 'BOT_NOT_CONFIGURED',
        message: 'TELEGRAM_BOT_TOKEN is not set on this server — use 1-click Telegram share.',
      },
    });
  }

  const expectedSecret = String(process.env.TELEGRAM_ALERT_SECRET || '').trim();
  const allowedChats = new Set(
    String(process.env.TELEGRAM_ALLOWED_CHAT_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (!expectedSecret && !allowedChats.size) {
    return res.status(403).json({
      error: {
        code: 'ALERT_AUTH_REQUIRED',
        message: 'Configure TELEGRAM_ALERT_SECRET or TELEGRAM_ALLOWED_CHAT_IDS on the server to prevent unauthorized bot dispatch.',
      },
    });
  }

  const authHeader = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const suppliedSecret = String(req.headers['x-alert-token'] || authHeader || '').trim();
  if (expectedSecret && !timingSafeMatch(suppliedSecret, expectedSecret)) {
    return res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Valid X-Alert-Token or Bearer secret is required.' },
    });
  }

  const chatId = String(req.body?.chatId ?? '').trim();
  const text = String(req.body?.text ?? '').trim().slice(0, 1000);
  if (!/^@?-?[A-Za-z0-9_]{3,64}$/.test(chatId) || !text) {
    return res.status(400).json({
      error: { code: 'INVALID_ALERT_PAYLOAD', message: 'Provide valid chatId and alert text (max 1000 chars).' },
    });
  }
  if (allowedChats.size && !allowedChats.has(chatId)) {
    return res.status(403).json({
      error: { code: 'CHAT_NOT_ALLOWED', message: 'Target chatId is not in TELEGRAM_ALLOWED_CHAT_IDS.' },
    });
  }
  try {
    const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: false }),
      signal: AbortSignal.timeout(10_000),
    });
    const tgBody = await tgRes.json().catch(() => null);
    if (!tgRes.ok || !tgBody?.ok) {
      return res.status(400).json({
        error: { code: 'TELEGRAM_REJECTED', message: tgBody?.description || 'Telegram API rejected the message.' },
      });
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Endpoint ${req.originalUrl} does not exist. Check GET /api.` } });
});

/* --------------------------- Static frontend ---------------------------- */

const hasWeb = fs.existsSync(path.join(WEB_DIR, 'index.html'));
if (hasWeb) {
  app.get('/share/icon/token/:rawAddress', async (req, res) => {
    const address = String(req.params.rawAddress ?? '').trim().replace(/\.(png|jpe?g|webp)$/i, '');
    if (!SOLANA_ADDRESS.test(address)) {
      return serveShareIcon(res, null);
    }
    const token = await getTokenCached(address).catch(() => null);
    return serveShareIcon(res, token?.logo ?? null);
  });

  app.get('/share/icon/coin/:rawId', async (req, res) => {
    const id = String(req.params.rawId ?? '').trim().replace(/\.(png|jpe?g|webp)$/i, '').toLowerCase();
    if (!COIN_ID.test(id)) {
      return serveShareIcon(res, null);
    }
    const now = Date.now();
    const hit = cache.get(`coin:${id}`, now);
    const coin = hit
      ? hit.value
      : await cg.getCoin(id).then((d) => { cache.set(`coin:${id}`, d, cacheLib.DEFAULT_TTL_MS, now); return d; }).catch(() => null);
    return serveShareIcon(res, coin?.logo ?? null);
  });

  app.get('/share/icon/nft/:rawId', async (req, res) => {
    const id = String(req.params.rawId ?? '').trim().replace(/\.(png|jpe?g|webp)$/i, '');
    if (!NFT_ID.test(id)) {
      return serveShareIcon(res, null);
    }
    const now = Date.now();
    const hit = cache.get(`nft:${id}`, now);
    const nft = hit
      ? hit.value
      : await cg.getNft(id).then((d) => { cache.set(`nft:${id}`, d, cacheLib.DEFAULT_TTL_MS, now); return d; }).catch(() => null);
    return serveShareIcon(res, nft?.image ?? null);
  });

  app.get('/blink/:address', async (req, res) => {
    const address = String(req.params.address ?? '').trim();
    res.set(actions.ACTIONS_CORS_HEADERS);
    const baseHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
    if (!SOLANA_ADDRESS.test(address)) {
      return res.type('html').send(baseHtml);
    }
    const token = await getTokenCached(address).catch(() => null);
    res.type('html').send(actions.renderBlinkHtml(baseHtml, token, requestOrigin(req), address));
  });

  app.get('/share/nft/:id', async (req, res) => {
    const id = String(req.params.id ?? '').trim();
    const baseHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
    if (!NFT_ID.test(id)) {
      return res.type('html').send(baseHtml);
    }
    const now = Date.now();
    const hit = cache.get(`nft:${id}`, now);
    const nft = hit ? hit.value : await cg.getNft(id).then((d) => { cache.set(`nft:${id}`, d, cacheLib.DEFAULT_TTL_MS, now); return d; }).catch(() => null);
    res.type('html').send(actions.renderNftShareHtml(baseHtml, nft, id, requestOrigin(req)));
  });

  app.get('/share/wallet/:address', async (req, res) => {
    const address = String(req.params.address ?? '').trim();
    const baseHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
    if (!SOLANA_ADDRESS.test(address)) {
      return res.type('html').send(baseHtml);
    }
    const now = Date.now();
    const hit = cache.get(`portfolio:${address}`, now);
    const pf = hit ? hit.value : await cg.getPortfolio(address).then((d) => { cache.set(`portfolio:${address}`, d, cacheLib.DEFAULT_TTL_MS, now); return d; }).catch(() => null);
    res.type('html').send(actions.renderWalletShareHtml(baseHtml, pf, address, requestOrigin(req)));
  });

  app.get('/share/coin/:id', async (req, res) => {
    const id = String(req.params.id ?? '').trim().toLowerCase();
    const baseHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
    if (!COIN_ID.test(id)) {
      return res.type('html').send(baseHtml);
    }
    const now = Date.now();
    const hit = cache.get(`coin:${id}`, now);
    const coin = hit ? hit.value : await cg.getCoin(id).then((d) => { cache.set(`coin:${id}`, d, cacheLib.DEFAULT_TTL_MS, now); return d; }).catch(() => null);
    res.type('html').send(actions.renderCoinShareHtml(baseHtml, coin, id, requestOrigin(req)));
  });

  app.use(express.static(WEB_DIR, { extensions: ['html'] }));
  // Client-side routes fall back to index.html, API routes never do.
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(WEB_DIR, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.type('text/plain').send(
      'COINCAST backend jalan. Folder web/ belum ada — endpoint: GET /api\n',
    );
  });
}

/* ------------------------------- Errors --------------------------------- */

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = Number(err.status) >= 400 && Number(err.status) < 600 ? Number(err.status) : 500;
  // err.message from coingecko.js never contains the API key.
  console.error(`[api] ${req.method} ${req.originalUrl} -> ${status}: ${err.message}`);
  res.status(status).json({
    error: {
      code: status === 429 ? 'RATE_LIMITED' : status === 404 ? 'NOT_FOUND' : 'UPSTREAM_ERROR',
      message: status >= 500 ? 'CoinGecko data is temporarily unavailable. Please try again shortly.' : err.message,
      detail: process.env.NODE_ENV === 'production' ? undefined : err.message,
    },
  });
});

/* -------------------------------- Boot ---------------------------------- */

function boot() {
  const keyPresent = Boolean(process.env.COINGECKO_API_KEY);
  if (keyPresent && typeof cg.warmSolanaPlatformData === 'function') {
    cg.warmSolanaPlatformData().catch(() => {});
  }
  const server = app.listen(PORT, HOST, () => {
    console.log(`COINCAST backend listening on http://localhost:${PORT}`);
    console.log(`  CoinGecko key: ${keyPresent ? 'loaded from environment' : 'MISSING — set COINGECKO_API_KEY in .env'}`);
    console.log(`  Frontend: ${hasWeb ? WEB_DIR : 'web/ not found yet (API only)'}`);
    console.log(`  Cache: ${Math.round(cacheLib.DEFAULT_TTL_MS / 1000)}s per endpoint`);
  });
  server.requestTimeout = 30_000;
  return server;
}

if (require.main === module) boot();

module.exports = { app, boot, cache };
