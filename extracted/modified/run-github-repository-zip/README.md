# آریاسازه — وب‌سایت روان‌شناسی و هوش مصنوعی

نسخه‌ی یکپارچه با معماری اختصاصی:

- **فرانت‌اند:** React 19 + Vite + TypeScript + Tailwind
- **بک‌اند:** Fastify + TypeScript
- **دیتابیس:** MySQL 8.4 + Drizzle ORM
- **ارتباط:** REST (`/api/v1`) + WebSocket (`/ws`)
- **فایل‌ها:** Storage Adapter محلی/S3
- **هوش مصنوعی:** کلیدها فقط در بک‌اند، رمزنگاری‌شده با `SECRETS_MASTER_KEY`

> هیچ وابستگی اجرایی به Supabase، PostgreSQL، PostgREST یا Edge Function وجود ندارد.
> پوشه‌ها/فایل‌های تاریخی حذف شده‌اند و تنها مرجع Schema، `server/drizzle/` است.

## ساختار

```
src/                 فرانت‌اند (صفحات عمومی، پنل کاربر/روان‌شناس/پشتیبانی، مدیریت)
server/src/          Fastify (auth، data/query، rpc، storage، AI gateway، Realtime)
server/src/db/       Drizzle Schema و migration
server/drizzle/      SQL تولیدشده و snapshot
docs/                راهنمای محلی، API و استقرار
scripts/             ابزار bootstrap مدیر (پوشش نازک روی admin:bootstrap)
```

## راه‌اندازی محلی

پیش‌نیاز: Node.js 20.11+ و MySQL 8.4.

```bash
# ۱) فرانت‌اند
npm install

# ۲) بک‌اند
cd server
npm install
cp .env.example .env       # فقط مقادیر غیرمحرمانه‌ی نمونه؛ Secret واقعی را اینجا نگذارید
npm run db:migrate
npm run db:seed
npm run dev                # http://127.0.0.1:8080/api/v1/health

# ۳) مدیر ارشد (ترجیحاً از محیط امن، نه داخل فایل)
BOOTSTRAP_ADMIN_EMAIL=you@example.com \
BOOTSTRAP_ADMIN_PASSWORD='یک-رمز-قوی-با-حرف-و-عدد' \
npm run admin:bootstrap

# ۴) فرانت‌اند در ترمینال دیگر
cd ..
VITE_API_URL=http://127.0.0.1:8080 npm run dev   # http://127.0.0.1:5173
```

**میزبان توسعه یکسان است:** `127.0.0.1` (نه ترکیب `localhost` و `127.0.0.1`).
این کار باعث می‌شود کوکی نشست و WebSocket روی یک میزبان کار کنند. در Production مقدار
`VITE_API_URL` را خالی بگذارید تا همه‌چیز از همان دامنه (پشت Nginx) برود.

## متغیرهای محیطی

| فایل | متغیر | توضیح |
|---|---|---|
| `.env.example` | `VITE_API_URL` | آدرس بک‌اند؛ فقط مقدار عمومی/غیرمحرمانه |
| `server/.env.example` | `DATABASE_URL` | اتصال MySQL از سمت سرور |
| `server/.env.example` | `HOST`, `PORT` | پیش‌فرض توسعه `127.0.0.1:8080` |
| `server/.env.example` | `APP_ORIGINS`, `PUBLIC_APP_URL` | CORS و لینک‌های بازگشتی |
| `server/.env.example` | `SECRETS_MASTER_KEY` | کلید رمزنگاری کلیدهای AI (نباید تغییر بی‌برنامه‌ریزی شود) |
| `server/.env.example` | `BOOTSTRAP_ADMIN_*` | فقط هنگام ساخت اولین مدیر |
| `server/.env.example` | `AI_*`, `STORAGE_*`, `OTP_*` | سرویس‌های بیرونی اختیاری |

`server/.env` و `.env.local` در Ignore هستند و نباید در آرشیو خروجی قرار بگیرند.

### هشدار چرخش `SECRETS_MASTER_KEY`

کلیدهای هوش مصنوعی موجود با کلید فعلی رمزنگاری شده‌اند. تغییر ساده‌ی این متغیر باعث
غیرقابل‌بازیابی‌شدن آن‌ها می‌شود. چرخش فقط با اسکریپت مهاجرت (رمزگشایی با کلید قبلی و
رمزنگاری مجدد با کلید جدید، همراه با پشتیبان‌گیری) مجاز است.

## کیفیت و آزمون

```bash
npm run build                 # Build فرانت‌اند (Vite)
npx tsc --noEmit              # Typecheck فرانت‌اند
cd server
npm run typecheck             # Typecheck بک‌اند
npm run build                 # Build بک‌اند
npm test                      # تست‌های واحد بک‌اند
```

تست‌های یکپارچه‌ی MySQL باید روی **دیتابیس آزمون جداگانه و قابل حذف** اجرا شوند؛
هیچ تستی روی دیتابیس واقعی/داده‌ی کاربر اجرا نمی‌شود. تست‌های بیرونی (OTP واقعی،
Google OAuth، Gemini) بدون کلید معتبر اجرا نمی‌شوند.

## امنیت — خلاصه

- ACL/RBAC سمت سرور؛ «نقش مدیریتی» با «مجوز همان عملیات» یکی نیست.
- مدارک خصوصی روان‌شناس فقط برای مالک همان سند و مدیر دارای مجوز بررسی می‌شود.
- RPCهای مدیریتی ورودی/مجوز/Audit دارند؛ داده‌ی خصوصی مراجع بین دو مشاور به اشتراک نمی‌رود.
- رمزها با Argon2id، OTP با HMAC و مقایسه‌ی زمان‌ثابت، کوکی‌های HttpOnly و CSRF.
- کلیدهای AI هرگز به مرورگر ارسال نمی‌شوند و خطاها Secret را چاپ نمی‌کنند.
- قواعد علمی: بدون تشخیص قطعی؛ تفسیر فقط از داده‌ی همان نسخه؛ هوش مصنوعی جایگزین متخصص نیست.

## CI

`.github/workflows/ci.yml` شامل نصب، Typecheck فرانت/بک، تست واحد، Build هر دو،
اجرای تست‌های یکپارچه در سرویس MySQL موقت، و بررسی نبود فایل محیطی در خروجی است.
