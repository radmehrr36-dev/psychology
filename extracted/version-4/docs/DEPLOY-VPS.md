# استقرار روی Linux VPS + پشتیبان‌گیری

این راهنما به هیچ شرکت هاستینگ خاصی وابسته نیست (Ubuntu 22.04/24.04 یا Debian 12).

---

## ۱) آماده‌سازی سرور

```bash
sudo apt update && sudo apt install -y nginx mysql-server-8.4 certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
sudo useradd -r -m -d /opt/ariasaze ariasaze || true
```

MySQL را امن کنید و دیتابیس بسازید:

```sql
CREATE DATABASE ariasaze CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'ariasaze'@'localhost' IDENTIFIED BY 'یک-رمز-قوی';
GRANT ALL PRIVILEGES ON ariasaze.* TO 'ariasaze'@'localhost';
FLUSH PRIVILEGES;
```

`/etc/mysql/mysql.conf.d/mysqld.cnf`:
```ini
[mysqld]
character-set-server = utf8mb4
collation-server = utf8mb4_unicode_ci
default-time-zone = '+00:00'
innodb_buffer_pool_size = 1G      # حدود ۵۰٪ رم
max_connections = 200
bind-address = 127.0.0.1          # هرگز عمومی نشود
```

## ۲) استقرار کد

```bash
sudo mkdir -p /opt/ariasaze && sudo chown ariasaze:ariasaze /opt/ariasaze
# کد را در /opt/ariasaze قرار دهید
cd /opt/ariasaze/server
npm ci --omit=dev
npm run build
cp .env.example .env    # مقادیر Production را تنظیم کنید
npm run db:migrate
npm run db:seed
BOOTSTRAP_ADMIN_EMAIL=... BOOTSTRAP_ADMIN_PASSWORD=... npm run admin:bootstrap

cd /opt/ariasaze
npm ci && npm run build     # خروجی: dist/index.html
```

`.env` در Production:
```env
NODE_ENV=production
HOST=127.0.0.1
PORT=8080
APP_ORIGINS=https://your-domain.ir,https://www.your-domain.ir
PUBLIC_APP_URL=https://your-domain.ir
TRUST_PROXY=true
COOKIE_SECURE=true
COOKIE_SAMESITE=lax
DATABASE_URL=mysql://ariasaze:PASSWORD@127.0.0.1:3306/ariasaze
SESSION_SECRET=...            # تصادفی ۴۸ بایتی
SECRETS_MASTER_KEY=...        # تصادفی ۳۲ بایتی، خارج از دیتابیس
OTP_PROVIDER=webhook
OTP_WEBHOOK_URL=https://sms-provider.example/send
STORAGE_DRIVER=local
STORAGE_LOCAL_ROOT=/var/lib/ariasaze/storage
```

> در Production اگر `COOKIE_SECURE=false` یا `OTP_PROVIDER=development` باشد، سرور عمداً بالا نمی‌آید.

فرانت‌اند را با `VITE_API_URL` خالی Build کنید تا از همان دامنه استفاده شود:
```bash
VITE_API_URL= npm run build
```

## ۳) سرویس systemd

`/etc/systemd/system/ariasaze-api.service`:
```ini
[Unit]
Description=Ariasazeh API
After=network.target mysql.service

[Service]
Type=simple
User=ariasaze
WorkingDirectory=/opt/ariasaze/server
EnvironmentFile=/opt/ariasaze/server/.env
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/var/lib/ariasaze/storage

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/ariasaze-queue.service` (Worker صف AI):
```ini
[Unit]
Description=Ariasazeh AI Queue Worker
After=ariasaze-api.service

[Service]
Type=simple
User=ariasaze
WorkingDirectory=/opt/ariasaze/server
EnvironmentFile=/opt/ariasaze/server/.env
ExecStart=/usr/bin/node dist/scripts/queue-worker.js
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo mkdir -p /var/lib/ariasaze/storage && sudo chown -R ariasaze:ariasaze /var/lib/ariasaze
sudo systemctl daemon-reload
sudo systemctl enable --now ariasaze-api ariasaze-queue
```

## ۴) Nginx

```nginx
server {
  listen 80;
  server_name your-domain.ir www.your-domain.ir;
  return 301 https://$host$request_uri;
}

server {
  listen 443 ssl http2;
  server_name your-domain.ir www.your-domain.ir;

  ssl_certificate     /etc/letsencrypt/live/your-domain.ir/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/your-domain.ir/privkey.pem;

  root /opt/ariasaze/dist;
  index index.html;
  client_max_body_size 30m;
  gzip on;
  gzip_types text/css application/javascript application/json image/svg+xml;

  location /api/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
  }

  location /ws {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
  }

  location / {
    try_files $uri $uri/ /index.html;
  }
}
```

```bash
sudo certbot --nginx -d your-domain.ir -d www.your-domain.ir
```

> فایل‌های خصوصی در `/var/lib/ariasaze/storage/private` هستند و **هیچ مسیر Nginx** به آن‌ها اشاره نمی‌کند؛ فقط از طریق `/api/v1/storage/private/...` با بررسی مجوز ارائه می‌شوند.

---

## ۵) پشتیبان‌گیری

### دیتابیس

`/usr/local/bin/ariasaze-backup.sh`:
```bash
#!/usr/bin/env bash
set -euo pipefail
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DEST=/var/backups/ariasaze
mkdir -p "$DEST"
mysqldump --single-transaction --routines --triggers --events \
  --default-character-set=utf8mb4 -u ariasaze -p"$DB_PASS" ariasaze \
  | gzip > "$DEST/db-$STAMP.sql.gz"
tar czf "$DEST/files-$STAMP.tar.gz" -C /var/lib/ariasaze storage
find "$DEST" -type f -mtime +14 -delete
```

کران روزانه:
```cron
15 2 * * * DB_PASS='...' /usr/local/bin/ariasaze-backup.sh >> /var/log/ariasaze-backup.log 2>&1
```

### بازیابی

```bash
gunzip < db-20260101T021500Z.sql.gz | mysql -u ariasaze -p ariasaze
tar xzf files-20260101T021500Z.tar.gz -C /var/lib/ariasaze
sudo chown -R ariasaze:ariasaze /var/lib/ariasaze/storage
sudo systemctl restart ariasaze-api
```

> **`SECRETS_MASTER_KEY` را جداگانه و امن نگه دارید.** بدون آن، کلیدهای AI در بک‌اپ قابل رمزگشایی نیستند.

---

## ۶) به‌روزرسانی

```bash
cd /opt/ariasaze && git pull
(cd server && npm ci --omit=dev && npm run build && npm run db:migrate)
npm ci && VITE_API_URL= npm run build
sudo systemctl restart ariasaze-api ariasaze-queue
```

## ۷) چک‌لیست امنیتی Production

- [ ] MySQL فقط روی `127.0.0.1`
- [ ] `COOKIE_SECURE=true` و HTTPS فعال
- [ ] `SECRETS_MASTER_KEY` خارج از دیتابیس و بک‌اپ دیتابیس
- [ ] `DEV_OTP_ALLOWLIST` خالی
- [ ] مسیر `storage/private` در Nginx تعریف نشده باشد
- [ ] بک‌اپ خودکار + تست بازیابی ماهانه
- [ ] `TRUST_PROXY=true` فقط پشت Nginx
