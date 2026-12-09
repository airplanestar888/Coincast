# COINCAST — Catatan Project

## Tentang produk

**CoinCast** (*Know the market before you make a move*) adalah dashboard cuaca pasar &
radar keamanan token Solana berbasis CoinGecko API:

1. **Understand the market** — *Market Weather* (CoinGecko Fear & Greed Index + forecast 7 hari),
   *Solana Pulse* (volume 24 jam ekosistem vs native non-stablecoin, harga SOL), serta
   switch instan **Solana Spotlight ↔ All Market** (kapitalisasi global, dominansi BTC/ETH/SOL,
   Top Global Coins, Top Gainers, Most Traded).
2. **Scan before buying** — *Token Scanner* pra-beli dengan model **tri-state jujur**
   (`true` / `false` / `null` unknown) yang membedakan `Clear Forecast`, `Proceed with Caution`,
   `Storm Warning`, dan **`Insufficient Data`** (tidak pernah mengklaim aman bila data
   *mint/freeze authority* atau likuiditas pool belum tersedia).
3. **Track opportunities** — *Wallet Radar* *read-only* (dukung multi-wallet connect
   **Phantom**, **Solflare**, **Backpack**, **OKX Wallet** maupun tempel alamat Solana) untuk
   melihat saldo SPL + Native SOL, Closed/Open PnL, eksposur RWA, pemeriksaan *Safety Check*,
   serta *Saved Watchlist* dengan *browser price/liquidity alerts*.
4. **Take action** — *In-App Jupiter Swap* (`SOL → token`) dengan *route preview*, *price impact*,
   peringatan risiko otomatis bila data keamanan belum lengkap/berisiko, *wallet signing*,
   serta **Solana Actions / Blinks v2.2** (`/blink/<mint>`).

## Keputusan arsitektur & keamanan

1. **API key 100% di backend.** `COINGECKO_API_KEY` hanya dibaca oleh Express proxy
   (`https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`). Frontend hanya
   memanggil `/api/...`.
2. **Data jujur tanpa angka palsu / false positive.**
   - Sinyal tren dihitung dari histori nyata (56% perubahan pool 24 jam + 44% OHLC 30 menit),
     bukan prediksi harga.
   - Bila audit on-chain atau likuiditas pool `null`, scanner menampilkan `Insufficient Data`
     (likuiditas `null` tidak pernah dianggap `$0`, dan data kosong tidak pernah dianggap aman).
   - Saat *auto-refresh* 60 detik mengalami gangguan jaringan sementara, UI mempertahankan
     *snapshot last-known-good* dan menandai indikator status menjadi `Stale`. Bila *cold boot*
     awal gagal total, UI menampilkan kartu error jujur (tanpa *mock data*).
3. **Perlindungan penyalahgunaan API (Rate Limiting & Auth Lock).**
   - Body JSON dibatasi `8kb`, seluruh parameter divalidasi ketat.
   - *Per-IP rate limiter* bertingkat melindungi `/api/*` (`180/menit`), batch `/multi`
     (`45/menit`), Jupiter quote/tx (`30/menit`), broadcast transaksi (`12/menit`), dan
     endpoint Telegram (`5/menit` + wajib `TELEGRAM_ALERT_SECRET` atau `TELEGRAM_ALLOWED_CHAT_IDS`).
4. **Desain UI Responsive Liquid Glass.**
   - Bento grid 12 kolom responsif (`max-width: 1040px` di desktop, 1 kolom di mobile) dengan
     *shared offscreen WebGL2 Liquid Glass engine* (otomatis *fallback* ke CSS *frosted glass*),
     tipografi `Geist` & `Geist Mono`, serta latar langit malam tenang berbintang hijau–ungu.
