# پوشه‌ی تاریخی (خارج از مسیر اجرا)

این پوشه **فقط مستند تاریخی** پروژه پیش از مهاجرت است و در اجرای جدید هیچ نقشی ندارد:

- هیچ کد فرانت‌اند یا بک‌اندی این فایل‌ها را نمی‌خواند.
- `supabase db push` و `supabase functions deploy` دیگر بخشی از فرایند استقرار نیستند.
- پکیج `@supabase/supabase-js` از Dependencies حذف شده است.

Schema، منطق و RLS این فایل‌ها **مبنای طراحی** بک‌اند جدید بوده‌اند:
- ساختار جدید: `server/src/db/schema/*` و `server/drizzle/0000_init.sql`
- منطق منتقل‌شده: `server/src/modules/rpc/*`
- جایگزین RLS: `server/src/modules/data/policies.ts`
- فهرست تطبیق کامل: `docs/MIGRATION.md`

`tests/psychologist-practice.mjs` همچنان این Migrationها را روی PGlite اجرا می‌کند تا **منطق مرجع** به‌عنوان رگرسیون تاریخی نگه داشته شود؛ این تست به هیچ سرویس بیرونی وصل نمی‌شود.
