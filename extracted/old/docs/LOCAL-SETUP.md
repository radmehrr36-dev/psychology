# راه‌اندازی محلی آریاسازه (بدون نیاز به VPS)

پیش‌نیاز: **Node.js 20.11+**، **Docker + Docker Compose**، **npm**.

---

## ۱) بالا آوردن MySQL

```bash
docker compose up -d mysql
# اختیاری: Redis و Adminer
docker compose --profile cache --profile tools up -d
```

MySQL روی `127.0.0.1:3306` با دیتابیس `ariasaze` بالا می‌آید.
Adminer (اختیاری): <http://localhost:8081> — سرور `mysql`، کاربر `ariasaze`.

## ۲) پیکربندی بک‌اند

```bash
cd server
cp .env.example .env
```

دو مقدار را حتماً تولید کنید:

```bash
# SESSION_SECRET (حداقل ۳۲ کاراکتر)
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
# SECRETS_MASTER_KEY (دقیقاً ۳۲ بایت base64)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

> `SECRETS_MASTER_KEY` کلید اصلی رمزنگاری کلیدهای هوش مصنوعی است. **خارج از دیتابیس** نگه داشته می‌شود؛ اگر گم شود کلیدهای ثبت‌شده قابل بازیابی نیستند.

## ۳) نصب، Migration و Seed

```bash
cd server
npm install
npm run db:migrate     # ساخت ۸۲ جدول از دیتابیس خالی
npm run db:seed        # فقط نقش‌ها، مجوزها، زیرسیستم‌های AI و تنظیمات پایه
```

## ۴) ساخت اولین مدیر ارشد

هیچ رمز پیش‌فرضی در سورس وجود ندارد:

```bash
cd server
BOOTSTRAP_ADMIN_EMAIL=you@example.com \
BOOTSTRAP_ADMIN_PASSWORD='YourStrongPass123' \
BOOTSTRAP_ADMIN_NAME='مدیر ارشد' \
npm run admin:bootstrap
```

رمز باید حداقل ۱۲ کاراکتر و شامل حرف و عدد باشد. اگر مدیر ارشد از قبل وجود داشته باشد، اسکریپت از ساخت مجدد جلوگیری می‌کند.

## ۵) اجرای بک‌اند

```bash
cd server
npm run dev            # http://localhost:8080/api/v1/health
```

## ۶) اجرای فرانت‌اند

```bash
# در ریشه‌ی پروژه
cp .env.example .env.local     # VITE_API_URL=http://localhost:8080
npm install
npm run dev                    # http://localhost:5173
```

وارد `http://localhost:5173/login` شوید و با حساب مدیر ارشد وارد شوید.

---

## OTP در توسعه

`OTP_PROVIDER=log` باعث می‌شود کد تأیید **فقط در ترمینال بک‌اند** چاپ شود:

```
[OTP] register → 09121234567 : 483920
```

برای پیامک واقعی، `OTP_PROVIDER=webhook` و `OTP_WEBHOOK_URL` را تنظیم کنید؛ سرور `{destination, code, purpose}` را POST می‌کند.
`DEV_OTP_ALLOWLIST` فقط در `NODE_ENV=development` اثر دارد و در Production کاملاً نادیده گرفته می‌شود.

## Google OAuth (اختیاری)

اگر خالی بماند، ورود عادی بدون هیچ اختلالی کار می‌کند و فقط دکمه‌ی گوگل پیام «پیکربندی نشده» می‌دهد.

```env
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=http://localhost:8080/api/v1/auth/oauth/google/callback
```

در Google Cloud Console → Credentials → OAuth Client (Web application) همان Redirect URI را ثبت کنید.

## هوش مصنوعی

هیچ کلیدی در سورس یا `.env` نیست. پس از ورود مدیر:
**پنل مدیریت ← مدیریت هوش مصنوعی و APIها ← افزودن کلید**
کلید با AES-256-GCM رمزنگاری و فقط نسخه‌ی ماسک‌شده نمایش داده می‌شود. سپس Pool بسازید، کلید را متصل کنید و زیرسیستم را فعال کنید.

---

## تست‌ها

```bash
# منطق فرانت‌اند (۶۲ بررسی)
npx esbuild tests/frontend-logic.test.ts --bundle --platform=node --format=esm --jsx=automatic "--define:import.meta.env={}" --outfile=/tmp/fe.mjs && node /tmp/fe.mjs
# معماری دستیار (۱۳۹ بررسی)
npx esbuild tests/assistant-architecture.test.ts --bundle --platform=node --format=esm --jsx=automatic "--define:import.meta.env={}" --outfile=/tmp/as.mjs && node /tmp/as.mjs
# بک‌اند (۳۷ بررسی)
cd server && npm test
# بررسی تایپ
npx tsc --noEmit && (cd server && npm run typecheck)
# Build نهایی
npm run build
```

## رفع اشکال

| نشانه | علت / راه‌حل |
|---|---|
| `اتصال به MySQL برقرار نشد` | `docker compose ps` و `DATABASE_URL` را بررسی کنید |
| `SECRETS_MASTER_KEY باید ۳۲ بایت باشد` | با دستور تولید کلید مقدار جدید بسازید |
| خطای CSRF در اولین درخواست | صفحه را Refresh کنید تا کوکی `aria_csrf` ست شود |
| CORS در مرورگر | `APP_ORIGINS` باید دقیقاً شامل `http://localhost:5173` باشد |
| آپلود ناموفق | `STORAGE_LOCAL_ROOT` باید قابل نوشتن باشد |

---

## راه‌اندازی روی Windows

پیش‌نیاز: **Node.js 20.11+ (LTS)**، **Docker Desktop** (با WSL2 فعال) یا MySQL 8.4 نصب‌شده روی ویندوز.

```powershell
# ۱) MySQL با Docker Desktop
docker compose up -d mysql

# ۲) بک‌اند
cd server
Copy-Item .env.example .env
# مقادیر SESSION_SECRET و SECRETS_MASTER_KEY را تولید کنید:
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

npm install
npm run db:migrate
npm run db:seed

# ساخت مدیر ارشد (در PowerShell متغیرها این‌گونه تنظیم می‌شوند)
$env:BOOTSTRAP_ADMIN_EMAIL="you@example.com"
$env:BOOTSTRAP_ADMIN_PASSWORD="YourStrongPass123"
npm run admin:bootstrap

npm run dev        # http://localhost:8080/api/v1/health

# ۳) فرانت‌اند (در یک ترمینال دیگر، از ریشه‌ی پروژه)
Copy-Item .env.example .env.local
npm install
npm run dev        # http://localhost:5173
```

نکته‌های ویندوزی:
- اگر Docker Desktop ندارید، MySQL 8.4 Community را با MSI نصب کنید و `DATABASE_URL` را مطابق کاربر/رمز خود تنظیم کنید (کاربر دیتابیس باید دسترسی `CREATE/ALTER/REFERENCES` روی دیتابیس `ariasaze` داشته باشد).
- در CMD به‌جای `$env:X=` از `set X=` استفاده کنید.
- مسیر `STORAGE_LOCAL_ROOT=./var/storage` نسبی است و روی ویندوز هم کار می‌کند؛ فایل‌های خصوصی در `server\var\storage\private` نگه‌داری می‌شوند.
- پورت‌های پیش‌فرض: MySQL `3306`، بک‌اند `8080`، فرانت‌اند `5173`. اگر پورت ۳۳۰۶ آزاد نیست، `MYSQL_PORT` را در `docker-compose.yml` تغییر دهید.

## عیب‌یابی Migration (دیتابیس نیمه‌ساخته)

Migration Runner طوری طراحی شده که **قابل تکرار و قابل بازیابی** باشد:

```bash
cd server
npm run db:migrate
```

- هر Migration در جدول `__ariasaze_migrations` ثبت می‌شود و دوباره اجرا نمی‌شود.
- اگر اجرای قبلی وسط کار قطع شده باشد (دیتابیس نیمه‌ساخته)، دستور بالا را دوباره اجرا کنید؛ دستورات «جدول/ایندکس/约束 از قبل موجود» به‌صورت امن نادیده گرفته می‌شوند و بقیه کامل می‌شوند.
- هیچ Migrationای داده را حذف نمی‌کند (فقط CREATE/ADD).
- نام Constraintهای بلندتر از ۶۴ کاراکتر (محدودیت MySQL) به‌صورت خودکار و قطعی کوتاه می‌شوند.
- اگر Migration کلاً شکست، خطا همراه با دستور SQL مربوطه چاپ می‌شود؛ پس از رفع علت، همان `npm run db:migrate` را تکرار کنید.
