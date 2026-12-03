# COINCAST backend

Small Express proxy in front of CoinGecko. It exists so the API key stays on the
server: `web/` calls `/api/...` and never sees a key.

## Run

```bash
# from the repo root: put COINGECKO_API_KEY in .env (never commit it)
cd server
npm install
npm start                 # http://localhost:8140 (PORT=8141 for the VPS deploy)
npm run smoke             # hits every endpoint live, 12 checks
```

Environment: `COINGECKO_API_KEY` (required), `PORT` (default 8140),
`CACHE_TTL_MS` (default 60000), `HOST` (default 0.0.0.0).
If `../web/index.html` exists it is served from the same origin; otherwise the
server runs API-only.

## Endpoints

| Endpoint | CoinGecko behind it |
|---|---|
| `GET /api/portfolio?address=<solana wallet>` | `/onchain/wallets/{address}/balances?networks=solana` |
| `GET /api/volume` | `/coins/markets?category=solana-ecosystem&order=volume_desc` + `/coins/categories` |
| `GET /api/gems` | `/onchain/networks/solana/new_pools` + `/onchain/pools/megafilter` |
| `GET /api/nfts` | `/nfts/markets?asset_platform_id=solana&order=h24_volume_usd_desc` |
| `GET /api/nfts/:id` | `/nfts/{id}` |
| `GET /api/token/:address` | `/coins/solana/contract/{address}` + GeckoTerminal `/tokens/{address}/info` and `/pools` |
| `GET /api/greed` | `/coins/solana/market_chart?days=365&interval=daily` + `/coins/markets?ids=solana` |
| `GET /api/trends` | `/onchain/networks/solana/trending_pools` + `/coins/{id}/ohlc` |
| `GET /api/health` | `/ping` |

`GET /api` returns the same list as JSON.

Fields that upstream may not have, and what we send instead:

- `/api/token/:address` → `holders`: GeckoTerminal's `/tokens/{address}/info`
  returns `holders.count` for most tokens, so it is usually a number. When the
  token is not on GeckoTerminal at all it is `null` — hide the row, do not print
  "0" or "-".
- `/api/nfts/:id` → `creator`: CoinGecko's NFT payload has no creator field, so it
  is always `null` today. Hide the row.
- `/api/gems` → `age_hours`, `market_cap_usd`, `coingecko_coin_id`: `null` when
  GeckoTerminal has no creation time / no market cap / the token is unlisted.
  `age_hours` is always present as a key (number or `null`), never `undefined`.
- `/api/greed` → `score` uses the contracted formula (dividing by a *monthly*
  average volume), so a normal day sits at ratio ≈ 0.05 and the score clamps to
  0. `diagnostics.ratio_vs_daily` / `diagnostics.score_vs_daily` show the same
  day against the *daily* average for scale comparison.

Every response carries `meta: { cached, age_seconds, served_at }` and the headers
`X-Cache: HIT|MISS|STALE`, `X-Cache-Age`. Cache is 60s per endpoint, including
`/api/health`; "live" means polling cached data, not real-time ticks. If CoinGecko
fails and a recent entry exists, the last good payload is served marked
`"stale": true`.

## Data honesty

- Trend signals in `/api/trends` are computed from what already happened —
  pool 24h change (56%) and 30-minute OHLC close-to-close change (44%), with
  volume/liquidity turnover shown as activity only. They are labelled "sinyal
  tren", never a price forecast; every component is returned in `signal.basis`.
- `/api/gems` uses FDV because market cap is often null for unverified tokens,
  and it drops pools with no real volume/liquidity so wash-traded ghosts do not
  reach the UI.
- `/api/volume` reports both `total_volume_24h_usd` (matches CoinGecko's
  `solana-ecosystem` category, which includes USDT/USDC/LINK) and
  `native_volume_24h_usd` (stablecoins excluded).
- `/api/portfolio` is read-only and covers fungible SPL tokens only; CoinGecko
  does not return NFT holdings in that endpoint.
- Every payload comes from CoinGecko — attribute them in the UI.

## Files

- `server.js` — Express app, routes, cache wrapper, static `web/`
- `coingecko.js` — all CoinGecko calls + response shaping + signal math
- `cache.js` — TTL cache (60s) with stale-if-error
- `scripts/smoke.js` — live endpoint checks (`npm run smoke`)
