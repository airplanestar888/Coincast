# COINCAST — Catatan Project

## Tentang produk

COINCAST adalah dashboard pasar Solana yang mengubah data CoinGecko menjadi
jawaban jelas tanpa jargon:

- **Portfolio** — tempel alamat wallet (read-only, tanpa connect/import/create wallet)
- **PnL & Safety** — realized/unrealized PnL + pemeriksaan bendera merah (mint/freeze authority, honeypot, GT score)
- **Live Solana trading volume**
- **Gems** — koin baru yang tembus $1M FDV di Solana
- **NFT Solana** yang volumenya lagi naik
- **Greed & Trend signals** — dari data asli, BUKAN prediksi harga

## Akses API (sudah didapat)

- Key Analyst (CoinGecko) di `.env` root repo (atau `server/.env` sebagai
  override lokal) — `COINGECKO_API_KEY`, gitignored, tidak pernah di-commit
- Base URL: `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`
- REST + WebSocket termasuk; Webhook tidak
- Akses Analyst gratis berakhir 31 Des 2026; setelah itu perlu key berbayar atau Demo (fitur portfolio/pnl/safety butuh Analyst+)

## Keputusan arsitektur

1. **Key tidak boleh di front-end.** Key hanya hidup di backend proxy; front-end hanya memanggil `/api/...`. Key bocor = masalah besar.
2. **Tidak ada hasil palsu / prediksi.** Sinyal dihitung dari data asli (momentum, volume, listing baru) dan dilabeli sebagai sinyal tren, bukan prediksi harga. Frontend juga tidak punya fallback sample: kalau API gagal, tampil error jujur.
3. **UI bahasa biasa** — tanpa jargon, angka dulu, penjelasan seminimal mungkin.
4. **Data caveat** (hasil riset API):
   - Portfolio: endpoint balances hanya token fungible — NFT holdings tidak ikut.
   - Gems: `market_cap_usd` sering null untuk token belum terverifikasi — pakai `fdv_usd` ≥ $1M sebagai proksi.
   - NFT: hanya koleksi terkurasi yang terdaftar di CoinGecko.
   - Volume ekosistem Solana (kategori `solana-ecosystem`) ikut menghitung USDT/USDC/LINK — `native_volume_24h_usd` mengecualikan stablecoin.
   - "Live" = polling ber-cache (60 detik), bukan tick real-time.
5. **Integrasi Solana** lewat data onchain (balances, pools, trades, safety info) — read-only penuh.

## Catatan pengembangan

- Token baru/unlisted: fallback GeckoTerminal (info + pools) + nama diambil dari nama pool.
- Duplikat wallet: merge per alamat kontrak (multi-account), saldo dijumlahkan; akun saldo 0 disaring.
- Status koneksi di notch: Initializing… / Connecting… / Live / Offline; panel menahan snapshot terakhir saat refresh.
