# COINCAST — Architecture

How the app is put together and how the frontend and backend talk to each other.
Project notes live in `PROJECT.md`; setup and judge-facing docs live in `README.md`.

## Stack

- **Frontend** — static HTML/CSS/JS in `web/` (zero framework build step). Responsive
  12-column Bento grid (`max-width: 1040px` on desktop, fluid single-column on mobile),
  shared offscreen WebGL2 Liquid Glass surface engine (with automatic CSS frosted-glass
  fallback), and `Geist` / `Geist Mono` typography.
- **Backend** — Node.js + Express in `server/`. Serves `web/`, the `/api/*` CoinGecko
  + Jupiter proxy, Solana Actions/Blinks (`actions.json`, `/blink/*`), and OpenGraph
  share previews (`/share/*`) on the same origin.
- **Why a backend exists** — `COINGECKO_API_KEY` must never reach the browser. The
  frontend calls only `/api/...`; the key is read exclusively from the server environment.
- **Run locally** — `cd server && npm install && npm start` serves the UI and API at
  `http://localhost:8140`.
- **Deploy** — single origin behind nginx with TLS (`trust proxy` enabled for accurate
  client IP rate limiting); see `DEPLOY-NGINX.md`.

## Repo structure

```
COINCAST/
├── web/                  # frontend — vanilla HTML, CSS, JS, brand icons
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   ├── icon.svg          # monochrome browser favicon
│   ├── icon-512.png      # fallback share/touch icon
│   └── coingecko-logo.png
├── server/               # backend — Express proxy + Solana Actions + Jupiter
│   ├── server.js         # routes, tiered per-IP rate limiters, cache wrapper, share routes
│   ├── coingecko.js      # CoinGecko + GeckoTerminal calls, tri-state safety shaping, signals
│   ├── solana_actions.js # Solana Actions v2.2 Blinks, safety verdict, Jupiter quote/tx/send
│   ├── cache.js          # TTL cache with stale-if-error retention
│   └── scripts/smoke.js  # live end-to-end verification suite (npm run smoke)
├── docs/screenshots/     # README screenshots
├── .env.example          # environment template (no secrets)
├── README.md             # setup, API mapping, Solana & CoinGecko architecture
├── PROJECT.md            # product & engineering notes
├── ARCHITECTURE.md       # this file
└── DEPLOY-NGINX.md       # nginx + certbot deployment runbook
```

## API contract

The frontend only calls same-origin endpoints. CoinGecko is never called directly from
the browser.

### CoinGecko & GeckoTerminal data routes

| Proxy endpoint | Upstream behind it | Notes |
|---|---|---|
| `GET /api/portfolio?address=<wallet>` | `/onchain/wallets/{address}/balances?networks=solana` | Fungible SPL + native SOL balances; merges duplicate token accounts. |
| `GET /api/pnl?address=<wallet>` | `/onchain/wallets/{address}/pnl?networks=solana&per_page=300` | Realized (Closed) & unrealized (Open) PnL, read-only. |
| `GET /api/safety?address=<wallet>` | `/onchain/networks/solana/tokens/{address}/info` per top holding | Tri-state (`true` / `false` / `null`) mint, freeze, honeypot & GT score. |
| `GET /api/tokens/multi?addresses=<csv>` | `/onchain/networks/solana/tokens/multi/{addresses}` | Batch logos/prices/decimals (max 30 per batch), cached 60s by normalized set. |
| `GET /api/token/:address` | `/coins/solana/contract/{address}` + Onchain `/tokens/{address}` (`/info`, `/pools`) | Contract overview, pool liquidity, 24h buys/sells & tri-state safety audit. |
| `GET /api/token/:address/chart` | `/onchain/networks/solana/tokens/{address}/ohlcv/hour` | 4h OHLC bars (~7 days). |
| `GET /api/rwas` | `/rwas/issuers/list` + `/rwas/issuers/{id}` | Flattened Solana RWA address index; cached 1 hour. |
| `GET /api/volume` | `/coins/markets?category=solana-ecosystem&order=volume_desc` + `/coins/categories` | Reports both ecosystem total and `native_volume_24h_usd` (no stablecoins). |
| `GET /api/market/global` | `/global` + `/coins/markets?order=market_cap_desc` + `/coins/list?include_platform=true` | Global market cap, BTC/ETH/SOL dominance, top coins, gainers & Solana spotlight tags. |
| `GET /api/coin/:id` | `/coins/{id}` | Global coin detail (rank, price, MCap, FDV, ATH, supply, Solana mint & links). |
| `GET /api/coin/:id/chart` | `/coins/{id}/ohlc?days=7` | 7-day OHLC candlestick history for any global coin. |
| `GET /api/coins/multi?ids=<csv>` | `/coins/markets?ids={csv}` | Batch live figures for up to 30 global coin IDs (cached 60s). |
| `GET /api/gems` | `/onchain/networks/solana/new_pools` + `/onchain/pools/megafilter` | Fresh pools (`<=48h`), FDV >= $1M, wash-trade & liquidity filters. |
| `GET /api/nfts` | `/nfts/markets?asset_platform_id=solana&order=h24_volume_usd_desc` | Curated Solana NFT collections sorted by 24h volume momentum. |
| `GET /api/nfts/:id` | `/nfts/{id}` | Collection floor, 24h volume, supply & owners. |
| `GET /api/greed` | `/global` + `/global/fear_and_greed_chart?days=7` | CoinGecko Fear & Greed Index (0–100) + 7-day history. |
| `GET /api/trends` | `/onchain/networks/solana/trending_pools` + `/coins/{id}/ohlc` | Observed momentum & volume-turnover signals (never price predictions). |
| `GET /api/health` | `/ping` | Upstream latency, API key presence & cache metrics. |

### Solana Actions (Blinks), Jupiter Swap, Share & Alert routes

| Endpoint | Purpose | Protection & behavior |
|---|---|---|
| `GET /actions.json` | Solana Actions v2.2 domain mapping (`/blink/*` ↔ `/api/actions/token/*`) | CORS-enabled for Blink clients. |
| `GET /api/actions/token/:address` | Action metadata with token icon, stats & CoinCast safety verdict | Blocks action buttons automatically when `is_honeypot === true`. |
| `POST /api/actions/token/:address` | Builds unsigned Jupiter `VersionedTransaction` for Blink wallets | Rate-limited (`30/min` per IP); blocks honeypots. |
| `GET /api/swap/quote` | Live SOL → token Jupiter route quote & price impact | Rate-limited (`30/min` per IP); validates base58 mint & SOL amount. |
| `POST /api/swap/tx` | Builds unsigned base64 `VersionedTransaction` for connected wallet | Rate-limited (`30/min` per IP); never handles private keys. |
| `POST /api/swap/send` | Broadcasts user-signed base64 transaction to Solana RPC | Rate-limited (`12/min` per IP); strict 4 KB base64 size check. |
| `GET /blink/:address`, `GET /share/*` | Dynamic OpenGraph/Twitter share HTML & SSRF-safe cached coin icon proxy | Same-origin `/share/icon/*` raster validation (`<=4 MB`, image MIME only). |
| `GET /api/alerts/status` | Reports whether optional server Telegram bot / referral fee is enabled | Read-only status metadata. |
| `POST /api/alerts/telegram` | Optional server Telegram alert dispatch | Rate-limited (`5/min` per IP) + requires `TELEGRAM_ALERT_SECRET` or `TELEGRAM_ALLOWED_CHAT_IDS`. |

## Security, rate limiting & proxy rules

- **API key isolation** — `COINGECKO_API_KEY` stays strictly on the server (`x-cg-pro-api-key`
  to `https://pro-api.coingecko.com/api/v3`).
- **Input validation & body limits** — JSON bodies are capped at `8kb`; Solana addresses
  are validated against `^[1-9A-HJ-NP-Za-km-z]{32,44}$`; coin and NFT slugs are strictly
  whitelisted before any upstream request.
- **Tiered per-IP rate limiting** — memory-bounded fixed-window limiters emit standard
  `RateLimit-*` and `Retry-After` headers (`180/min` baseline `/api`, `45/min` batch
  `/multi`, `30/min` swap quote/build, `12/min` signed tx broadcast, `5/min` Telegram).
- **Telegram abuse lock** — even if `TELEGRAM_BOT_TOKEN` is configured, `POST /api/alerts/telegram`
  refuses anonymous public dispatch (`403 ALERT_AUTH_REQUIRED`) unless authenticated via
  timing-safe `TELEGRAM_ALERT_SECRET` (`X-Alert-Token` / `Bearer`) or restricted to
  `TELEGRAM_ALLOWED_CHAT_IDS`.
- **Caching & stale-if-error** — `60s` TTL cache (`1h` for `/api/rwas`) with `X-Cache: HIT|MISS|STALE`.
  If upstream fails within 10 minutes of a good fetch, the cached payload is served with
  `meta.stale: true`.

## Safety honesty (Tri-state model)

- Authority and honeypot fields are normalized as **tri-state** (`true` | `false` | `null` for
  unknown/unindexed), never coercing missing data to `false`.
- Pool liquidity (`reserve_in_usd`) preserves `null` when unavailable rather than coercing
  `null` to `$0`.
- Both `summarizeTokenSafety()` (backend Blinks) and `computeSafetyVerdict()` (frontend
  scanner) only emit **`Clear Forecast`** when `mint_authority === false`,
  `freeze_authority === false`, and pool liquidity is verified. When authority audit or
  pool liquidity is missing, CoinCast returns **`Insufficient Data`** and displays a
  verification warning inside the Jupiter Swap drawer.

## Frontend contract

- Talks only to same-origin `/api/...`.
- Polls every 60 seconds; when a background refresh fails, **retains the last-known-good
  snapshot** across all tabs (`Forecast`, `Market`, `Wallet`, `Signals`) and switches the
  status notch to `Stale` (`Initializing…` / `Syncing…` / `Live` / `Stale` / `Offline`).
- Cold-boot failures with no prior snapshot render an honest error card — never fake or
  sample market data.
