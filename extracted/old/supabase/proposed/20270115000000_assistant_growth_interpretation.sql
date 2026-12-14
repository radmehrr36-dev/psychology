-- ═══════════════════════════════════════════════════════════════════════════
-- ⚠️ MIGRATION پیشنهادی — اجرا نشده است و عمداً بیرون از supabase/migrations قرار دارد
--    تا با «supabase db push» به‌طور ناخواسته اعمال نشود.
--    پیش از اجرا: با ساختار واقعی دیتابیس تطبیق دهید (نام‌ها تکراری نباشند) و در محیط آزمایشی امتحان کنید.
--
-- چرا لازم است (نیاز واقعی کد فرانت‌اند):
--   ۱) assistant_conversations / assistant_messages
--        تاریخچه‌ی دائمی مکالمات دستیار سراسری + تفسیر و گفت‌وگوی وابسته به نتیجه‌ی آزمون
--        (kind = 'test_result' و context_id = شناسه‌ی attempt). تا وقتی این جدول‌ها نباشند،
--        مکالمه فقط در حافظه‌ی همان نشست می‌ماند (src/assistant/store.ts حالت memory).
--   ۲) user_ai_paths
--        مسیرهای شخصی کاربر (پیشنهاد AI + ویرایش و تأیید خود کاربر). جدول‌های فعلی
--        user_improvement_plans / user_plan_* به مسیرهای استاندارد منتشرشده (path_id) وابسته‌اند و
--        counselor_paths متعلق به مشاور است؛ هیچ‌کدام برای مسیر شخصیِ ویرایش‌پذیر کاربر مناسب نیست.
--   ۳) tests.ai_guidance
--        دستورالعمل تفسیری اختصاصی هر آزمون (چه می‌سنجد، چه نمی‌سنجد، ادعاهای غیرمجاز، تمرین‌های مجاز،
--        معیار ارجاع). بدون این ستون، تفسیر AI فقط از مشخصات و بازه‌های استاندارد همان آزمون استفاده می‌کند.
--
-- این فایل هیچ جدول، Bucket، Policy یا داده‌ی موجودی را حذف یا تغییر نمی‌دهد (فقط افزودنی).
-- ═══════════════════════════════════════════════════════════════════════════
begin;

-- ───────────────── ۱) مکالمات دستیار و گفت‌وگوی نتیجه‌ی آزمون ─────────────────
create table if not exists public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'assistant' check (kind in ('assistant', 'test_result')),
  -- برای kind = 'test_result': شناسه‌ی نوبت آزمون (test_attempts.id / test_results.attempt_id)
  context_id uuid,
  title text not null default 'گفت‌وگوی جدید' check (char_length(title) between 1 and 160),
  -- برای test_result: { interpretation, raw, include_others, generated_at, test_id }
  payload jsonb not null default '{}'::jsonb,
  archived_at timestamptz,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assistant_conversations_context_chk check ((kind = 'test_result') = (context_id is not null))
);
create index if not exists assistant_conversations_user_idx
  on public.assistant_conversations (user_id, kind, last_message_at desc) where archived_at is null;
-- هر نتیجه‌ی آزمون فقط یک گفت‌وگوی تفسیر برای هر کاربر
create unique index if not exists assistant_conversations_result_uidx
  on public.assistant_conversations (user_id, context_id) where kind = 'test_result';

create table if not exists public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  body text not null default '' check (char_length(body) <= 20000),
  -- { card?, confirm? } — کارت نتایج ابزارها و وضعیت تأیید عملیات حساس
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists assistant_messages_conv_idx on public.assistant_messages (conversation_id, created_at);

alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;

-- فقط مالک؛ مدیران و متخصصان به مکالمات خصوصی کاربر دسترسی ندارند
drop policy if exists assistant_conversations_owner on public.assistant_conversations;
create policy assistant_conversations_owner on public.assistant_conversations
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists assistant_messages_owner on public.assistant_messages;
create policy assistant_messages_owner on public.assistant_messages
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.assistant_conversations c where c.id = conversation_id and c.user_id = auth.uid())
  );

revoke all on public.assistant_conversations, public.assistant_messages from anon;
grant select, insert, update, delete on public.assistant_conversations, public.assistant_messages to authenticated;

-- به‌روزرسانی زمان آخرین پیام (security invoker؛ RLS همان مالک اعمال می‌شود)
create or replace function public.assistant_touch_conversation()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.assistant_conversations
     set last_message_at = new.created_at, updated_at = now()
   where id = new.conversation_id;
  return new;
end $$;
drop trigger if exists trg_assistant_message_touch on public.assistant_messages;
create trigger trg_assistant_message_touch after insert on public.assistant_messages
  for each row execute function public.assistant_touch_conversation();

-- (اختیاری — سخت‌گیری بیشتر) اطمینان از این‌که context_id واقعاً نوبت آزمون خود کاربر است.
-- نام ستون مالک در test_attempts را با ساختار واقعی تطبیق دهید و سپس از حالت توضیح خارج کنید:
-- alter policy assistant_conversations_owner on public.assistant_conversations
--   with check (
--     user_id = auth.uid()
--     and (kind <> 'test_result' or exists (select 1 from public.test_attempts a where a.id = context_id and a.user_id = auth.uid()))
--   );

-- ───────────────── ۲) مسیرهای شخصی کاربر (AI + تأیید کاربر) ─────────────────
create table if not exists public.user_ai_paths (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  goal text check (goal is null or char_length(goal) <= 600),
  reason text check (reason is null or char_length(reason) <= 1000),
  -- draft = نسخه‌ی پیشنهادی (فعال نیست) · approved = تأییدشده توسط خود کاربر · archived = بایگانی
  status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  minutes_per_day integer check (minutes_per_day is null or minutes_per_day between 1 and 120),
  -- زمان بازبینی / ارزیابی مجدد
  review_at date,
  -- [{ id, title, goal, duration_days, status, exercises: [{ id, title, instructions, minutes, frequency, done_count, last_done_at }] }]
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  -- پاسخ‌های کاربر در گفت‌وگوی طراحی مسیر
  interview jsonb not null default '{}'::jsonb,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists user_ai_paths_user_idx on public.user_ai_paths (user_id, status, updated_at desc);

alter table public.user_ai_paths enable row level security;
drop policy if exists user_ai_paths_owner on public.user_ai_paths;
create policy user_ai_paths_owner on public.user_ai_paths
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
revoke all on public.user_ai_paths from anon;
grant select, insert, update, delete on public.user_ai_paths to authenticated;

-- اگر تابع عمومی touch_updated_at در پروژه موجود است (در migration اولیه تعریف شده):
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'touch_updated_at') then
    drop trigger if exists trg_user_ai_paths_updated on public.user_ai_paths;
    create trigger trg_user_ai_paths_updated before update on public.user_ai_paths
      for each row execute function public.touch_updated_at();
    drop trigger if exists trg_assistant_conversations_updated on public.assistant_conversations;
    create trigger trg_assistant_conversations_updated before update on public.assistant_conversations
      for each row execute function public.touch_updated_at();
  end if;
end $$;

-- یادداشت: اگر می‌خواهید مشاورِ دارای رضایت «manage_paths» مسیر شخصی مراجع را «فقط ببیند»،
-- یک policy جداگانه‌ی select بر پایه‌ی counselor_has_scope اضافه کنید. در این پیشنهاد عمداً نیامده است.

-- ───────────────── ۳) دستورالعمل تفسیری اختصاصی هر آزمون ─────────────────
alter table public.tests add column if not exists ai_guidance jsonb;
comment on column public.tests.ai_guidance is
  'چارچوب تفسیر AI همین آزمون: { "measures": text, "not_measures": text, "scoring_notes": text, "forbidden_claims": [text], "allowed_exercises": [text], "referral_criteria": text }';
do $$ begin
  alter table public.tests add constraint tests_ai_guidance_object_chk check (ai_guidance is null or jsonb_typeof(ai_guidance) = 'object');
exception when duplicate_object then null; end $$;

commit;

-- ───────────────── بازگشت (Rollback) ─────────────────
-- begin;
--   drop table if exists public.assistant_messages;
--   drop table if exists public.assistant_conversations;
--   drop function if exists public.assistant_touch_conversation();
--   drop table if exists public.user_ai_paths;
--   alter table public.tests drop constraint if exists tests_ai_guidance_object_chk;
--   alter table public.tests drop column if exists ai_guidance;
-- commit;
