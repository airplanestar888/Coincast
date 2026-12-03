# COINCAST — Arsitektur & Kontrak Kerja

Panduan: `PROJECT.md` (catatan project). File ini: cara kita bangun + cara kerja dibagi 3.

## Stack

- **Frontend:** HTML/CSS/JS statis (tanpa framework berat), gaya iOS premium, smooth. Folder `web/`.
- **Backend:** Node.js + Express, satu server kecil sebagai proxy ke CoinGecko. Folder `server/`.
- **Kenapa ada backend:** API key CoinGecko TIDAK BOLEH ada di kode front-end. Front-end hanya memanggil proxy kita (`/api/...`), key hanya hidup di server (`.env`).
- **Jalanin lokal:** `npm install && npm start` (server serve frontend + API di satu port).
- **Deploy:** VPS tsb-mail (node, port menyusul — XENO pakai 8137, COINCAST pakai port lain).

## Struktur repo

```
COINCAST/
├── web/                  # FRONTEND — milik elon
│   ├── index.html
│   ├── app.js
│   └── styles.css
├── server/               # BACKEND — milik Hermes VPS
│   ├── server.js         # Express: serve web/ + route /api/*
│   ├── coingecko.js      # semua panggilan CoinGecko API
│   ├── cache.js          # cache server-side 60 detik per endpoint
│   └── package.json
├── .env.example          # COINGECKO_API_KEY= (tanpa key asli)
├── .gitignore            # .env, node_modules
├── PROJECT.md            # catatan project (sudah ada)
├── ARCHITECTURE.md       # file ini
└── README.md             # wajib buat juri (dibuat belakangan, pas submit)
```

## Kontrak API (proxy) — frontend ↔ backend

Frontend HANYA memanggil endpoint ini (jangan panggil CoinGecko langsung):

| Proxy endpoint | CoinGecko di baliknya | Data |
|---|---|---|
| `GET /api/portfolio?address=<wallet>` | `GET /onchain/wallets/{address}/balances` | total_value_usd, holdings (token, balance, price_usd, value_usd, h24 change). Hanya token fungible — NFT holdings TIDAK ikut. |
| `GET /api/volume` | `GET /coins/markets?category=solana-ecosystem&order=volume_desc` + `GET /coins/categories` | volume 24h per token + total volume ekosistem. Catatan: kategori ikut menghitung USDT/USDC/LINK, bukan volume murni Solana-native. |
| `GET /api/gems` | `GET /onchain/networks/solana/new_pools` (+ `GET /onchain/pools/megafilter` kalau perlu) | pool baru 48 jam terakhir, filter `fdv_usd >= 1.000.000` (market_cap_usd sering null — FDV jadi proksi). |
| `GET /api/nfts` | `GET /nfts/markets?asset_platform_id=solana&order=h24_volume_usd_desc` | floor price, market cap, volume 24h, perubahan volume. Hanya koleksi terkurasi yang terdaftar. |
| `GET /api/trends` | `GET /onchain/networks/solana/trending_pools` + `GET /coins/{id}/ohlc` | trending pools/token + OHLC buat sinyal tren. |
| `GET /api/greed` | `GET /global` + `GET /global/fear_and_greed_chart?days=7` | skor CoinGecko Fear and Greed Index (0–100), label sentimen, dan riwayat 7 hari. Sumbernya index resmi CoinGecko, bukan rumus volume sendiri. |
| `GET /api/health` | `GET /ping` | cek key + status API. |

Aturan proxy:
- Key dibaca dari `process.env.COINGECKO_API_KEY` saja, header `x-cg-pro-api-key`, base `https://pro-api.coingecko.com/api/v3`.
- Cache server-side 60 detik per endpoint (API-nya sendiri ber-cache 30–60 detik; "live" = polling, bukan tick real-time).
- "Forecast" = sinyal tren dari data asli (momentum, volume, listing baru). BUKAN prediksi harga. Jangan pernah menampilkan angka prediksi seolah-olah ramalan.
- Atribusi CoinGecko di UI di mana pun datanya tampil.

## Pembagian kerja (3 arah)

| Siapa | Bagian | Folder |
|---|---|---|
| **Boone** | Arsitektur + kontrak ini, repo, deploy, verifikasi, demo video + README submit | semua (review) |
| **Elon (Hermes)** | Frontend — UI iOS premium, smooth, bahasa biasa tanpa jargon | `web/` |
| **Hermes VPS** | Backend/proxy + integrasi CoinGecko + cache | `server/` |

Aturan main:
- Jangan sentuh folder orang lain. Kalau butuh perubahan kontrak API, bilang ke Boone dulu.
- Jangan commit `.env` atau key apa pun. `.env.example` saja.
- Frontend dibangun dulu pakai data mock sesuai kontrak di atas (biar tidak nunggu backend). Backend diganti mock dengan data asli begitu endpoint jadi.
- Bahasa UI: Indonesia, sederhana, tanpa jargon crypto.

## Urutan kerja

1. Boone: repo + file ini + `.env.example` + `.gitignore` (SELESAI sebagian — repo masih menunggu dibuat user, lihat bawah).
2. Elon: bangun `web/` pakai data mock.
3. Hermes VPS: bangun `server/` + sambung ke CoinGecko (key sudah ada di `/home/it/muse/coincast/.env`).
4. Boone: gabung, tes end-to-end di VPS, deploy, video demo, README, submit.

## Status repo

- Repo GitHub `airplanestar888/COINCAST` (publik) BELUM jadi — pembuatan via connector gagal 403 ("Resource not accessible by integration"). **User harus buat manual di github.com/new** (nama COINCAST, Public, centang "Add a README"), lalu kabari Boone. Setelah repo ada, Boone cek akses + push file.
