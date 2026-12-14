-- ═══════════════════════════════════════════════════════════════════════════
-- ⚠️ MIGRATION پیشنهادی — اجرا نشده است و عمداً بیرون از supabase/migrations قرار دارد
--    تا با «supabase db push» به‌طور ناخواسته اعمال نشود.
--    پیش از اجرا: با ساختار واقعی دیتابیس تطبیق دهید و در محیط آزمایشی امتحان کنید.
--
-- این فایل چه چیزی اضافه می‌کند (فقط افزودنی؛ هیچ جدول/ستون/داده‌ای حذف یا تغییر نمی‌کند):
--   ۱) profiles.locale — زبان انتخابی کاربر (fa/en/ar)؛ فرانت‌اند اگر ستون نباشد از localStorage استفاده می‌کند.
--   ۲) profiles.onboarding_state — وضعیت آموزش تعاملی (تکمیل/رد/مرحله‌ی آخر)؛ فرانت‌اند fallback محلی دارد.
--   ۳) content_requests — پیشنهادهای محتوای کاربران (ثبت از دستیار) + RLS کامل.
--   ۴) account_login_methods — اتصال امن روش دوم ورود (ایمیل/موبایل) به همان حساب + RPCهای درخواستی.
--      توجه: ارسال واقعی کد تأیید به تماس جدید باید توسط Edge Function (با سرویس پیامک/ایمیل) انجام شود؛
--      این migration فقط ساختار ذخیره‌سازی، یک‌بارمصرف‌بودن کد (HMAC)، انقضا، محدودیت تلاش و RLS را فراهم می‌کند.
-- ═══════════════════════════════════════════════════════════════════════════
begin;

-- ───────────────── ۱) زبان رابط کاربری ─────────────────
alter table public.profiles add column if not exists locale text not null default 'fa'
  check (locale in ('fa', 'en', 'ar'));

-- ───────────────── ۲) وضعیت آموزش تعاملی ─────────────────
-- { "completed": bool, "skipped": bool, "last_step": int, "updated_at": timestamptz }
alter table public.profiles add column if not exists onboarding_state jsonb not null default '{}'::jsonb;

-- ───────────────── ۳) پیشنهادهای محتوا ─────────────────
create table if not exists public.content_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  kind text not null check (kind in ('test', 'book', 'article', 'magazine')),
  note text check (note is null or char_length(note) <= 1000),
  source_query text check (source_query is null or char_length(source_query) <= 200),
  status text not null default 'new' check (status in ('new', 'reviewing', 'accepted', 'rejected')),
  admin_note text check (admin_note is null or char_length(admin_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_requests_status_idx on public.content_requests (status, created_at desc);
create index if not exists content_requests_user_idx on public.content_requests (user_id, created_at desc);

alter table public.content_requests enable row level security;

-- کاربر: ثبت پیشنهاد برای خودش + مشاهده‌ی پیشنهادهای خودش
drop policy if exists content_requests_insert_own on public.content_requests;
create policy content_requests_insert_own on public.content_requests
  for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists content_requests_select_own on public.content_requests;
create policy content_requests_select_own on public.content_requests
  for select to authenticated
  using (user_id = auth.uid());

-- مدیران محتوا: مشاهده و مدیریت همه (با همان تابع has_permission موجود پروژه)
drop policy if exists content_requests_admin_read on public.content_requests;
create policy content_requests_admin_read on public.content_requests
  for select to authenticated
  using (public.has_permission('content', 'read'));
drop policy if exists content_requests_admin_write on public.content_requests;
create policy content_requests_admin_write on public.content_requests
  for update to authenticated
  using (public.has_permission('content', 'write'))
  with check (public.has_permission('content', 'write'));

revoke all on public.content_requests from anon;
grant select, insert on public.content_requests to authenticated;

-- ───────────────── ۴) اتصال روش دوم ورود ─────────────────
create table if not exists public.account_login_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('email', 'phone')),
  -- مقدار نرمالیزه‌شده (ایمیل با حروف کوچک / موبایل 09xxxxxxxxx)
  value text not null check (char_length(value) between 5 and 254),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  -- ایمیل/شماره‌ی تأییدشده در هیچ دو حسابی تکرار نمی‌شود
  constraint account_login_methods_unique_verified unique nulls not distinct (kind, value, verified_at)
);
-- توجه: یکتایی واقعی «مقدار تأییدشده» با ایندکس جزئی زیر تضمین می‌شود (دو رکورد تأییدشده‌ی یکسان ممکن نیست)
create unique index if not exists account_login_methods_verified_uidx
  on public.account_login_methods (kind, value) where verified_at is not null;
create index if not exists account_login_methods_user_idx on public.account_login_methods (user_id);

alter table public.account_login_methods enable row level security;

-- کاربر فقط روش‌های خودش را می‌بیند؛ درج/تأیید فقط از طریق RPCهای امنیتی (service_role) انجام می‌شود
drop policy if exists account_login_methods_select_own on public.account_login_methods;
create policy account_login_methods_select_own on public.account_login_methods
  for select to authenticated
  using (user_id = auth.uid());
revoke all on public.account_login_methods from anon, authenticated;
grant select on public.account_login_methods to authenticated;

-- درخواست اتصال: ساخت رکورد تأییدنشده + صدور کد یک‌بارمصرف (HMAC) — فرانت‌اند این RPC را صدا می‌زند
create table if not exists public.login_method_otps (
  id uuid primary key default gen_random_uuid(),
  method_id uuid not null references public.account_login_methods(id) on delete cascade,
  code_hash text not null,
  attempts smallint not null default 0,
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.login_method_otps enable row level security;
revoke all on public.login_method_otps from anon, authenticated;

create or replace function public.request_login_method(p_kind text, p_value text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_value text;
  v_method uuid;
  v_code text;
begin
  if auth.uid() is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  if p_kind not in ('email', 'phone') then raise exception 'invalid kind'; end if;
  v_value := lower(trim(coalesce(p_value, '')));
  if p_kind = 'phone' then
    v_value := regexp_replace(v_value, '[\s\-()]', '', 'g');
    if v_value ~ '^(\+98|0098|98)' then v_value := '0' || regexp_replace(v_value, '^(\+98|0098|98)', '');
    elsif v_value ~ '^9\d{9}$' then v_value := '0' || v_value; end if;
    if v_value !~ '^09\d{9}$' then raise exception 'invalid phone'; end if;
  else
    if v_value !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email'; end if;
  end if;
  -- تکراری در حساب دیگر (تأییدشده یا در حال بررسیِ حساب دیگر) پذیرفته نیست
  if exists (select 1 from public.account_login_methods m where m.kind = p_kind and m.value = v_value and m.user_id <> auth.uid()) then
    raise exception 'این اطلاعات در حساب دیگری ثبت شده است.' using errcode = '23505';
  end if;
  -- رکورد تأییدنشده‌ی خود کاربر (یا ساخت جدید)
  insert into public.account_login_methods (user_id, kind, value)
  values (auth.uid(), p_kind, v_value)
  on conflict do nothing
  returning id into v_method;
  if v_method is null then
    select id into v_method from public.account_login_methods
     where user_id = auth.uid() and kind = p_kind and value = v_value and verified_at is null
     order by created_at desc limit 1;
  end if;
  if v_method is null then raise exception 'invalid state'; end if;
  -- محدودیت نرخ: حداکثر ۵ کد فعال در ساعت برای هر روش
  if (select count(*) from public.login_method_otps o where o.method_id = v_method and o.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'تعداد تلاش‌ها زیاد است. کمی بعد دوباره امتحان کنید.' using errcode = 'P0001';
  end if;
  v_code := lpad(floor(random() * 1000000)::int::text, 6, '0');
  insert into public.login_method_otps (method_id, code_hash, expires_at)
  values (v_method, encode(digest(v_method::text || ':' || v_code || ':' || coalesce(current_setting('app.otp_pepper', true), 'aria-pepper'), 'sha256'), 'hex'), now() + interval '10 minutes');
  -- نکته: ارسال واقعی کد (پیامک/ایمیل) بر عهده‌ی Edge Function است؛ این تابع فقط شناسه را برمی‌گرداند
  return jsonb_build_object('ok', true, 'method_id', v_method);
end $$;
revoke all on function public.request_login_method(text, text) from public;
grant execute on function public.request_login_method(text, text) to authenticated;

-- تأیید کد و فعال‌سازی روش دوم (همان حساب، همان شناسه؛ روش قبلی دست‌نخورده می‌ماند)
create or replace function public.confirm_login_method(p_method_id uuid, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_otp public.login_method_otps%rowtype;
  v_hash text;
begin
  if auth.uid() is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  select m.* into v_otp from public.login_method_otps m
    join public.account_login_methods lm on lm.id = m.method_id
   where m.method_id = p_method_id and lm.user_id = auth.uid()
     and m.consumed_at is null and m.expires_at > now()
   order by m.created_at desc limit 1;
  if v_otp.id is null then raise exception 'کد واردشده نادرست یا منقضی شده است.'; end if;
  if v_otp.attempts >= 5 then raise exception 'تعداد تلاش‌ها زیاد است. کد جدید بگیرید.'; end if;
  v_hash := encode(digest(p_method_id::text || ':' || trim(p_code) || ':' || coalesce(current_setting('app.otp_pepper', true), 'aria-pepper'), 'sha256'), 'hex');
  if v_hash is distinct from v_otp.code_hash then
    update public.login_method_otps set attempts = attempts + 1 where id = v_otp.id;
    raise exception 'کد واردشده نادرست یا منقضی شده است.';
  end if;
  update public.login_method_otps set consumed_at = now() where id = v_otp.id;
  update public.account_login_methods set verified_at = now() where id = p_method_id;
  -- همگام‌سازی ستون‌های نمایشی profiles (فقط نمایش؛ منطق ورود با همین جدول کنترل می‌شود)
  update public.profiles p set
    phone = case when lm.kind = 'phone' then lm.value else p.phone end,
    phone_verified_at = case when lm.kind = 'phone' then now() else p.phone_verified_at end
    from public.account_login_methods lm where lm.id = p_method_id and p.id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.confirm_login_method(uuid, text) from public;
grant execute on function public.confirm_login_method(uuid, text) to authenticated;

-- حذف روش دوم: فقط اگر دست‌کم یک روش تأییدشده‌ی دیگر باقی بماند
create or replace function public.remove_login_method(p_method_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_left int;
begin
  if auth.uid() is null then raise exception 'unauthenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.account_login_methods where id = p_method_id and user_id = auth.uid()) then
    raise exception 'یافت نشد.';
  end if;
  select count(*) into v_left from public.account_login_methods
   where user_id = auth.uid() and id <> p_method_id and verified_at is not null;
  -- ایمیل اصلی حساب (auth.users) همیشه به‌عنوان روش پشتیبان محسوب می‌شود
  if v_left < 1 then
    if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then
      raise exception 'حذف ممکن نیست؛ دست‌کم یک روش ورود معتبر باید باقی بماند.';
    end if;
  end if;
  delete from public.account_login_methods where id = p_method_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.remove_login_method(uuid) from public;
grant execute on function public.remove_login_method(uuid) to authenticated;

commit;

-- ───────────────── بازگشت (Rollback) ─────────────────
-- begin;
--   drop function if exists public.remove_login_method(uuid);
--   drop function if exists public.confirm_login_method(uuid, text);
--   drop function if exists public.request_login_method(text, text);
--   drop table if exists public.login_method_otps;
--   drop table if exists public.account_login_methods;
--   drop table if exists public.content_requests;
--   alter table public.profiles drop column if exists onboarding_state;
--   alter table public.profiles drop column if exists locale;
-- commit;
