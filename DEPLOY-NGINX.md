# Deploy COINCAST ke https://coincast.envi.web.id

Status: server COINCAST sudah jalan di VPS (port 8141, detached via nohup,
log `/home/it/muse/coincast/server.log`). Yang kurang: DNS/routing + server
block nginx + sertifikat SSL. Langkah di bawah butuh **sudo** (dan akses
panel DNS) — user yang handle.

## 0. DNS dulu — PENTING, ini yang bikin URL publik belum jalan

Dicek 3 Des 16:0x WIB dari luar:

- `coincast.envi.web.id` resolve ke `198.18.25.100`, tapi yang menjawab
  adalah **Vercel** — `HTTP 404 "The deployment could not be found on Vercel"`.
  Artinya hostname ini saat ini diarahkan ke Vercel, BUKAN ke VPS.
- `xeno.envi.web.id` resolve ke `198.18.25.101` dan **hidup (HTTP 200)** —
  pola DNS-nya sama (A record ke 198.18.25.x), tapi routing per-hostname
  mengarahkannya ke VPS.

Jadi langkah nginx di bawah saja TIDAK cukup: `coincast.envi.web.id` harus
diarahkan ke VPS dulu, persis seperti `xeno.envi.web.id` diarahkan. Cek di
panel tempat DNS `envi.web.id` dikelola (tempat dulu xeno diset up) dan
arahkan `coincast` ke VPS (IP publik VPS: `103.166.137.142` — atau ke
target yang sama dengan yang dipakai `xeno`, kalau routing-nya lewat proxy).

Akses langsung `http://103.166.137.142:8141` dari luar juga TIDAK bisa
(UFW VPS hanya buka 22/80/443) — jadi jalur tes di HP memang harus lewat
nginx 80/443, bukan port 8141 langsung.

## 1. Buat server block (HTTP dulu, SSL ditambah certbot)

```bash
sudo tee /etc/nginx/sites-available/coincast.envi.web.id > /dev/null <<'EOF'
server {
    server_name coincast.envi.web.id;

    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:8141;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }

    listen 80;
    listen [::]:80;
}
EOF
```

Pola server block diambil dari `app.envi.web.id` / `blogx.envi.web.id`
(file xeno sendiri tidak bisa dibaca user `it` — permission denied —
tapi polanya sama).

## 2. Aktifkan + minta sertifikat (certbot sudah ter-install: /usr/bin/certbot)

```bash
sudo ln -s /etc/nginx/sites-available/coincast.envi.web.id /etc/nginx/sites-enabled/coincast.envi.web.id
sudo certbot --nginx -d coincast.envi.web.id
```

Certbot akan menambah sendiri blok `listen 443 ssl`, path sertifikat
`/etc/letsencrypt/live/coincast.envi.web.id/`, dan redirect HTTP -> HTTPS
(pilih opsi redirect saat ditanya).

## 3. Tes konfigurasi + reload

```bash
sudo nginx -t && sudo systemctl reload nginx
```

## 4. Verifikasi

```bash
curl -s -o /dev/null -w "HTTP %{http_code}\n" https://coincast.envi.web.id
curl -s https://coincast.envi.web.id/api/health | head -c 200; echo
```

Harus kembali 200 + halaman depan COINCAST. Di HP, Dynamic Island harus
menunjukkan **"Live"** (bukan "Data contoh") — artinya frontend memakai
data CoinGecko asli lewat proxy `/api/*`.

## Catatan

- Server COINCAST jalan via nohup (PID 257334, cek dengan
  `ss -tlnp | grep 8141`), BUKAN systemd service — mati kalau VPS reboot.
  Kalau mau permanen, buatkan `coincast.service` (mirip rencana xeno.service)
  di lain waktu.
- Port 8140 masih dipakai server contoh peninggalan agent backend
  (PID 233353) — bukan service, aman dibiarkan; jangan pakai port itu.
- Port 8137 = XENO, jangan diganggu. COINCAST di 8141.
- API key CoinGecko TIDAK PERNAH masuk nginx / frontend — key hanya dibaca
  server dari `/home/it/muse/coincast/.env` (mode 600).
