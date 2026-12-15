# مرجع API آریاسازه — `/api/v1`

همه‌ی پاسخ‌ها JSON و به شکل `{ ok: true, ... }` یا `{ ok: false, error, message }` هستند.
احراز هویت با کوکی `aria_session` (HttpOnly) انجام می‌شود؛ برای درخواست‌های تغییردهنده، هدر `x-csrf-token` الزامی است.

## سلامت و نشست

| متد | مسیر | توضیح |
|---|---|---|
| GET | `/health` | وضعیت سرویس |
| GET | `/auth/session` | نشست + پروفایل + مجوزها + `googleEnabled` |
| GET | `/auth/session-status` | آیا حساب نیازمند تأیید است |
| POST | `/auth/register` | `{kind, fullName, email?, phone?, username?, password}` → چالش OTP |
| POST | `/auth/verify` | `{challenge, code, purpose}` → ایجاد حساب + نشست |
| POST | `/auth/resend` | `{challenge}` → ارسال مجدد کد |
| POST | `/auth/login` | `{identifier, password}` (ایمیل/موبایل/نام کاربری) |
| POST | `/auth/logout` | ابطال نشست |
| POST | `/auth/password/reset-request` | `{email}` |
| POST | `/auth/password/reset` | `{challenge, code, password}` |
| POST | `/auth/password/change` | `{password}` + ابطال سایر نشست‌ها |
| POST | `/auth/touch` | ثبت فعالیت روزانه |
| POST | `/auth/login-method` | تشخیص نوع شناسه |
| GET | `/auth/oauth/google/start` | `?mode=login\|link&next=/path` |
| GET | `/auth/oauth/google/callback` | اعتبارسنجی State و Code |
| POST | `/auth/oauth/google/link` | اتصال گوگل به حساب فعلی |

## داده (جایگزین PostgREST)

`POST /data/query`
```json
{
  "table": "tests",
  "op": "select",
  "columns": "id,slug,title_fa",
  "filters": [{ "col": "status", "op": "eq", "value": "published" }],
  "orExpr": "title_fa.ilike.%استرس%,short_description.ilike.%استرس%",
  "order": [{ "col": "sort_order", "ascending": true }],
  "limit": 8,
  "single": "maybe",
  "returning": true
}
```
- `op`: `select | insert | update | delete | upsert`
- عملگرها: `eq, neq, gt, gte, lt, lte, like, ilike, in, is, not, contains`
- **هر جدول سیاست صریح دارد**؛ نبود سیاست = ممنوع. شرط مالکیت/نقش همیشه به کوئری تزریق می‌شود.
- سقف `limit` = ۵۰۰ و سقف نوشتن دسته‌ای = ۲۰۰ ردیف.

`POST /data/batch` — تا ۸ کوئری مستقل در یک رفت‌وبرگشت.

## عملیات سرور (جایگزین RPC)

`POST /rpc/:name` با بدنه‌ی `{ "args": { ... } }`
`GET /rpc` — فهرست کامل عملیات ثبت‌شده.

گروه‌ها:
- **آزمون:** `start_test_attempt`, `save_test_answer`, `complete_test_attempt`, `abandon_test_attempt`, `public_test_version`, `approve_test_version`, `publish_test_version`, `admin_test_*`
- **بهبود:** `my_improvement_overview`, `my_path_recommendations`, `get_improvement_path_detail`, `start_improvement_plan`, `begin_plan_activity`, `complete_plan_activity`, `set_plan_status`, `generate_improvement_recommendations`
- **مشاور:** `pro_dashboard_overview`, `pro_list_clients`, `pro_invite_client`, `pro_respond_client_request`, `pro_set_relationship_status`, `pro_client_dossier`, `pro_client_test_overview`, `pro_assign_test`, `pro_client_progress_report`
- **مسیر مشاور:** `pro_save_counselor_path`, `pro_set_counselor_path_status`, `pro_save_path_step`, `pro_reorder_path_steps`, `pro_archive_or_delete_step`, `pro_save_path_exercise`, `pro_reorder_path_exercises`, `pro_archive_or_delete_exercise`, `pro_review_exercise_submission`, `pro_path_detail`, `pro_save_full_path_draft`
- **مراجع:** `client_care_overview`, `client_request_counselor`, `client_respond_invitation`, `client_update_consent`, `client_revoke_consent`, `client_counselor_path_detail`, `client_submit_exercise`
- **جلسات:** `pro_manage_availability`, `pro_list_sessions`, `pro_create_session`, `pro_update_session`, `pro_propose_alternative`, `pro_send_session_reminder`, `client_available_slots`, `client_request_session`, `client_cancel_session`, `client_respond_alternative`, `client_mark_reminder_read`, `rate_session`
- **پیام:** `send_counselor_message`, `send_counselor_attachment`, `mark_counselor_messages_read`
- **پشتیبانی:** `support_create_ticket`, `support_my_tickets`, `support_ticket_get`, `support_reply`, `support_user_reply`, `support_handoff`, `support_close_ticket`, `support_ai_status`
- **اعلان:** `my_notifications`, `my_unread_count`, `mark_notification_read`, `mark_all_notifications_read`
- **مدیریت:** `admin_search_accounts_hardening`, `admin_change_account_hardening`, `admin_set_account_status`, `admin_set_account_kind`, `admin_change_admin_role_hardening`, `admin_invite_admin`, `admin_accept_invite`, `admin_revoke_invite`, `admin_reset_user_password`, `admin_add_user_note`, `admin_active_users`, `admin_dashboard_overview`, `admin_growth_series`, `review_psychologist_application`
- **هوش مصنوعی:** `ai_admin_create_credential`, `ai_admin_rotate_credential_secret`, `ai_admin_set_credential_active`, `ai_admin_delete_credential`, `ai_admin_create_pool`, `ai_admin_attach_credential`, `ai_admin_save_prompt`, `ai_admin_usage`, `ai_admin_health`, `ai_admin_set_subsystem`
- **عمومی:** `touch_last_seen`, `has_permission`, `psychologist_public_rating`, `submit_testimonial`, `moderate_testimonial`, `save_site_setting`, `publish_site_section`

## ذخیره‌سازی

| متد | مسیر | توضیح |
|---|---|---|
| POST | `/storage/upload` | multipart: `bucket`, `path`, `file` — اعتبارسنجی MIME/حجم + Hash ضد تکرار |
| GET | `/storage/public/:bucket/*` | فقط `site-media` و `avatars` |
| GET | `/storage/private/:bucket/*` | با بررسی مالکیت/نقش |
| GET | `/storage/signed/:bucket/*` | لینک موقت HMAC‌دار |
| POST | `/storage/sign` | `{bucket, path, ttl}` |
| POST | `/storage/list` | `{bucket, prefix}` |
| DELETE | `/storage/:bucket/*` | مالک یا مدیر |

## هوش مصنوعی

`POST /functions/ai-gateway` با `action`:
`invoke` · `live_token` · `queue_result` · `queue_status` · `queue_retry` · `queue_expire` · `process_queue` · `test_credential`

`POST /functions/support-ai` — `{message, history?}`
`GET /functions/ai-gateway/health`

**نقش دستیار هرگز از بدنه‌ی درخواست پذیرفته نمی‌شود**؛ از جدول `users` و وضعیت تأیید روان‌شناس خوانده می‌شود و ابزارهای مجاز داخل توکن موقت Live قفل می‌شوند.

## بلادرنگ

`GET /ws` (ارتقا به WebSocket) — احراز هویت با کوکی یا `?ticket=`

پیام‌های کلاینت:
```json
{ "type": "subscribe", "kind": "counselor", "id": "<relationshipId>" }
{ "type": "unsubscribe", "kind": "support", "id": "<ticketId>" }
{ "type": "ping" }
```
پیام‌های سرور: `ready` · `subscribed` · `denied` · `event` · `pong`

هر درخواست عضویت **مستقلاً** بررسی می‌شود؛ تغییر نام اتاق دسترسی ایجاد نمی‌کند.
در قطع اتصال، کلاینت با Backoff نمایی تلاش مجدد و تا آن زمان Polling کنترل‌شده (۲۰ ثانیه) دارد.

## کدهای خطا

`bad_request(400)` · `unauthenticated(401)` · `forbidden(403)` · `not_found(404)` · `conflict(409)` · `duplicate(409)` · `payload_too_large(413)` · `validation(422)` · `rate_limited(429)` · `queued(202)` · `upstream_error(502)` · `unavailable(503)` · `internal_error(500)`

پیام‌ها فارسی و بدون افشای جزئیات داخلی، کلید یا محتوای خصوصی هستند.
