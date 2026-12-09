# COINCAST — Solana Market Dashboard

Live demo: https://coincast.envi.web.id

COINCAST is a Solana market dashboard that turns raw CoinGecko data into clear,
plain-language trend signals. Paste a wallet address to see a portfolio, check
how busy the Solana market is today, spot new coins gaining traction, and see
which Solana NFT collections are heating up.

## What it does

- **Pre-buy token safety scanner, In-App Swap & Watchlist Alerts** — paste any
  Solana token mint address (or share universal `/blink/<mint>`, `#token:<mint>`,
  `#coin:<id>`, `#nft:<id>` links across WhatsApp, X, Telegram, Discord, or any
  app) to get an instant plain-language **Safety Verdict** (`Clear Forecast`,
  `Proceed with Caution`, `Storm Warning`, or `Insufficient Data — Safety Unverified`
  when on-chain authority or pool liquidity data is missing), 24h buy/sell pressure,
  preview live **Jupiter Swap** routes with automatic safety warnings & swap SOL →
  token directly in-app, and save assets to a live Watchlist with 1-click **Browser
  Push / Liquidity Drop Alerts**.
- **Wallet radar & Multi-Wallet Connect (Portfolio)** — connect **Phantom**,
  **Solflare**, **Backpack**, or **OKX Wallet** (extension + mobile deep links)
  or paste any Solana address (`#<address>` / `/share/wallet/<address>`) to
  view SPL balances, allocation breakdown, PnL, tokenized RWA holdings, dust
  filtering, and on-chain safety flags (`GT Score`, mint/freeze authority,
  honeypot).
- **Live volume & Global Market scope (`Solana Spotlight ↔ All Market`)** — 24h
  trading volume for the Solana ecosystem, native volume (stablecoins excluded)
  vs total, most-traded coins, plus a 1-tap switch to global crypto market cap,
  BTC/ETH/SOL dominance, top global coins, top gainers, and 7-day CoinGecko OHLC
  detail sheets with Solana ecosystem badges.
- **Gems** — new Solana pools (`<=48h`) that hit $1M FDV, with real volume and
  liquidity filters (`thin liquidity` warnings included) plus per-token safety
  and 7-day charts.
- **NFTs** — Solana collections ordered by 24h volume momentum, with detail
  views (floor, volume, owners, supply).
- **Market weather** — CoinGecko's Fear & Greed Index (0–100) shown as a
  weather card (`Clear skies`, `Partly cloudy`, `Stormy weather`) with a
  7-day sentiment forecast strip.
- **Trend signals & telemetry** — momentum labels computed from pool 24h
  change and 30-minute OHLC moves alongside an interactive 24h candlestick
  chart (`SOL` + trending tokens). These are **trend signals, not price
  predictions**.

## Screenshots

| Forecast — market weather & pulse | Wallet radar — PnL, RWA & safety |
| --- | --- |
| ![Forecast](docs/screenshots/home-weather.png) | ![Wallet radar](docs/screenshots/wallet-radar.png) |

| Token detail — safety & 7d chart | Signals — 24h candlestick telemetry |
| --- | --- |
| ![Token detail](docs/screenshots/token-detail.png) | ![Signals](docs/screenshots/signals-telemetry.png) |

## Built from 1 December 2026

Work in this repo started on 1 December 2026. The public git history begins
with the initial import on 3 December; everything after that is committed on
`main`. Built in this window:

- Express proxy over CoinGecko with 18 data endpoints, 60s stale-if-error cache, and tiered per-IP rate limiting.
- Solana wallet flow: multi-wallet connect (Phantom, Solflare, Backpack, OKX), SPL + native SOL balances, PnL, tri-state safety flags, dust toggle, and RWA detection.
- Pre-buy token safety scanner: tri-state mint/freeze/honeypot checks (`Insufficient Data` protection against false positives), holder concentration, 24h buy/sell pressure, in-app Jupiter Swap, Solana Blinks, and Saved Watchlist.
- Market weather from the CoinGecko Fear & Greed Index with an interactive 7-day forecast strip.
- Market data: Solana Spotlight & Global Market overview, volume, new gems, NFT collections, trend signals, and 7d OHLC charts.
- Responsive 12-column WebGL2 Liquid Glass Bento UI (`Geist` typography, sticky CTA detail sheets, OpenGraph share previews) and a 28-check live smoke test suite.

## How Coingecko API is used

Every number in the app comes from CoinGecko. The backend is a small Express
proxy so the API key never leaves the server; the frontend only calls `/api/...`.

| COINCAST endpoint | CoinGecko behind it |
|---|---|
| `GET /api/portfolio?address=` | `/onchain/wallets/{address}/balances?networks=solana` |
| `GET /api/pnl?address=` | `/onchain/wallets/{address}/pnl?networks=solana&per_page=300` |
| `GET /api/safety?address=` | `/onchain/networks/solana/tokens/{address}/info` |
| `GET /api/tokens/multi?addresses=` | `/onchain/networks/solana/tokens/multi/{addresses}` |
| `GET /api/token/:address/chart` | `/onchain/networks/solana/tokens/{address}/ohlcv/hour` |
| `GET /api/token/:address` | `/coins/solana/contract/{address}` + `/onchain/networks/solana/tokens/{address}` (`/info`, `/pools`) |
| `GET /api/rwas` | `/rwas/issuers/list` + `/rwas/issuers/{id}` |
| `GET /api/volume` | `/coins/markets?category=solana-ecosystem&order=volume_desc` + `/coins/categories` |
| `GET /api/market/global` | `/global` + `/coins/markets?order=market_cap_desc` + `/coins/list?include_platform=true` |
| `GET /api/coin/:id` | `/coins/{id}` |
| `GET /api/coin/:id/chart` | `/coins/{id}/ohlc?days=7` |
| `GET /api/coins/multi?ids=` | `/coins/markets?ids={csv}` |
| `GET /api/gems` | `/onchain/networks/solana/new_pools` + `/onchain/pools/megafilter` |
| `GET /api/nfts` | `/nfts/markets?asset_platform_id=solana&order=h24_volume_usd_desc` |
| `GET /api/nfts/:id` | `/nfts/{id}` |
| `GET /api/greed` | `/global` + `/global/fear_and_greed_chart?days=7` |
| `GET /api/trends` | `/onchain/networks/solana/trending_pools` + `/coins/{id}/ohlc` |
| `GET /api/health` | `/ping` |

Responses are cached server-side for 60s and served with `X-Cache: HIT|MISS|STALE`
headers and tiered per-IP `RateLimit-*` protection. If CoinGecko fails and a
recent entry exists, the last good payload is served marked `"stale": true`
instead of a blank screen, and the frontend retains its last-known-good snapshot
with a `Stale` status badge during transient refresh hiccups. On cold boot with
no prior snapshot, the UI renders an honest error state — never mock or sample data.

Note: the proxy calls `https://pro-api.coingecko.com/api/v3` with the
`x-cg-pro-api-key` header and requires a CoinGecko Analyst plan key or higher
(used by wallet balances, PnL, token safety, megafilter, and RWAs). Free Demo
keys target `api.coingecko.com` and are not supported by this proxy as-is.

## How Solana is used

- All market data is Solana-scoped: the `solana-ecosystem` category, Solana
  on-chain pools, Solana NFT collections, and Solana RWA contract lookups.
- Wallet Radar reads on-chain SPL token balances, PnL, and token authority
  metadata (`mint_authority`, `freeze_authority`, holders, GT score) for any
  pasted Solana address, URL `#<address>`, or optional read-only Phantom
  public-key connect.
- **Solana Actions & Blinks (`actions.json` + `/api/actions/token/:address`)** —
  any `/blink/<mint>` URL conforms to the Solana Actions v2.2 spec, pairing
  CoinGecko's token safety verdict with safety-gated `0.1 SOL` / `0.5 SOL` /
  custom SOL Jupiter `VersionedTransaction` swap actions (automatically blocking
  flagged honeypots).
- **In-App Jupiter Swap (`/api/swap/quote` + `POST /api/swap/tx`)** — live
  on-chain route quotes, price impact checks, optional platform referral fee
  support (`JUPITER_FEE_BPS` / `JUPITER_FEE_ACCOUNT`), and wallet signing via
  Phantom / Solflare / Backpack (with automatic fallback to pre-filled Jupiter).
- **Read-only inspection by default** — browsing market weather, safety scans,
  and Wallet Radar never requires connecting a wallet; signing only happens if a
  user explicitly clicks `Sign & Swap`.

## Run it

```bash
# 1. Clone and add your key (never commit it)
git clone https://github.com/airplanestar888/Coincast.git
cd Coincast
cp .env.example .env
# edit .env and set COINGECKO_API_KEY (Analyst+ key for pro-api.coingecko.com)

# 2. Start the backend (serves the API and the web UI on the same origin)
cd server
npm install
npm start            # http://localhost:8140

# 3. Check it
npm run smoke        # hits every endpoint & safety/rate-limit check live (28 checks)
```

Environment: `COINGECKO_API_KEY` (required), `PORT` (default 8140),
`CACHE_TTL_MS` (default 60000), `HOST` (default 0.0.0.0), optional
`JUPITER_FEE_BPS` / `JUPITER_FEE_ACCOUNT`, `SOLANA_RPC_URL`, and optional
`TELEGRAM_BOT_TOKEN` (protected by `TELEGRAM_ALERT_SECRET` / `TELEGRAM_ALLOWED_CHAT_IDS`).
The `.env` file lives at the repo root; `server/.env` can override it locally.

## Project structure

```
.
├── web/                  # Frontend — vanilla HTML/CSS/JS, Bento UI, SVG icons, English UI
│   ├── index.html
│   ├── app.js
│   └── styles.css
├── server/               # Backend — Express proxy over CoinGecko + Solana Actions
│   ├── server.js         # routes, cache wrapper, Blink landing, static web/
│   ├── solana_actions.js # Solana Actions/Blinks v2.2 + Jupiter quote & tx builder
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
- Weather moods (`Clear skies`, `Partly cloudy`, `Stormy weather`), safety
  verdicts (`Clear Forecast`, `Proceed with Caution`, `Storm Warning`,
  `Insufficient Data`), and flags (`GT < 40`, mint/freeze authority, honeypot)
  are CoinCast computations over tri-state (`true` / `false` / `null`) CoinGecko
  data — missing safety or liquidity data is never treated as safe or `$0`, and
  nothing shown is financial advice.
- Gems use FDV because market cap is often null for unverified tokens, and
  pools with no real volume/liquidity are dropped.
- `/api/volume` reports both `total_volume_24h_usd` (matches CoinGecko's
  `solana-ecosystem` category, which includes USDT/USDC/LINK) and
  `native_volume_24h_usd` (stablecoins excluded).
- Data: CoinGecko API & GeckoTerminal. Attribution is shown in the UI.

## Attribution

Price and market data provided by [CoinGecko](https://www.coingecko.com).
On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com).

## License

MIT.
