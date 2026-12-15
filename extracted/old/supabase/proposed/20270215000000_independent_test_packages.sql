-- ═══════════════════════════════════════════════════════════════════════════
-- ⚠️ MIGRATION پیشنهادی (اجرا نشده؛ فقط طرح آماده برای بررسی مدیر پروژه)
--    هدف: اتصال تدریجی آزمون‌ها به سرور بسته‌های مستقل خارجی (Test Packages)
--    بدون حذف جدول‌ها و داده‌های فعلی (tests, test_versions, test_results).
-- ═══════════════════════════════════════════════════════════════════════════
begin;

alter table public.tests
  add column if not exists package_url text check (package_url is null or package_url ~* '^(https://|/tests-packages/)'),
  add column if not exists package_version text,
  add column if not exists ready_interpretation_enabled boolean not null default true,
  add column if not exists ai_interpretation_enabled boolean not null default true;

comment on column public.tests.package_url is 'نشانی فایل manifest/package.json روی سرور مستقل خارجی (اختیاری؛ در نبود آن از test_versions استفاده می‌شود).';

-- ثبت نسخه‌ی بسته‌ی خارجی در نتیجه‌ی آزمون برای خوانایی همیشگی نتایج قدیمی
alter table public.test_results
  add column if not exists package_version text;

commit;

-- بازگشت (Rollback):
-- alter table public.test_results drop column if exists package_version;
-- alter table public.tests drop column if exists ai_interpretation_enabled, drop column if exists ready_interpretation_enabled, drop column if exists package_version, drop column if exists package_url;
