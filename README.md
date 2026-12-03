# COINCAST — Solana Market Dashboard

Live demo: https://coincast.envi.web.id

COINCAST is a Solana market dashboard that turns raw CoinGecko data into clear,
plain-language trend signals. Paste a wallet address to see a portfolio, check
how busy the Solana market is today, spot new coins gaining traction, and see
which Solana NFT collections are heating up.

## What it does

- **Portfolio** — paste a Solana wallet address, get its token balances,
  PnL, and safety flags. Read-only. No wallet connect required, no import,
  no account creation.
- **Live volume** — 24h trading volume for the Solana ecosystem, native volume
  (stablecoins excluded) vs total, and the most-traded coins.
- **Gems** — new Solana pools that hit $1M FDV in the last 48h, with real
  volume and liquidity filters so wash-traded ghosts don't reach the UI.
- **NFTs** — Solana collections ordered by 24h volume momentum, with detail
  views (floor, volume, owners, supply).
- **Greed indicator** — today's Solana volume vs the monthly average, on a
  0–100 scale (Fear → Extreme Greed).
- **Trend signals** — momentum labels computed from pool 24h change and
  30-minute OHLC moves. These are **trend signals, not price predictions**.

## How the CoinGecko API is used

Every number in the app comes from CoinGecko. The backend is a small Express
proxy so the API key never leaves the server; the frontend only calls `/api/...`.

| COINCAST endpoint | CoinGecko behind it |
|---|---|
| `GET /api/portfolio?address=` | `/onchain/wallets/{address}/balances?networks=solana` |
| `GET /api/pnl?address=` | `/onchain/wallets/{address}/pnl?networks=solana&per_page=300` |
| `GET /api/safety?address=` | `/onchain/networks/solana/tokens/{address}/info` |
| `GET /api/tokens/multi?addresses=` | `/onchain/networks/solana/tokens/multi/{addresses}` |
| `GET /api/token/:address/chart` | `/onchain/networks/solana/tokens/{address}/ohlcv/hour` |
| `GET /api/token/:address` | `/coins/solana/contract/{address}` + GeckoTerminal `/tokens/{address}/info`, `/pools` |
| `GET /api/rwas` | `/rwas/issuers/list` + `/rwas/issuers/{id}` |
| `GET /api/volume` | `/coins/markets?category=solana-ecosystem&order=volume_desc` + `/coins/categories` |
| `GET /api/gems` | `/onchain/networks/solana/new_pools` + `/onchain/pools/megafilter` |
| `GET /api/nfts` | `/nfts/markets?asset_platform_id=solana&order=h24_volume_usd_desc` |
| `GET /api/nfts/:id` | `/nfts/{id}` |
| `GET /api/greed` | `/coins/solana/market_chart?days=365&interval=daily` + `/coins/markets?ids=solana` |
| `GET /api/trends` | `/onchain/networks/solana/trending_pools` + `/coins/{id}/ohlc` |
| `GET /api/health` | `/ping` |

Responses are cached server-side for 60s and served with `X-Cache: HIT|MISS|STALE`
headers. If CoinGecko fails and a recent entry exists, the last good payload is
served marked `"stale": true` instead of a blank screen. The frontend never
falls back to sample data — if an endpoint is unreachable it shows an honest
error state.

Note: the portfolio/PnL/safety endpoints (`/onchain/wallets/...`) need a
CoinGecko Analyst plan key or higher. The free Demo key works for volume, gems,
NFTs, greed, and trends. This project is developed with an Analyst key.

## How Solana is used

- All market data is Solana-scoped: the `solana-ecosystem` category, Solana
  onchain pools (GeckoTerminal), and Solana NFT collections.
- Portfolio reads onchain SPL token balances for a pasted Solana address.
- No wallet connection or transaction signing — the app is read-only by design,
  so someone new to crypto can use it without a wallet.

## Run it

```bash
# 1. Clone and add your key (never commit it)
git clone https://github.com/airplanestar888/Coincast.git
cd COINCAST
cp .env.example .env
# edit .env and set COINGECKO_API_KEY (get one at https://www.coingecko.com/en/api)

# 2. Start the backend (serves the API and the web UI on the same origin)
cd server
npm install
npm start            # http://localhost:8140

# 3. Check it
npm run smoke        # hits every endpoint live, 12 checks
```

Environment: `COINGECKO_API_KEY` (required), `PORT` (default 8140),
`CACHE_TTL_MS` (default 60000), `HOST` (default 0.0.0.0).
The `.env` file lives at the repo root; `server/.env` can override it locally.

## Project structure

```
.
├── web/                  # Frontend — vanilla HTML/CSS/JS, iOS-style, English UI
│   ├── index.html
│   ├── app.js
│   └── styles.css
├── server/               # Backend — Express proxy over CoinGecko
│   ├── server.js         # routes, cache wrapper, static web/
│   ├── coingecko.js      # all CoinGecko calls + shaping + signal math
│   ├── cache.js          # 60s TTL cache with stale-if-error
│   └── scripts/smoke.js  # live endpoint checks
├── PROJECT.md            # project notes
├── ARCHITECTURE.md       # API contract between frontend and backend
└── DEPLOY-NGINX.md       # how the live demo is deployed (nginx + certbot)
```

## Data honesty

- Trend signals describe what already happened (pool 24h change, OHLC
  close-to-close change). They are labelled as signals, never as forecasts.
- Gems use FDV because market cap is often null for unverified tokens, and
  pools with no real volume/liquidity are dropped.
- `/api/volume` reports both `total_volume_24h_usd` (matches CoinGecko's
  `solana-ecosystem` category, which includes USDT/USDC/LINK) and
  `native_volume_24h_usd` (stablecoins excluded).
- Data: CoinGecko. Attribution is shown in the UI.

## License

MIT.
