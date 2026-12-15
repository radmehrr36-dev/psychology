# مهاجرت آریاسازه از Supabase به زیرساخت اختصاصی

این سند، **Dependency Inventory** و نقشه‌ی مهاجرت واقعی پروژه است.
مبنای طراحی، **Migrationهای فعال موجود در مخزن** (`supabase/migrations/*.sql`) و **سورس واقعی Edge Functionها** بوده است؛ هیچ ساختار یا منطقی حدس زده نشده و هیچ اتصالی به حساب Supabase کاربر برقرار نشده است.

---

## ۱. معماری نهایی

```
مرورگر (React + Vite + TS — بدون تغییر ظاهری)
        │  HTTPS + Cookie(HttpOnly) + CSRF
        ▼
Fastify API  /api/v1            ← Node.js 20 + TypeScript + Zod
   ├── auth        نشست مستقل، Argon2id، OTP HMAC، Google OAuth2
   ├── data        لایه‌ی کوئری با Policy Engine (جایگزین RLS)
   ├── rpc         ۶۵ عملیات سرور (جایگزین توابع PostgreSQL)
   ├── ai          Gateway + Orchestrator + Queue + Live Token
   ├── storage     Adapter محلی / S3
   └── /ws         WebSocket با مجوز مستقل هر اتاق
        │
        ▼
MySQL 8.4 LTS (Drizzle ORM + Drizzle Kit)   +   فایل‌سیستم/S3   +   Redis (اختیاری)
```

**۷۱ جدول فعال PostgreSQL + ۶ جدول پیشنهادی → ۸۲ جدول MySQL** (جدول `users` حاصل ادغام `auth.users` و `public.profiles` است).

---

## ۲. فهرست کامل وابستگی‌ها و جایگزین‌ها

| # | قابلیت | محل استفاده در پروژه | عملیات قبلی (Supabase) | سرویس جایگزین | API جدید | وضعیت | تست |
|---|---|---|---|---|---|---|---|
| ۱ | اتصال دیتابیس | `src/lib/supabase.ts` (حذف شد) | `createClient(url, anonKey)` | `src/lib/backend.ts` + `src/lib/api/client.ts` | `POST /api/v1/data/query` | ✅ انجام شد | `policies.test.ts` |
| ۲ | کوئری جدول‌ها (۳۲۱ فراخوانی، ۵۷ جدول) | ۸۳ فایل `src/**` | PostgREST `.from().select().eq()...` | QueryBuilder سازگار روی API اختصاصی | `POST /data/query` · `POST /data/batch` | ✅ انجام شد | ۱۱ تست سیاست |
| ۳ | RLS (تمام Policyها) | `supabase/migrations/*.sql` | Row Level Security | `server/src/modules/data/policies.ts` (Deny-by-default) | تزریق شرط در هر کوئری | ✅ انجام شد | `policies.test.ts` |
| ۴ | RPCها (۶۰ تابع فراخوانی‌شده) | `pro/api.ts`، `site/testFlow.ts`، `improvement/api.ts`، … | `supabase.rpc(name, args)` | `server/src/modules/rpc/*` | `POST /api/v1/rpc/:name` | ✅ انجام شد | `scoring.test.ts` |
| ۵ | Auth (نشست، ورود، ثبت‌نام) | `src/lib/auth.tsx`، `site/AuthPages.tsx` | Supabase Auth + JWT | `server/src/modules/auth/*` | `/auth/session`,`/login`,`/register`,`/verify`,`/logout` | ✅ انجام شد | `security.test.ts` |
| ۶ | OTP و Rate Limit | `auth-gateway`، `auth_otps`، `auth_rate_hit` | Edge Function + RPC | `issueOtp/consumeOtp` + `rateHit` | `/auth/register`,`/verify`,`/resend` | ✅ انجام شد | HMAC + normalize |
| ۷ | Google OAuth / اتصال حساب | `signInWithOAuth`, `linkIdentity` | Supabase OAuth Provider | OAuth 2.0 مستقیم + State هش‌شده | `/auth/oauth/google/{start,callback,link}` | ✅ زیرساخت آماده (بدون کلید) | نیازمند کلید واقعی |
| ۸ | بازیابی/تغییر رمز | `resetPasswordForEmail`, `updateUser` | Supabase Auth | OTP + Argon2id + ابطال نشست‌ها | `/auth/password/{reset-request,reset,change}` | ✅ انجام شد | `security.test.ts` |
| ۹ | Storage عمومی | `media/upload.ts`، `admin/upload.ts` | Supabase Storage `site-media` | Local/S3 Adapter | `POST /storage/upload`, `GET /storage/public/:bucket/*` | ✅ انجام شد | `safePath` traversal |
| ۱۰ | Storage خصوصی | `psychologist_documents`، `chat-attachments` | Bucket خصوصی + Policy | خارج از Web Root + دسترسی مجاز | `GET /storage/private/...`, `POST /storage/sign` | ✅ انجام شد | تست مسیر |
| ۱۱ | Realtime (۱۷ کانال) | `Messenger`, `SessionsCenter`, `notify`, `TicketThread` … | `supabase.channel().on('postgres_changes')` | WebSocket احراز هویت‌شده + Polling Fallback | `GET /ws` | ✅ انجام شد | نیازمند تست مرورگری |
| ۱۲ | Edge Function `ai-gateway` | `src/lib/ai.ts` | Deno Edge Function | `server/src/modules/ai/*` | `POST /functions/ai-gateway` | ✅ انجام شد | ۹ تست Orchestrator |
| ۱۳ | Edge Function `auth-gateway` | `src/lib/gateway.ts` | Deno Edge Function | `authRoutes` + نگاشت اکشن‌ها | `POST /functions/auth-gateway` → `/auth/*` | ✅ انجام شد | — |
| ۱۴ | Edge Function `support-ai` | `src/support/AiChat.tsx` | Deno Edge Function | `POST /functions/support-ai` | همان قرارداد | ✅ انجام شد | — |
| ۱۵ | Edge Function `admin` | `admin/backend.ts` | Deno Edge Function | RPCهای `admin_*` با Audit | `POST /rpc/admin_*` | ✅ انجام شد | تست سیاست |
| ۱۶ | Vault / کلیدهای AI | `ai_admin_create_credential` | Supabase Vault | AES-256-GCM + `SECRETS_MASTER_KEY` خارج از DB | `POST /rpc/ai_admin_*` | ✅ انجام شد | ۳ تست رمزنگاری |
| ۱۷ | Gemini Live Token | `assistant/liveSession.ts` | `authTokens.create` در Edge | همان SDK روی سرور، نقش‌محور | `action: live_token` | ✅ انجام شد | نیازمند کلید واقعی |
| ۱۸ | صف AI | `ai_request_queue` + `process_queue` | RPC اتمیک | `SELECT … FOR UPDATE SKIP LOCKED` | `action: process_queue` · `npm run queue:work` | ✅ انجام شد | — |
| ۱۹ | Triggerها | `handle_new_user`, `guard_*`, `prevent_session_overlap`, `lock_published_version`, `audit_row_change` … | Trigger PostgreSQL | سرویس‌های سرور + Transaction + ستون‌های محافظت‌شده | داخل RPCها | ✅ انجام شد | `policies.test.ts` |
| ۲۰ | Bootstrap مدیر | `scripts/bootstrap-admin.mjs` | service_role | `server/src/scripts/bootstrap-admin.ts` | `npm run admin:bootstrap` | ✅ انجام شد | محافظ آخرین Super Admin |
| ۲۱ | متغیرهای محیطی | `.env.local`, `VITE_SUPABASE_*` | کلید عمومی Supabase | فقط `VITE_API_URL` | — | ✅ انجام شد | Build بدون کلید |
| ۲۲ | پکیج `@supabase/supabase-js` | `package.json` | SDK | حذف کامل از Dependencies | — | ✅ حذف شد | `npm run build` |

---

## ۳. منطق PostgreSQL که به سرویس منتقل شد

| تابع/Trigger اصلی | مقصد در بک‌اند |
|---|---|
| `start_test_attempt`, `save_test_answer`, `complete_test_attempt`, `abandon_test_attempt` | `rpc/tests.ts` (اتمیک + قفل ردیف) |
| `publish_test_version`, `approve_test_version`, `lock_published_version`, `guard_question_edit` | `rpc/tests.ts` + ستون‌های `protectedColumns` |
| `generate_improvement_recommendations`, `my_improvement_overview`, `my_path_recommendations`, `complete_plan_activity`, `improvement_plan_metrics` | `rpc/improvement.ts` |
| `is_verified_psychologist`, `counselor_has_scope`, `counselor_can_read_history`, `log_counselor_access` | `rpc/counselor.ts` |
| `pro_*` (۲۸ تابع: مراجعان، پرونده، آزمون، مسیر، مراحل، تمرین‌ها) | `rpc/counselor.ts` · `rpc/counselor-paths.ts` |
| `recompute_counselor_path_steps`, `counselor_path_metrics` | `recomputeSteps()` · `pathMetrics()` |
| `prevent_session_overlap` | `assertNoOverlap()` + ستون `ends_at` + ایندکس ترکیبی |
| `pro_create_session`, `pro_update_session`, `pro_propose_alternative`, `client_*_session` | `rpc/care.ts` |
| `send_counselor_message`, `mark_counselor_messages_read` | `rpc/care.ts` + رویداد بلادرنگ |
| `support_*`, `owns_ticket`, `specialist_can_access` | `rpc/platform.ts` |
| `notify_user`, `my_notifications`, `mark_*_read` | `rpc/platform.ts` + `realtime.publishToUser` |
| `admin_*` (حساب‌ها، نقش‌ها، داشبورد، آمار) | `rpc/platform.ts` + محافظ آخرین Super Admin |
| `ai_acquire_slot`, `ai_report_result`, `ai_consume_user_quota`, `ai_get_secret` | `ai/service.ts` (Row Lock + Cooldown + Circuit Breaker) |
| `audit_row_change`, `write_audit` | `core/permissions.ts → writeAudit` (با Redact) |
| `normalize_phone_identity`, `guard_profile_identity` | `auth/service.ts → normalizePhone` + ستون‌های `*_normalized` |

---

## ۴. تفاوت‌های ساختاری آگاهانه

1. **ادغام `auth.users` + `profiles` → `users`**؛ فرانت‌اند همچنان `from("profiles")` می‌نویسد و لایه‌ی کلاینت آن را به `users` نگاشت می‌کند.
2. **`counselor_sessions.ends_at`** اضافه شد تا کنترل تداخل بدون Exclusion Constraint پستگرس و با ایندکس `(psychologist_user_id, status, scheduled_at, ends_at)` انجام شود.
3. **`ai_credentials.secret_ref`** حالا متن رمزنگاری‌شده‌ی `v1.iv.tag.ciphertext` است (نه ارجاع به Vault) و هرگز در پاسخ API برنمی‌گردد.
4. **`ai_user_quotas`** جایگزین سهمیه‌ی داخل RPC شد تا اتمیک و قابل گزارش باشد.
5. **`tests.package_manifest` / `package_data` و `test_versions.package_data`** برای بسته‌ی مستقل آزمون (TestPackage) اضافه شد؛ Runtime همان `public_test_version` را می‌خواند.
6. تاریخ‌ها همگی `datetime(3)` در **UTC** ذخیره و در API به ISO تبدیل می‌شوند؛ تبدیل منطقه زمانی فقط در لایه‌ی نمایش است.

---

## ۵. آنچه هنوز به تأیید/اطلاعات بیرونی نیاز دارد

| مورد | چرا انجام نشده | چه چیزی لازم است |
|---|---|---|
| انتقال داده‌های واقعی | طبق دستور، داده‌ی نمونه منتقل نشد | خروجی واقعی جداول در صورت نیاز |
| تست یکپارچه روی MySQL زنده | در محیط اجرا MySQL/Docker نصب نبود | اجرای `docker compose up -d` روی ماشین توسعه |
| تست مرورگری Realtime و آپلود | مرورگر/Playwright در محیط نبود | اجرای `tests/visual-shell.mjs` پس از بالا آمدن سرور |
| فعال‌سازی Google OAuth | کلید واقعی موجود نیست (طبق دستور) | `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` |
| کلیدهای Gemini/Groq | نباید در سورس باشند | ثبت از پنل «مدیریت هوش مصنوعی» |
| Migrationهای `supabase/proposed/*.sql` | خارج از مسیر اجرای جدید نگه داشته شدند | تصمیم مسئول فنی؛ معادلشان در Schema جدید لحاظ شده است |

پوشه‌ی `supabase/` **فقط سند تاریخی** است و در مسیر اجرای جدید هیچ نقشی ندارد.

---

## ۶. یافته‌های ممیزی فنی (دور دوم — پس از تلاش ناموفق راه‌اندازی اولیه)

ایرادهای زیر در ممیزی سرتاسری پیدا و **در سورس اصلاح** شدند؛ همه با اجرای واقعی روی MySQL 8.4.13 تأیید شده‌اند:

| # | ایراد | شدت | اصلاح |
|---|---|---|---|
| ۱ | `insert + returning` در لایه‌ی داده وقتی ردیف فاقد ستون lookup بود، **رکورد تصادفی** از جدول برمی‌گرداند (سؤال آزمون روی نسخه‌ی اشتباه ساخته می‌شد) | بحرانی | تولید UUID قطعی پیش از درج و بازخوانی بر اساس آن (`data/engine.ts`) |
| ۲ | کمبود ستون‌های پروفایل در Schema جدید (`last_name, city, bio, birth_date, gender, notification_prefs, privacy, onboarding_state`) → حذف بی‌صدای داده هنگام ذخیره پروفایل | بحرانی | افزودن ستون‌ها به `users` و بازتولید Migration |
| ۳ | نام Constraint بلندتر از ۶۴ کاراکتر (محدودیت MySQL) Migration را می‌شکست (`counselor_exercise_submissions_..._fk`) | بحرانی | کوتاه‌سازی قطعی نام‌ها در Migration Runner |
| ۴ | Migration پس از شکست نیمه‌کاره، با خطای «جدول موجود» غیرقابل ادامه بود | زیاد | Runner بازپرداز با ignore کدهای 1050/1061/1062/1022/1826/1823 + جدول `__ariasaze_migrations` |
| ۵ | Dedupe آپلود بدون فیلتر bucket: ردیف bucket دیگر (مثلاً avatars کاربر دیگر) مانع تشخیص تکرار می‌شد و به خطای Unique می‌رسید | زیاد | Dedupe بر اساس `(bucket, storage_path)` قطعی |
| ۶ | شکل پاسخ `login/verify` با انتظار AuthProvider قدیمی هم‌خوان نبود (نبود `user` در session، challenge تخت) — ورود عملاً کار نمی‌کرد | بحرانی | اصلاح پاسخ‌ها در `auth-gateway` و `lib/gateway.ts` |
| ۷ | درج یادداشت خصوصی مشاور و درخواست همکاری از مسیر data/query به‌دلیل ستون محافظت‌شده بدون ownerColumn شکست می‌خورد | زیاد | افزودن `ownerColumn` به سیاست‌ها + bypass مدیر/پشتیبان برای ستون‌های محافظت‌شده |
| ۸ | رویدادهای Realtime بدون `relationship_id/user_id` در payload → فیلترهای اشتراک کلاینت هرگز match نمی‌شدند | زیاد | Fan-out به اتاق شخصی طرفین + payload کامل در همه‌ی publishها |
| ۹ | اشتراک Realtime پیش از بارگذاری نشست، با `id=""` انجام می‌شد و دیگر اصلاح نمی‌شد | زیاد | await روی `fetchSession()` قبل از subscribe + اشتراک مجدد هنگام `SIGNED_IN` |
| ۱۰ | `functions.invoke("admin")` (دعوت مدیر، تغییر نقش، بررسی سرویس‌ها) بی‌پاسخ بود | زیاد | افزودن `POST /functions/admin` با نگاشت به RPCها + `secret_status`/`service_check` |
| ۱۱ | `select(..., { count: "exact", head: true })` برای صفحه‌بندی پشتیبانی نمی‌شد | متوسط | افزودن `withCount/head` به موتور داده |
| ۱۲ | Rate Limitهای ثابت (ثبت‌نام ۸/IP) توسعه و تست مکرر را قفل می‌کرد؛ مقادیر Production هم غیرقابل تنظیم بود | متوسط | `REGISTER_IP_LIMIT/LOGIN_IP_LIMIT/LOGIN_ID_LIMIT/OTP_*` از env (پیش‌فرض‌های امن حفظ شد) |
| ۱۳ | خطای `caching_sha2_password` MySQL 8.4 برای اتصال غیر TLS | متوسط | `allowPublicKeyRetrieval` + توصیه TLS در Production |
| ۱۴ | چرخش کلید AI پس از RateLimit گاهی کلید ناسالم را دوباره انتخاب می‌کرد | متوسط | بازنویسی حلقه‌ی `runOnPool` (یک دور کامل روی کلیدهای سالم) |
| ۱۵ | Path Traversal با مسیر خالی/`.` در `safePath` | متوسط | سخت‌گیری بیشتر + تست |
| ۱۶ | آپلود دستی ردیف `media` در `admin/upload.ts` پس از آپلود سروری → تلاش درج تکراری | کم | حذف (سرور خودش ثبت می‌کند) |
| ۱۷ | هشدار deprecation و نویزهای جزئی لاگ | کم | پاک‌سازی |

**نتیجه‌ی نهایی ممیزی:** ۸۲/۸۲ سناریوی زنده + ۲/۲ بلادرنگ + ۲۶۹ بررسی واحد، همگی روی MySQL 8.4.13 واقعی اجرا و پاس شدند.
