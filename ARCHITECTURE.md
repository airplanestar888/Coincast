# COINCAST — Architecture

How the app is put together and how the frontend and backend talk to each other.
Project notes live in `PROJECT.md`; setup and judge-facing docs live in `README.md`.

## Stack

- **Frontend** — static HTML/CSS/JS in `web/`. No framework, iOS-style layout.
- **Backend** — Node.js + Express in `server/`. It serves `web/` and the `/api/*`
  proxy on the same origin.
- **Why a backend exists** — the CoinGecko API key must never reach the browser.
  The frontend calls only `/api/...`; the key is read from `COINGECKO_API_KEY` in
  the server environment.
- **Run locally** — `cd server && npm install && npm start` serves the UI and API
  at `http://localhost:8140`.
- **Deploy** — one origin behind nginx with TLS; see `DEPLOY-NGINX.md`.

## Repo structure

```
COINCAST/
├── web/                  # frontend — HTML, CSS, JS
│   ├── index.html
│   ├── app.js
│   └── styles.css
├── server/               # backend — Express proxy
│   ├── server.js         # routes, cache wrapper, static web/
│   ├── coingecko.js      # CoinGecko calls + response shaping + signal math
│   ├── cache.js          # TTL cache with stale-if-error
│   └── scripts/smoke.js  # live endpoint checks (npm run smoke)
├── docs/screenshots/     # README images
├── .env.example          # key placeholder, no real key
├── README.md             # setup, API mapping, screenshots
├── PROJECT.md            # product notes
├── ARCHITECTURE.md       # this file
└── DEPLOY-NGINX.md       # deploy runbook
```

## API contract

The frontend only calls these endpoints. CoinGecko is never called from the
browser.

| Proxy endpoint | CoinGecko behind it | Notes |
|---|---|---|
| `GET /api/portfolio?address=<wallet>` | `/onchain/wallets/{address}/balances?networks=solana` | Fungible SPL tokens only; NFT holdings are not returned upstream. |
| `GET /api/pnl?address=<wallet>` | `/onchain/wallets/{address}/pnl?networks=solana&per_page=300` | Realized / unrealized PnL, read-only. |
| `GET /api/safety?address=<wallet>` | `/onchain/networks/solana/tokens/{address}/info` per top holding | Mint/freeze authority, honeypot, GT score. |
| `GET /api/tokens/multi?addresses=<csv>` | `/onchain/networks/solana/tokens/multi/{addresses}` | Batch logos/names, max 30 addresses, not cached. |
| `GET /api/token/:address` | `/coins/solana/contract/{address}` + GeckoTerminal `/tokens/{address}/info`, `/pools` | Pool-name fallback for very fresh tokens. |
| `GET /api/token/:address/chart` | `/onchain/networks/solana/tokens/{address}/ohlcv/hour` | 4h bars, about 7 days. |
| `GET /api/rwas` | `/rwas/issuers/list` + `/rwas/issuers/{id}` | Flattened address index; cached 1 hour. |
| `GET /api/volume` | `/coins/markets?category=solana-ecosystem&order=volume_desc` + `/coins/categories` | `native_volume_24h_usd` excludes stablecoins. |
| `GET /api/gems` | `/onchain/networks/solana/new_pools` + `/onchain/pools/megafilter` | Pools under 48h old, FDV ≥ $1M, wash-trade filters. |
| `GET /api/nfts` | `/nfts/markets?asset_platform_id=solana&order=h24_volume_usd_desc` | Curated collections only. |
| `GET /api/nfts/:id` | `/nfts/{id}` | Single collection detail. |
| `GET /api/greed` | `/global` + `/global/fear_and_greed_chart?days=7` | CoinGecko Fear & Greed Index; global, not Solana-only. |
| `GET /api/trends` | `/onchain/networks/solana/trending_pools` + `/coins/{id}/ohlc` | Trend signals, never price forecasts. |
| `GET /api/health` | `/ping` | Key + upstream + cache status. |

`GET /api` returns the same list as JSON. Unknown `/api/*` paths return a JSON
404.

## Proxy rules

- Key comes from `process.env.COINGECKO_API_KEY` only; header
  `x-cg-pro-api-key`; base `https://pro-api.coingecko.com/api/v3`.
- Solana addresses are validated as 32–44 base58 characters before any upstream
  call; NFT ids allow letters, digits and hyphens.
- Cache: 60s per endpoint, keyed per wallet/token where relevant. `/api/rwas`
  refreshes hourly; `/api/tokens/multi` is not cached.
- Every response carries `meta: { cached, age_seconds, served_at }` and
  `X-Cache: HIT|MISS|STALE`, `X-Cache-Age`.
- On upstream failure, a recent good payload is served with `"stale": true`; if
  there is nothing to serve, the client gets an honest error, never sample data.
- "Live" means 60-second polling of cached data, not real-time ticks.

## Data honesty

- Trend signals describe what already happened (pool 24h change and 30-minute
  OHLC close-to-close change). They are labelled signals, never forecasts.
- Gems use FDV because market cap is often null for unverified tokens, and pools
  without real volume/liquidity are dropped.
- Volume is reported both as the `solana-ecosystem` category total (which
  includes USDT/USDC/LINK) and as native volume with stablecoins excluded.
- Portfolio is read-only and covers fungible SPL tokens only.
- Every number comes from CoinGecko or GeckoTerminal. Attribution is shown in
  the UI, next to the data.

## Frontend contract

- Talks only to `/api/...` and never sees an API key.
- Polls every 60 seconds; panels keep their last snapshot while a refresh is in
  flight.
- Connection status lives in the notch: Initializing… / Connecting… / Live /
  Offline.
- If an endpoint fails, the panel shows an error card. There is no mock/sample
  fallback.
- Mobile-first column (430px) that stays usable on desktop.

## Deploy

The API and UI are served from one Node process. nginx terminates TLS and
proxies to it (`127.0.0.1:8141` on the demo host). `DEPLOY-NGINX.md` has the
server block and certbot steps. The process is currently started outside a
service manager, so a reboot needs a manual restart; a systemd unit is the
obvious next step.
