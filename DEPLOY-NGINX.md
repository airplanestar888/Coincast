# Deploying COINCAST behind nginx

Assumes a Linux VPS with Node 18+, nginx and certbot, a domain whose DNS points
at the VPS, and the repo cloned somewhere like `/srv/coincast`.

## 1. Run the app

```bash
cd /srv/coincast
cp .env.example .env      # fill COINGECKO_API_KEY, never commit it
chmod 600 .env
cd server
npm install
PORT=8141 npm start       # API + UI on http://127.0.0.1:8141
```

Check it before touching nginx:

```bash
curl -s http://127.0.0.1:8141/api/health
```

For a permanent install, run it under systemd instead of a foreground shell:

```ini
[Unit]
Description=COINCAST
After=network.target

[Service]
WorkingDirectory=/srv/coincast/server
EnvironmentFile=/srv/coincast/.env
Environment=PORT=8141
ExecStart=/usr/bin/node server.js
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

## 2. nginx server block

```nginx
server {
    server_name coincast.example.com;

    client_max_body_size 20m;

    location / {
        proxy_pass http://127.0.0.1:8141;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }

    listen 80;
    listen [::]:80;
}
```

Enable it and add TLS:

```bash
sudo ln -s /etc/nginx/sites-available/coincast /etc/nginx/sites-enabled/coincast
sudo certbot --nginx -d coincast.example.com
sudo nginx -t && sudo systemctl reload nginx
```

## 3. Verify

```bash
curl -s -o /dev/null -w "HTTP %{http_code}\n" https://coincast.example.com
curl -s https://coincast.example.com/api/health | head -c 200; echo
```

The page should load and the notch should say **Live** (not Offline). If it says
Offline, check the Node process and the key.

## Notes

- The CoinGecko key never goes into nginx or the frontend; it lives only in
  `.env` (mode 600) and is read by the Node process.
- "Live" means polling the 60-second server cache, not real-time ticks.
- The app is read-only: it never asks for a signature or a private key.
