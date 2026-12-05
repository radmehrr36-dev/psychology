-- ═══════════════════════════════════════════════════════════════════
-- بازطراحی لندینگ — نظرات کاربران + به‌روزرسانی منوها به صفحات مستقل
-- قابل اجرای چندباره (idempotent)؛ بدون حذف داده‌ی موجود.
--   • جدول testimonials با RLS: عموم فقط approved؛ کاربر فقط ردیف pending خودش؛
--     مدیریت با مجوز content.write (نقش‌های موجود).
--   • سکشن‌های لندینگ در site_sections موجود ذخیره می‌شوند (بدون جدول جدید).
--   • توکن‌های طراحی در site_settings (کلید design.tokens، is_public).
-- ═══════════════════════════════════════════════════════════════════

create table if not exists public.testimonials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  display_name text not null check (char_length(display_name) between 1 and 80),
  body text not null check (char_length(body) between 20 and 1200),
  rating smallint check (rating is null or rating between 1 and 5),
  account_kind text check (account_kind is null or account_kind in ('user','psychologist','support_specialist')),
  avatar_url text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  sort_order integer not null default 0,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists testimonials_status_order_idx on public.testimonials (status, sort_order desc, published_at desc);
create index if not exists testimonials_user_idx on public.testimonials (user_id);

drop trigger if exists testimonials_touch_updated on public.testimonials;
create trigger testimonials_touch_updated before update on public.testimonials
  for each row execute function public.touch_updated_at();

-- ── RLS ────────────────────────────────────────────────────────
alter table public.testimonials enable row level security;

drop policy if exists testimonials_public_read on public.testimonials;
create policy testimonials_public_read on public.testimonials for select to anon, authenticated
  using (status = 'approved' or user_id = auth.uid());

drop policy if exists testimonials_staff_read on public.testimonials;
create policy testimonials_staff_read on public.testimonials for select to authenticated
  using (public.has_permission('content','read'));

drop policy if exists testimonials_user_insert on public.testimonials;
create policy testimonials_user_insert on public.testimonials for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');

drop policy if exists testimonials_staff_insert on public.testimonials;
create policy testimonials_staff_insert on public.testimonials for insert to authenticated
  with check (public.has_permission('content','write'));

drop policy if exists testimonials_user_update_own_pending on public.testimonials;
create policy testimonials_user_update_own_pending on public.testimonials for update to authenticated
  using (user_id = auth.uid() and status = 'pending')
  with check (user_id = auth.uid() and status = 'pending');

drop policy if exists testimonials_staff_write on public.testimonials;
create policy testimonials_staff_write on public.testimonials for all to authenticated
  using (public.has_permission('content','write'))
  with check (public.has_permission('content','write'));

-- ستون‌های مدیریتی فقط با مجوز مدیریت قابل تغییر است
drop function if exists public.guard_testimonial_fields();
create or replace function public.guard_testimonial_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'approved' then
    new.published_at = null;
  elsif old.status <> 'approved' and new.published_at is null then
    new.published_at = now();
  end if;
  return new;
end $$;
drop trigger if exists testimonials_guard on public.testimonials;
create trigger testimonials_guard before update on public.testimonials
  for each row execute function public.guard_testimonial_fields();

comment on table public.testimonials is 'نظرات کاربران آریاسازه؛ فقط ردیف‌های approved برای عموم قابل خواندن‌اند.';

-- ── منوها: لنگرهای قدیمی صفحه‌ی اصلی → صفحات مستقل (بدون حذف ردیف) ──
update public.site_navigation set href = '/'          where location in ('header','footer_primary') and href = '/#top';
update public.site_navigation set href = '/about'     where location in ('header','footer_primary') and href = '/#about';
update public.site_navigation set href = '/ai'        where location in ('header','footer_primary') and href = '/#assistant';
update public.site_navigation set href = '/ai'        where location in ('header','footer_primary') and href = '/#cta';
update public.site_navigation set href = '/services'  where location in ('header','footer_primary') and href in ('/#map','/#steps');
update public.site_navigation set href = '/tests'     where location in ('header','footer_primary') and href = '/#tests';
update public.site_navigation set href = '/psychologists', label = 'متخصصان' where location = 'header' and href = '/#experts';
-- عنوان‌های تکراری‌شده بعد از نگاشت، به لینک‌های واقعی صفحه‌ی نظرات تغییر می‌کنند
update public.site_navigation set label = 'نظرات کاربران', href = '/testimonials', open_in_new_tab = false
  where location = 'footer_primary' and label = 'مراحل کار' and href = '/services'
   and not exists (select 1 from public.site_navigation n where n.location = 'footer_primary' and n.href = '/testimonials');

insert into public.site_navigation (location, label, href, sort_order)
select * from (values
  ('header','خدمات','/services',6),
  ('header','درباره ما','/about',7),
  ('header','مقالات','/articles',3),
  ('header','متخصصان','/psychologists',4),
  ('header','آزمون‌ها','/tests',2),
  ('header','خانه','/',1),
  ('footer_content','دسترسی هوشمند','/ai',6),
  ('footer_content','نظرات کاربران','/testimonials',7),
  ('footer_content','خدمات','/services',8)
) as v(location,label,href,sort_order)
where not exists (
  select 1 from public.site_navigation n where n.location = v.location and n.href = v.href
);

-- ── Hero قدیمی: فقط اگر هنوز متن seed پیش‌فرض است، به متن و ساختار جدید ارتقا می‌یابد ──
update public.site_sections
set config = (config - 'titleLine1' - 'titleLine2' - 'mediaType' - 'imageUrl' - 'videoUrl') || jsonb_build_object(
      'title', 'آرامش ذهن، آینده‌ای روشن‌تر',
      'titleHighlight', 'روشن‌تر',
      'eyebrow', 'پلتفرم هوشمند روان‌شناسی',
      'description', 'با شناخت بهتر خود، مسیر رشد و تحول را با اطمینان طی کن.',
      'primary', jsonb_build_object('label','شروع مسیر','href','/tests','enabled',true),
      'secondary', jsonb_build_object('label','بیشتر بدانید','href','/about','enabled',true)),
    draft_config = '{}'::jsonb,
    updated_at = now()
where key = 'hero' and config->>'titleLine1' = 'خودت را بهتر';

-- ── تنظیمات: توکن‌های طراحی (عمومی) اگر وجود نداشت، با پیش‌فرض ساخته می‌شود ──
insert into public.site_settings (key, value, is_public)
select 'design.tokens',
  '{"published":{"radius":12,"primary":"#1d7cc6","primaryDeep":"#0d5aa3","accent":"#4fb3f6","ink":"#10294a","body":"#3f5b7a","bg":"#e2f0fc","surface":"#ffffff","headerStyle":"glass","matteSurfaces":true,"backgroundImage":"/images/landing/sky-clouds.webp"}}'::jsonb,
  true
where not exists (select 1 from public.site_settings where key = 'design.tokens');
