# آریاسازه — سایت عمومی + پنل مدیریت (React + Vite + بک‌اند مستقل)

> ## ⚠️ وضعیت مهاجرت (مهم)
> این پروژه از Supabase به **زیرساخت اختصاصی** مهاجرت کامل شده است:
> **Fastify + MySQL 8.4 LTS + Drizzle ORM** در پوشه‌ی `server/`.
> - راهنمای راه‌اندازی محلی (Linux/Windows): [`docs/LOCAL-SETUP.md`](docs/LOCAL-SETUP.md)
> - مرجع API جدید: [`docs/API.md`](docs/API.md)
> - جدول تطبیق کامل وابستگی‌ها: [`docs/MIGRATION.md`](docs/MIGRATION.md)
> - استقرار روی VPS + پشتیبان‌گیری: [`docs/DEPLOY-VPS.md`](docs/DEPLOY-VPS.md)
>
> پوشه‌ی `supabase/` صرفاً **سند تاریخی** است و در اجرای جدید نقشی ندارد.
> بخش‌های قدیمی این README که به Supabase اشاره دارند، برای مرجع تاریخی باقی مانده‌اند.

---



این پروژه، وب‌سایت عمومی آریاسازه را حفظ می‌کند و یک لایه‌ی مدیریت واقعی مبتنی بر Supabase (PostgreSQL، Auth، RLS، Storage و Edge Functions) به آن اضافه می‌کند. هیچ داده‌ی ساختگی در داشبورد مدیریت تولید نمی‌شود؛ اگر پایگاه داده خالی باشد، عدد واقعی صفر و حالت خالی نمایش داده می‌شود و اگر اتصال پیکربندی نشده باشد، وضعیت عدم اتصال به‌صراحت اعلام می‌شود.

## وضعیت فعلی (مهم)

- کد فرانت‌اند و migrationها در این مخزن کامل هستند.
- **اتصال Supabase برقرار است**: مقادیر `VITE_SUPABASE_URL` و `VITE_SUPABASE_ANON_KEY` در `.env.local` قرار دارند (کلید publishable عمومی). migrationهای پایه روی پروژه اعمال شده‌اند؛ جدول‌های `site_sections`، `tests`، `categories`، `site_settings` و bucket `site-media` پاسخ می‌دهند و نوشتن ناشناس توسط RLS مسدود می‌شود.
- اگر بخش‌های «ترتیب»، «گالری» یا «شناخت بهتر خود» در فهرست بخش‌های پنل نبود، با دکمه‌ی **«افزودن بخش‌های استاندارد»** در `/admin/pages` (یا اجرای `supabase/migrations/20260103000000_layout_gallery_seed.sql`) ساخته می‌شوند.
- تست‌های زنده‌ی انجام‌شده: دریافت محتوای صفحه‌ی اصلی از دیتابیس، نمایش صفحه‌ی ورود واقعی در `/admin/login`، خطای «ایمیل یا رمز عبور نادرست است» برای اعتبارنامه‌ی اشتباه، و ارسال درخواست بازیابی رمز. ورود با حساب مدیر واقعی و عملیات نوشتن نیاز به اعتبارنامه‌ی مدیر دارد و در این محیط تست نشده است.

## معماری

```
src/
  App.tsx                 مسیرهای عمومی + /admin
  components/             سایت عمومی (Hero, Tests, CTA, Footer, SupportForm, …)
  site/PublicContent.tsx  صفحات عمومی CMS (مقالات، مجلات، کتاب‌ها، صفحات، متخصصان)
  lib/
    supabase.ts           کلاینت anon + خطاهای قابل‌فهم
    auth.tsx              نشست، پروفایل، نقش و مجوزها
    siteData.tsx          دریافت Hero/CTA/آزمون‌های منتشرشده + fallback شفاف
    types.ts              تایپ‌های دامنه
  admin/
    AdminApp.tsx          مسیرهای محافظت‌شده + صفحه‌ی Setup
    AdminShell.tsx        سایدبار/هدر/خروج امن
    LoginPage.tsx         ورود، بازیابی رمز، نمایش وضعیت نشست
    CrudPage.tsx          جدول/فرم/جست‌وجو/صفحه‌بندی/انتشار/حذف
    ui.tsx                کامپوننت‌های مشترک و اعلان‌ها
    hooks.ts              کوئری‌های فهرست با جست‌وجو و صفحه‌بندی سمت سرور
    pages/                داشبورد، کاربران، مدیران، آزمون‌ها، محتوا، رسانه،
                          پشتیبانی، متخصصان، سرویس‌ها/API، رویدادها، تنظیمات
supabase/
  config.toml             اجرای محلی
  migrations/             schema + RLS + trigger + seed مجوزها
  functions/admin/        Edge Function عملیات حساس (دعوت مدیر، نقش، بررسی سرویس)
scripts/bootstrap-admin.mjs  ساخت امن اولین مدیر ارشد (service_role، خارج از مرورگر)
```

### لایه‌ی داده

جدول‌های اصلی: `profiles`, `role_permissions`, `audit_logs`, `admin_invites`, `user_notes`, `site_settings`, `categories`, `pages`, `site_sections`, `tests`, `test_versions`, `test_questions`, `test_question_options`, `test_interpretations`, `articles`, `magazines`, `books`, `media`, `support_messages`, `support_replies`, `psychologists`, `psychologist_documents`, `service_settings`.

- نسخه‌ی منتشرشده‌ی آزمون با trigger قفل می‌شود و هنگام انتشار، `snapshot` (سؤال‌ها، گزینه‌ها، امتیازها، تفسیرها) در سمت سرور ساخته می‌شود.
- انتشار فقط پس از `approved` توسط نقش دارای `tests.review` و با نقش دارای `tests.publish` ممکن است (`publish_test_version`).
- تغییر نقش/وضعیت حساب از Edge Function و با بررسی مجوز سمت سرور انجام می‌شود؛ trigger از آخرین `super_admin` و تغییر نقش خود جلوگیری می‌کند.
- `audit_logs` فقط توسط triggerهای `SECURITY DEFINER` نوشته می‌شود و هیچ policy برای INSERT/UPDATE/DELETE کلاینتی ندارد.

### مجوزها

نقش‌ها: `super_admin`, `admin`, `content_manager`, `test_manager`, `support_agent`, `psychology_reviewer`.

مجوزها با `role_permissions(resource, action)` انعطاف‌پذیرند. نمونه‌ها: `content.write`, `tests.publish`, `tests.review`, `media.write`, `users.write`, `admins.write`, `support.read`, `settings.api`, `audit.read`, `psychologists.manage_documents`.
مدیر ارشد از تمام بررسی‌ها عبور می‌کند. در seed اولیه فقط `super_admin` مجوز `admins.write` دارد.

## راه‌اندازی

### پیش‌نیازها
- Node.js 20+
- یک پروژه‌ی Supabase (برای حالت کامل)
- Supabase CLI و Docker فقط برای حالت محلی اختیاری

### ۱) نصب و اجرا

```bash
npm install
cp .env.example .env.local
# مقادیر VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY را در .env.local قرار دهید
npm run dev
```

سایت: `http://localhost:5173` — پنل: `http://localhost:5173/admin`

### ۲) ساخت پروژه‌ی Supabase

1. در [supabase.com](https://supabase.com) پروژه بسازید.
2. `Project Settings → API` را باز کنید و `Project URL` و کلید `anon` (یا publishable) را در `.env.local` بگذارید.
3. در `Authentication → Providers → Email`، ثبت‌نام عمومی را غیرفعال نگه دارید (توصیه‌شده)؛ حساب مدیران با دعوت / bootstrap ساخته می‌شود.
4. `Authentication → URL Configuration` → `Site URL = http://localhost:5173` و `Redirect URLs` شامل `http://localhost:5173/admin/login`.

> در حالت Cloud هیچ‌گاه کلید `service_role` را در فایل `.env` با پیشوند `VITE_` یا در کد فرانت‌اند قرار ندهید.

### ۳) اعمال migrationها

روش CLI:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

روش SQL Editor (به‌ترتیب):

1. `supabase/migrations/20260101000000_init.sql`
2. `supabase/migrations/20260101000001_storage.sql`

migration دوم bucketهای `site-media` (عمومی) و `private-documents` (خصوصی) را می‌سازد و سیاست‌های Storage را تنظیم می‌کند. فایل‌های مجاز: JPEG/PNG/WebP/AVIF/PDF (سند خصوصی: PDF/JPEG/PNG). SVG و فایل اجرایی مجاز نیست.

### ۴) ساخت اولین مدیر ارشد (bootstrap)

```bash
SUPABASE_URL="https://YOUR_REF.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="..." \
ADMIN_EMAIL="you@example.com" \
ADMIN_PASSWORD="یک-رمز-قوی-حداقل-۱۲-کاراکتر" \
node scripts/bootstrap-admin.mjs
```

یا با دعوت ایمیلی:

```bash
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... ADMIN_EMAIL=... node scripts/bootstrap-admin.mjs --invite
```

- ثبت‌نام عمومی مدیر وجود ندارد؛ کاربر با ثبت‌نام مستقیم پروفایل `pending` و بدون نقش می‌گیرد و به پنل دسترسی ندارد.
- پروفایل سایر مدیران پس از این، فقط از صفحه‌ی «مدیران و دسترسی‌ها» و از طریق Edge Function دعوت می‌شود.

### ۵) استقرار Edge Function و secrets

```bash
supabase functions deploy admin
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=...   # در صورت نیاز پروژه
supabase secrets set OPENAI_API_KEY=...              # نمونه؛ هرگز در دیتابیس/فرانت‌اند نگذارید
```

در `service_settings.secret_name` فقط **نام** متغیر (مثلاً `OPENAI_API_KEY`) ثبت می‌شود. مقدار کلید در `Supabase secrets` می‌ماند. «بررسی کلید» و «بررسی اتصال» فقط با Edge Function مستقرشده کار می‌کنند و نتیجه‌ی ناموفق/پیکربندی‌نشده را صادقانه ثبت می‌کنند.

### ۶) اجرای محلی Supabase (اختیاری)

نیازمند **Docker Desktop** و Supabase CLI است. در این محیط نصب/اجرا نشده و مورد ادعا نیست.

```bash
supabase start
supabase db reset            # migrationها را اجرا می‌کند
# URL و anon key چاپ‌شده را در .env.local قرار دهید
supabase functions serve admin
```

`supabase/config.toml` ثبت‌نام عمومی را غیرفعال و redirectهای محلی را تنظیم کرده است.

## مرکز کنترل داشبورد مدیریت

داشبورد `/admin` با حفظ کامل قابلیت‌های قبلی (چهار کارت آماری، فعالیت مدیران، وضعیت سرویس‌ها، دسترسی سریع، مسیرها و فرم‌ها) توسعه یافته است.

**اعمال migration (ضروری برای بخش‌های جدید):** فایل‌های `supabase/migrations/` را به‌ترتیب نام اجرا کنید؛ آخرین فایل:
`20260104000000_dashboard_control_center.sql` — بدون تغییر مخرب و چندبار قابل اجراست. تا اجرای آن، بخش‌های جدید خالی می‌مانند و داشبورد با یک بنر شفاف همین را اعلام می‌کند (هیچ عدد ساختگی نمایش داده نمی‌شود).

| قابلیت جدید | منبع داده‌ی واقعی |
|---|---|
| کاربران فعال، رشد کاربران | `user_activity_days` (با `touch_last_seen()` از لحظه‌ی اجرای migration شروع می‌شود؛ گذشته بازسازی نمی‌شود) |
| آزمون‌های تکمیل‌شده، فعالیت و محبوب‌ترین آزمون‌ها، ریزش | `test_attempts` — فقط وضعیت و زمان، **بدون پاسخ‌ها**؛ مدیران فقط آمار تجمیعی را از توابع `admin_*` می‌بینند |
| کیفیت علمی آزمون‌ها | `tests` (ستون‌های جدید `source_reference`، `license_info`، `review_due_at`) + `test_versions.approved_at/approved_by` |
| نیازمند بررسی، اعلان‌ها | جدول‌های موجود (`support_messages`، `psychologists`، `test_versions`، محتوا) + `admin_notification_reads` |
| ترجیحات شخصی مدیر | `admin_preferences` (فقط صاحب حساب می‌خواند/می‌نویسد؛ حداکثر ۸ کیلوبایت) |
| وضعیت سرویس‌ها | بررسی زنده‌ی Supabase، Auth و Storage در همان لحظه؛ «بررسی‌نشده» وقتی بررسی ممکن نیست |

**تغییر سازگار در رفتار قبلی:** تریگر حسابرسی `profiles` فقط برای تغییر نقش، وضعیت، ایمیل و نام فعال است تا ثبت `last_seen_at` هزاران رویداد بی‌ارزش در `audit_logs` نسازد.

**محدودیت‌های شناخته‌شده**
- `test_attempts` هنوز تولیدکننده ندارد: تا زمانی که مسیر «اجرای آزمون توسط کاربر» ساخته نشود، آمار تکمیل/محبوبیت به‌درستی صفر است.
- درآمد نمایش داده نمی‌شود (سیستم پرداخت واقعی وجود ندارد). دسته‌ی «گزارش‌ها و تخلفات» هم اضافه نشد (جدول مربوطه وجود ندارد).
- ستون «نام مدیر» در فعالیت‌ها ایمیل ثبت‌شده در لاگ است (نام نمایشی نیاز به مجوز خواندن کاربران دارد).
- رنگ اصلی پنل `#5B6BD0` و متن ثانویه `#667085` است (کمی تیره‌تر از راهنمای `#6475D9` / `#7B8494`) تا کنتراست حداقل ۴.۵:۱ حفظ شود.
- تست‌شده: منطق SQL روی Postgres واقعی (PGlite) و رابط کاربری با پاسخ‌های شبیه‌سازی‌شده‌ی Supabase. ورود با حساب مدیر واقعی و اجرای migration روی پروژه‌ی زنده تست نشده است.

## حساب‌ها، مسیر آزمون، پنل متخصص و منوی قابل مدیریت

**Migration لازم:** `20260105000000_accounts_navigation_test_flow.sql` (پس از `20260104000000_dashboard_control_center.sql`). ترتیب فایل‌ها با نام مشخص است و هر دو چندبار قابل اجرا هستند.

| قابلیت | مسیر | منبع داده / امنیت |
|---|---|---|
| ثبت‌نام و ورود کاربر و متخصص | `/register`, `/login`, `/account` | Supabase Auth؛ `profiles.account_kind` از metadata ثبت‌نام و **فقط** توسط trigger سرور تعیین می‌شود؛ نقش مدیریتی هرگز از کلاینت قابل تنظیم نیست (trigger `guard_profile_self_update`) |
| فهرست و جزئیات آزمون | `/tests`, `/tests/:slug` | آزمون‌های `published + approved`؛ تعداد سؤال از snapshot نسخه‌ی منتشرشده |
| اجرای آزمون و نتیجه | `/tests/:slug/take`, `/tests/:slug/result/:attemptId` | توابع `start_test_attempt`, `save_test_answer`, `complete_test_attempt` — اعتبارسنجی گزینه‌ها و سؤال‌های الزامی و امتیازدهی (sum/average، ابعاد) **سمت سرور** از snapshot؛ پاسخ‌ها فقط برای خود کاربر قابل خواندن و برای مدیران غیرقابل دسترس |
| داشبورد کاربر | `/dashboard` | `test_results` و تلاش‌های ناتمام کاربر (RLS: فقط صاحب حساب) |
| درخواست همکاری متخصص | `/pro/apply` | `psychologist_applications`؛ بررسی در پنل مدیریت با `review_psychologist_application` (تأیید → ساخت پروفایل عمومی غیرفعال + تبدیل نوع حساب) |
| پنل متخصص | `/pro` | ویرایش پروفایل عمومی خود؛ `verification_status` و `is_active` فقط توسط مدیر |
| هدر و فوتر | پنل → «هدر و فوتر» | `site_navigation` + `site_settings['footer.general']`؛ بدون ردیف، منوی پیش‌فرض فعلی استفاده می‌شود |
| جزئیات کتاب/مجله، کتابخانه | `/books/:slug`, `/magazines/:slug`, `/library` | قالب مشترک جزئیات؛ منابع فقط اگر `resource_is_public` |

**قالب‌های استاندارد (بدون Page Builder):** آزمون (فهرست/جزئیات/اجرا/نتیجه)، مقاله (فهرست/جزئیات)، کتاب و مجله (فهرست/جزئیات مشترک)، کتابخانه، داشبورد کاربر، پنل متخصص. محتوای همه از پایگاه داده می‌آید.

**محدودیت‌های صادقانه**
- آمار «رهاشده» در داشبورد = شروع‌شده منهای تکمیل‌شده در بازه (تلاش‌های باز هم شامل می‌شوند)؛ پس از پایان آزمون‌ها دقیق‌تر می‌شود.
- DAU/MAU از لحظه‌ی اجرای migration ۶ ثبت می‌شود و گذشته بازسازی نمی‌شود.
- پنل متخصص فقط پروفایل و وضعیت تأیید دارد؛ نوبت‌دهی/پیام‌رسانی ساخته نشده است.
- آپلود مدارک توسط خود متخصص هنوز نیست (مدارک از پنل مدیریت در bucket خصوصی ثبت می‌شوند).
- تأیید ایمیل در پروژه‌ی شما فعال است (`mailer_autoconfirm=false`)؛ کاربر پس از ثبت‌نام باید لینک ایمیل را بزند.

## نگاشت CMS به سایت عمومی

| بخش سایت | منبع داده |
|---|---|
| Hero (عنوان، توضیح، دو CTA، تصویر اختیاری) | `site_sections` با `key='hero'` و `status='published'` (پیش‌نویس از طریق `draft_config`) |
| کارت‌های آزمون (عنوان، توضیح، زمان، نوع گزارش، دسته، ترتیب) | `tests` با `status='published'` و `review_status='approved'` |
| بنر پایان�� | `site_sections` با `key='cta'` |
| SEO پیش‌فرض | `site_settings` با `key='seo.default'` و `is_public=true` |
| مقالات/مجلات/کتاب‌ها | جدول‌های مربوطه با `status='published'` |
| صفحات ثابت | `pages` با `status='published'` در مسیر `/p/:slug` |
| متخصصان | `psychologists` با `is_active=true` و `verification_status='verified'` |

اگر Supabase پیکربندی نشده باشد یا اتصال خطا بدهد، سایت عمومی محتوای پیش‌فرض را نشان می‌دهد و در بخش آزمون‌ها هشدار می‌دهد. اگر پایگاه داده متصل باشد و آزمون منتشرشده‌ای وجود نداشته باشد، حالت خالی رسمی نمایش داده می‌شود و هیچ آزمون ساختگی جای داده‌ی واقعی نمی‌گذارد.

## تست‌ها

```bash
npx tsc --noEmit     # بررسی TypeScript
npm run build        # build نهایی Vite + single-file
npm run dev          # اجرای محلی
```

تست‌های انجام‌شده در این محیط (بدون credential):

- نصب وابستگی‌ها، `tsc --noEmit` بدون خطا و `npm run build` موفق.
- بارگذاری صفحه‌ی عمومی و بررسی نبود خطای کنسول/اسکرول افقی در عرض‌های ۳۶۰ تا ۱۴۴۰ (Playwright) — در صورت نصب مرورگر.
- `/admin` در حالت بدون Supabase → صفحه‌ی راهنمای اتصال، بدون فرم ورود جعلی.

تست‌های وابسته به Supabase که **انجام نشده‌اند**: ورود واقعی، دعوت مدیر، RLS، CRUD روی داده‌ی واقعی، آپلود Storage، انتشار آزمون، ثبت و پاسخ پیام، audit log.

### چه چیزی را خودتان بعد از اتصال تست کنید

1. ورود مدیر ارشد و خروج/بازیابی رمز.
2. ایجاد آزمون → افزودن نسخه/سؤال/گزینه/بازه‌ی تفسیر → ارسال برای بازبینی → تأیید با نقش `psychology_reviewer` → انتشار با `test_manager`/`super_admin` → مشاهده در صفحه‌ی اصلی.
3. تغییر متن Hero → ذخیره‌ی پیش‌نویس (سایت نباید تغییر کند) → انتشار (سایت باید تغییر کند).
4. آپلود تصویر، استفاده از URL در مقاله، سپس تلاش حذف (باید به‌دلیل استفاده‌شدن مسدود شود).
5. ثبت پیام از فرم پشتیبانی سایت → مشاهده در پنل → ثبت پاسخ → بررسی `audit_logs`.
6. قطع موقت اتصال شبکه/Supabase و بررسی پیام‌های خطا.

## محدودیت‌ها و موارد باقی‌مانده

- **اتصال Supabase**: تا وقتی `.env.local` و migration اجرا نشده‌اند، پنل فقط راهنمای Setup نشان می‌دهد.
- **ایمیل**: کانال ارسال پاسخ پشتیبانی (Resend/SMTP) پیاده‌سازی نشده است؛ پاسخ‌ها با `delivery_status='not_sent'` ذخیره می‌شوند و UI این را صریح اعلام می‌کند. دعوت مدیران از ایمیل داخلی Supabase Auth استفاده می‌کند (نیازمند تنظیم SMTP در پروژه‌ی واقعی برای تحویل مطمئن).
- **احراز هویت کاربران عمومی** و مسیر اجرای آزمون/ذخیره‌ی پاسخ‌ها و گزارش نتایج پیاده‌سازی نشده است؛ پنل فقط مدیریت نسخه و سؤال‌ها را پوشش می‌دهد. آزمون‌های منتشرشده در سایت معرفی می‌شوند.
- **ویرایشگر غنی**: متن مقالات/صفحات به‌صورت متن ساده ذخیره و با `white-space: pre-line` نمایش داده می‌شود (بدون `dangerouslySetInnerHTML`)؛ بنابراین ویرایشگر WYSIWYG و sanitizer سمت سرور وجود ندارد.
- **پرداخت/قیمت**: فیلدهای آزاد/قیمت در schema هستند، اما درگاه پرداخت و مدیریت سفارش پیاده‌سازی نشده‌اند.
- **سقف مصرف سرویس‌ها**: عدد آن صرفاً پیکربندی است؛ مصرف واقعی از ارائه‌دهنده خوانده نمی‌شود.
- **تأیید ایمیل کاربران** در جدول کاربران نمایش داده نمی‌شود، چون از API عمومی قابل خواندن نیست.
- **مدارک متخصصان**: مشاهده با signed URL و مجوز `psychologists.manage_documents` است؛ سیستم رزرو/ویزیت وجود ندارد.
- **تعداد پرسنل/درخواست‌ها**: `admin_invites` و `user_notes` محدود به مجوزها هستند؛ ویرایش ماتریس مجوزها فقط برای `super_admin` (به‌دلیل RLS) عملی است.
- **نرخ‌بندی فرم عمومی پشتیبانی** در سطح دیتابیس پیاده‌سازی نشده؛ برای محیط عملیاتی باید rate limiting/کپچا اضافه شود.
- **SPA fallback**: مسیرها با `BrowserRouter` هستند؛ سرور استاتیک باید درخواست‌های `/admin/*` و مسیرهای عمومی را به `index.html` هدایت کند (Vercel: rewrites، Nginx: `try_files`).

## امنیت — خلاصه

- RLS روی تمام جدول‌های عمومی/مدیریتی فعال است؛ نوشتن محتوا نیازمند `content.write`/`tests.write`/`media.write` است.
- تغییر نقش فقط در Edge Function با بررسی JWT + نقش سمت سرور؛ trigger از تنزل آخرین مدیر ارشد و تغییر نقش خود جلوگیری می‌کند.
- `service_role` هرگز در فرانت‌اند استفاده نمی‌شود؛ `.env.example` خالی است.
- کلیدهای API فقط در secrets سرور؛ در DB فقط `secret_name` و وضعیت پیکربندی.
- bucket خصوصی برای مدارک، `public=false` و policy فقط با مجوز مدیریت مدارک.
- audit log فقط‌خواندنی و سمت سرور نوشته می‌شود؛ رمز/توکن/پاسخ‌های خصوصی در آن ثبت نمی‌شود.
- SPA Header/Footer عمومی و صفحه‌ی Setup، داده‌ی حساسی را نمایش نمی‌دهند.

## دستورهای مفید

```bash
npm run dev
npm run build
npx tsc --noEmit
supabase db push
supabase functions deploy admin
supabase secrets list
node scripts/bootstrap-admin.mjs --help
```

---

## به‌روزرسانی ۲۰۲۶-۱۱-۰۹ — ثبت‌نام با OTP، سه نوع حساب، پشتیبانی دوطرفه، AI پشتیبانی

**فایل‌های جدید:** `supabase/migrations/20261109000000_auth_otp_support_ai.sql`، `supabase/functions/auth-gateway`، `supabase/functions/support-ai`، `supabase/functions/_shared/*`، `src/support/*`، `src/panels/PanelShell.tsx`.

### راه‌اندازی (به‌ترتیب)
1. **Migration**: پیش از اجرا، migrationهای `20261108000001..5` را (که در این مخزن نیستند) بررسی کنید—به‌ویژه اگر `handle_new_user` را تغییر داده‌اند. سپس `supabase db push` یا اجرای فایل در SQL Editor. فایل چندبار قابل اجراست.
2. **Edge Functions**: `supabase functions deploy auth-gateway --no-verify-jwt` و `supabase functions deploy support-ai`.
3. **Auth در داشبورد Supabase**: «Allow new users to sign up» را **خاموش** و «Confirm email» را **روشن** کنید. ثبت‌نام فقط از `auth-gateway` انجام می‌شود (با service role) و تا تأیید OTP نشستی صادر نمی‌شود.
4. **OTP در توسعه**: `cp supabase/functions/.env.example supabase/functions/.env` و `supabase functions serve --env-file supabase/functions/.env`؛ کد ۶ رقمی فقط در همین ترمینال چاپ می‌شود. بدون `APP_ENV=development` هیچ کدی چاپ نمی‌شود و ثبت‌نام «بسته» رد می‌شود (تا اتصال provider پیامک). برای پیامک واقعی، یک `OtpProvider` در `_shared/otp-provider.ts` اضافه کنید.
5. **AI پشتیبانی**: `supabase secrets set SUPPORT_AI_API_KEY=...` سپس در پنل مدیریت ← «سرویس‌ها و API» ردیف `support-ai` را با مدل/ارائه‌دهنده تنظیم و فعال کنید. مقدار کلید هرگز در دیتابیس یا فرانت‌اند نیست.

### مسیرها
`/register` (۳ نوع حساب) · `/login` (ایمیل/موبایل/نام کاربری) · `/verify` · `/forgot-password` · `/reset-password` · `/account` (کاربر) · `/pro` (روانشناس) · `/desk` (متخصص پشتیبان) · `/admin` (مدیر) · `/support` و `/support/:id` (دستیار هوشمند و تیکت‌ها).

---

## سیستم یکپارچه‌ی بهبود فردی (migration 20261111000000)

**زنجیره:** نتیجه‌ی آزمون ← قواعد پیشنهاد ← پیشنهاد مسیر ← برنامه‌ی شخصی (snapshot) ← اجرای تمرین ← پیشرفت/گزارش/آمار.

**پیش از استفاده:** فایل `supabase/migrations/20261111000000_improvement_paths.sql` را روی Supabase اعمال کنید (SQL Editor یا `supabase db push`). تا آن زمان صفحه‌های جدید پیام «ساختار نصب نشده است» نشان می‌دهند و هیچ داده‌ی ساختگی نمایش داده نمی‌شود. migration غیرمخرب و چندبار قابل اجراست؛ فقط یک trigger جدید (AFTER INSERT) روی `test_results` می‌افزاید که خطایش هرگز ثبت نتیجه را مختل نمی‌کند.

**مدیر (`/admin/improvement/*`):** مسیرها (مراحل/فعالیت‌ها، انتشار با اعتبارسنجی، نسخه‌بندی)، بانک تمرین (نوشتاری، چک‌لیست، خودارزیابی)، قواعد پیشنهاد (AND/OR، یک سطح گروه، اولویت، «قطعی»، گروه انحصاری) با ابزار آزمایش بدون ذخیره، و آمار. مجوز: resource `paths` با actionهای `read/write/publish` (برای `admin` و `test_manager` و `super_admin`).

**قواعد کلیدی:** مسیر منتشرشده فقط‌خواندنی است؛ برای ویرایش به پیش‌نویس برگردانید و دوباره منتشر کنید (نسخه +۱). هر کاربر حداکثر یک برنامه‌ی فعال دارد. پیشرفت = فعالیت‌های تکمیل‌شده ÷ فعالیت‌های غیررد‌شده، محاسبه‌شده سمت سرور. پاسخ‌های تمرین فقط برای خود کاربر قابل خواندن است (حتی مدیران نمی‌بینند).

**تست‌ها:** `node tests/improvement-flow.mjs` (پایگاه داده‌ی ایزوله)، `node tests/auth-security.mjs`، `DENO_BIN=... node tests/gateway-integration.mjs`، و `tests/ui-smoke.mjs` (با PLAYWRIGHT_ENTRY و سرور Vite).

## بازطراحی لندینگ، سیستم طراحی مات و «مدیریت صفحه‌ی اصلی» (۱۴۰۴/۱۴۰۵)

- **صفحه‌ی اصلی** با ترتیب: هدر یکپارچه با آسمان → Hero (قاب نامتقارن) → آزمون‌ها → دستیار هوشمند → پنل‌های تخصصی → مجلات → کتابخانه → نظرات → فوتر. همه‌ی سکشن‌ها از `site_sections` (کلیدهای `hero`, `landing-*`) خوانده می‌شوند؛ ترتیب با `sort_order` و نمایش با `enabled`.
- **سیستم طراحی مات**: هیچ `backdrop-filter`/شیشه‌ای وجود ندارد. گردی گوشه‌ها از `--radius-base` (پیش‌فرض ۱۲px) و رنگ‌ها از `--c-*` مشتق می‌شوند و از `site_settings` کلید `design.tokens` (`{published, draft}`) اعمال می‌شوند.
- **صفحات مستقل**: `/tests` (جست‌وجو/فیلتر/مرتب‌سازی/بارگذاری بیشتر)، `/ai`، `/about`، `/services`، `/panels/:slug`، `/testimonials`، `/magazines`، `/library`.
- **پنل مدیریت**: `/admin/landing` (سکشن‌ها + ظاهر سایت + هدر و فوتر؛ پیش‌نویس/انتشار/پیش‌نمایش با `?preview=1`) و `/admin/testimonials` (تأیید/رد/حذف/ترتیب).
- **Migration لازم**: `supabase/migrations/20261201000000_landing_redesign.sql` — جدول `testimonials` با RLS، نگاشت لنگرهای قدیمی منو به صفحات مستقل، ارتقای متن seed قدیمی Hero، ساخت `design.tokens` (همه idempotent).
- **تصاویر اختصاصی** (WebP، `public/images/landing/`): آسمان، Hero (دسکتاپ/موبایل)، مفهومی آزمون‌ها، بنر دستیار، سه پنل، مجلات، کتابخانه، شش کاور آزمون.

---

## هماهنگ‌سازی با دیتابیس واقعی و درگاه AI (مرحله‌ی دوم)

> ساختار دیتابیس، RLS، Storage، Vault و Realtime این مرحله توسط مسئول پروژه در Supabase ساخته شده است.
> در این مرحله **هیچ SQL، Migration، Deploy یا تغییر Secret** انجام نشده است.

### ⚠️ فایل migration ناهماهنگ
`supabase/migrations/20261210000000_platform_completion.sql` (از مرحله‌ی قبل) با ساختار واقعی دیتابیس **ناهماهنگ** است
(مثلاً `ai_credentials.model` و `secret_ref` را می‌سازد). آن را اجرا نکنید و `supabase db push` را تا تصمیم مسئول پروژه انجام ندهید.
پیشنهاد: حذف این فایل از مخزن و جایگزینی آن با `supabase db pull` از دیتابیس واقعی.

### استقرار Edge Function (توسط مسئول پروژه)
```bash
supabase functions deploy ai-gateway
supabase secrets set ALLOWED_ORIGINS="https://your-domain.ir,https://www.your-domain.ir"
# اختیاری: نسخه‌ی API توکن موقت Live (پیش‌فرض هماهنگ با SDK فعلی: v1alpha)
supabase secrets set GEMINI_LIVE_API_VERSION=v1alpha
```
کلیدهای Google/Groq در Secrets تابع قرار نمی‌گیرند؛ از پنل `/admin/ai` با RPCهای
`ai_admin_create_credential` / `ai_admin_rotate_credential_secret` مستقیماً به Vault منتقل می‌شوند.

### تست منطق درگاه با Mock (بدون کلید واقعی)
```bash
npx esbuild tests/ai-gateway-orchestrator.test.ts --bundle --platform=node --format=esm --outfile=/tmp/aigw.test.mjs && node /tmp/aigw.test.mjs
```

---

## بازطراحی جامع: Design System، قالب مشترک پنل‌ها، دستیار سراسری، مسیر بهبود، تفسیر AI و PWA

> در این مرحله هیچ SQL یا Migration اجرا نشده، هیچ Edge Function بازنویسی یا Deploy نشده و سورس `supabase/functions/ai-gateway` دست‌نخورده است.

### ساختار کد
| مسیر | نقش |
| --- | --- |
| `src/design/system.css` | Design System مرکزی: توکن‌ها (شعاع، سطوح شیشه‌ای، سایه، حرکت)، دکمه‌ها، فرم‌ها، قالب پنل، نوار پایین موبایل، Sheet، دستیار شناور، خط زمانی، لودینگ |
| `src/design/ui.tsx` | اجزای مشترک: `DsButton`، `Sheet` (Bottom Sheet در موبایل / پنجره در دسکتاپ)، `Skeleton*`، `Reveal`، `SmartImage`، `AppLoader`، `Avatar`، `EmptyState` |
| `src/layout/AppShell.tsx` | قالب مشترک همه‌ی پنل‌ها: سایدبار شیشه‌ای سمت چپ + بخش حساب ثابت، سربرگ، نوار پایین موبایل و منوی «بیشتر» |
| `src/panels/PanelShell.tsx` · `src/admin/AdminShell.tsx` | فقط «منوی مجاز هر نقش» و اکشن‌های سربرگ؛ هر دو روی `AppShell` |
| `src/App.tsx` | Layout Route برای پنل‌ها؛ `AssistantProvider` بالاتر از `Routes` |
| `src/assistant/*` | دستیار سراسری: `AssistantProvider` (وضعیت و اتصال Live)، `AssistantDock` (دکمه و پنجره‌ی شناور)، `AssistantChat`، `store.ts` (ذخیره‌ی مکالمات)، `intents.ts` (مسیرهای قطعی بدون مدل) |
| `src/growth/*` | مسیر بهبود: `GrowthPathPage` (منبع واحد)، `PathBuilderPage` (ساخت با گفت‌وگو)، `logic.ts` (منطق خالص)، `aiPaths.ts` |
| `src/interpretation/*` | تفسیر اختصاصی آزمون با AI و گفت‌وگوی وابسته به نتیجه؛ `guidance.ts` چارچوب تفسیری هر آزمون |
| `src/media/upload.ts` | آپلود با اعتبارسنجی، بهینه‌سازی تصویر، درصد پیشرفت، تلاش مجدد و جلوگیری از تکرار |
| `src/lib/tokens.tsx` · `src/admin/pages/AppearancePage.tsx` | تنظیمات ظاهر/حرکت/لودینگ متصل به Design System (ردیف موجود `site_settings` → `design.tokens`) |
| `public/manifest.webmanifest` · `public/sw.js` · `public/offline.html` · `src/lib/pwa.tsx` | Web App نصب‌پذیر |
| `supabase/proposed/` | Migration پیشنهادی (اجرا نشده) |

### تست‌ها
```bash
# منطق فرانت‌اند (۳۹ بررسی) و منطق درگاه AI با Mock (۳۱ بررسی)
npx esbuild tests/frontend-logic.test.ts --bundle --platform=node --format=esm --jsx=automatic "--define:import.meta.env={}" --outfile=/tmp/fe.test.mjs && node /tmp/fe.test.mjs
npx esbuild tests/ai-gateway-orchestrator.test.ts --bundle --platform=node --format=esm --outfile=/tmp/aigw.test.mjs && node /tmp/aigw.test.mjs
# تست مرورگری قالب‌ها و جریان‌ها با Supabase و درگاه AI شبیه‌سازی‌شده (۵۰ بررسی)
npm run build && npm i --no-save playwright && npx playwright install chromium && node tests/visual-shell.mjs
```
تست مرورگری هیچ درخواستی به پروژه‌ی واقعی نمی‌فرستد؛ بنابراین RLS، Realtime، اتصال واقعی Gemini Live و کلیدهای واقعی را پوشش نمی‌دهد.

### PWA
- Service Worker فقط در build نهایی ثبت می‌شود. فقط دارایی‌های ثابت هم‌مبدأ (`/images`، `/icons`) و `offline.html` کش می‌شوند؛ HTML اپ و هیچ درخواست Supabase/AI کش نمی‌شود.
- با تغییر `public/sw.js` (ثابت `VERSION`) کاربر اعلان «نسخه‌ی جدید آماده است» می‌بیند و با تأیید او فعال می‌شود.
