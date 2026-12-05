-- ============================================================
-- آریاسازه — تکمیل پلتفرم: پروفایل/رضایت، جلسات و نظرات، اعلان‌ها، مدیریت هوش مصنوعی و API
-- افزایشی، idempotent، بدون تخریب داده‌های موجود.
-- ============================================================
begin;

-- ── گسترش پروفایل کاربر (اطلاعات عمومی؛ جدا از داده‌های حساس روان‌شناختی) ──
alter table public.profiles add column if not exists date_of_birth date;
alter table public.profiles add column if not exists gender text;
alter table public.profiles add column if not exists city text;
alter table public.profiles add column if not exists bio text check (bio is null or char_length(bio) <= 1000);
alter table public.profiles add column if not exists privacy_settings jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists notification_settings jsonb not null default '{}'::jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_gender_check') then
    alter table public.profiles add constraint profiles_gender_check
      check (gender is null or gender in ('female','male','other','prefer_not_to_say'));
  end if;
end $$;

-- ── رضایت‌نامه‌ها و مجوزهای دسترسی کاربر ──
create table if not exists public.user_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  consent_type text not null check (char_length(consent_type) between 2 and 80),
  version text not null default '1',
  granted boolean not null default false,
  scope jsonb not null default '{}'::jsonb,
  granted_at timestamptz,
  revoked_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, consent_type)
);
create index if not exists user_consents_user_idx on public.user_consents (user_id, consent_type);
alter table public.user_consents enable row level security;

drop policy if exists user_consents_select_own on public.user_consents;
create policy user_consents_select_own on public.user_consents for select to authenticated
  using (auth.uid() = user_id or public.has_permission('users','read'));
drop policy if exists user_consents_insert_own on public.user_consents;
create policy user_consents_insert_own on public.user_consents for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists user_consents_update_own on public.user_consents;
create policy user_consents_update_own on public.user_consents for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── نظرات و امتیاز جلسات (فقط برای جلسه‌ی واقعی تکمیل‌شده) ──
create table if not exists public.session_reviews (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique,
  relationship_id uuid,
  psychologist_id uuid,
  client_user_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 2000),
  is_public boolean not null default true,
  status text not null default 'published' check (status in ('published','hidden','reported','pending')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists session_reviews_psych_idx on public.session_reviews (psychologist_id, created_at desc);
alter table public.session_reviews enable row level security;

-- ارجاع امن به counselor_sessions در صورت وجود
do $$ begin
  if to_regclass('public.counselor_sessions') is not null and not exists (
    select 1 from pg_constraint where conname = 'session_reviews_session_fk'
  ) then
    alter table public.session_reviews
      add constraint session_reviews_session_fk foreign key (session_id) references public.counselor_sessions(id) on delete cascade;
  end if;
  if to_regclass('public.psychologist_clients') is not null and not exists (
    select 1 from pg_constraint where conname = 'session_reviews_relationship_fk'
  ) then
    alter table public.session_reviews
      add constraint session_reviews_relationship_fk foreign key (relationship_id) references public.psychologist_clients(id) on delete set null;
  end if;
  if to_regclass('public.psychologists') is not null and not exists (
    select 1 from pg_constraint where conname = 'session_reviews_psych_fk'
  ) then
    alter table public.session_reviews
      add constraint session_reviews_psych_fk foreign key (psychologist_id) references public.psychologists(id) on delete set null;
  end if;
end $$;

drop policy if exists session_reviews_public_read on public.session_reviews;
create policy session_reviews_public_read on public.session_reviews for select to anon, authenticated
  using (is_public = true and status = 'published');
drop policy if exists session_reviews_owner_read on public.session_reviews;
create policy session_reviews_owner_read on public.session_reviews for select to authenticated
  using (client_user_id = auth.uid() or public.has_permission('psychologists','read') or public.has_permission('support','read'));
drop policy if exists session_reviews_owner_write on public.session_reviews;
create policy session_reviews_owner_write on public.session_reviews for insert to authenticated
  with check (client_user_id = auth.uid());
drop policy if exists session_reviews_owner_update on public.session_reviews;
create policy session_reviews_owner_update on public.session_reviews for update to authenticated
  using (client_user_id = auth.uid() or public.has_permission('support','write'))
  with check (client_user_id = auth.uid() or public.has_permission('support','write'));

-- ثبت نظر فقط برای جلسه‌ی تکمیل‌شده‌ی خودِ کاربر
create or replace function public.submit_session_review(p_session_id uuid, p_rating int, p_comment text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  s record;
  v_id uuid;
begin
  if v_uid is null then raise exception 'ورود لازم است' using errcode = '42501'; end if;
  if p_rating < 1 or p_rating > 5 then raise exception 'امتیاز نامعتبر است' using errcode = '22023'; end if;
  if to_regclass('public.counselor_sessions') is null then
    raise exception 'سیستم جلسات در دسترس نیست' using errcode = 'P0002';
  end if;
  select id, client_user_id, relationship_id, psychologist_id, status
    into s from public.counselor_sessions where id = p_session_id;
  if s.id is null then raise exception 'جلسه یافت نشد' using errcode = 'P0002'; end if;
  if s.client_user_id <> v_uid then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  if s.status <> 'completed' then raise exception 'ثبت نظر فقط پس از تکمیل جلسه ممکن است' using errcode = '22023'; end if;

  insert into public.session_reviews (session_id, relationship_id, psychologist_id, client_user_id, rating, comment)
  values (p_session_id, s.relationship_id, s.psychologist_id, v_uid, p_rating, nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_comment,'')), 2000), ''))
  on conflict (session_id) do update
    set rating = excluded.rating, comment = excluded.comment, updated_at = now(), status = 'published'
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_session_review(uuid,int,text) from public, anon;
grant execute on function public.submit_session_review(uuid,int,text) to authenticated;

-- ── اعلان‌های درون‌برنامه‌ای (Real-time friendly) ──
create table if not exists public.platform_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  type text not null check (char_length(type) between 2 and 80),
  title text not null check (char_length(title) between 1 and 180),
  body text check (body is null or char_length(body) <= 1000),
  data jsonb not null default '{}'::jsonb,
  target_url text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists platform_notifications_user_idx on public.platform_notifications (user_id, is_read, created_at desc);
alter table public.platform_notifications enable row level security;

drop policy if exists platform_notifications_owner on public.platform_notifications;
create policy platform_notifications_owner on public.platform_notifications for select to authenticated
  using (auth.uid() = user_id);
drop policy if exists platform_notifications_owner_update on public.platform_notifications;
create policy platform_notifications_owner_update on public.platform_notifications for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists platform_notifications_owner_delete on public.platform_notifications;
create policy platform_notifications_owner_delete on public.platform_notifications for delete to authenticated
  using (auth.uid() = user_id);

create or replace function public.create_platform_notification(
  p_user_id uuid, p_type text, p_title text, p_body text default null,
  p_data jsonb default '{}'::jsonb, p_target_url text default null, p_actor_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_user_id is null then raise exception 'گیرنده اعلان نامعتبر است'; end if;
  insert into public.platform_notifications (user_id, actor_id, type, title, body, data, target_url)
  values (
    p_user_id, coalesce(p_actor_id, auth.uid()), pg_catalog.left(coalesce(p_type,'event'),80),
    pg_catalog.left(coalesce(p_title,'رویداد جدید'),180),
    nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_body,'')),1000),''),
    coalesce(p_data,'{}'::jsonb), nullif(pg_catalog.left(coalesce(p_target_url,''),500),'')
  ) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.create_platform_notification(uuid,text,text,text,jsonb,text,uuid) from public, anon;
grant execute on function public.create_platform_notification(uuid,text,text,text,jsonb,text,uuid) to authenticated, service_role;

-- انتشار realtime برای اعلان‌ها و پیام‌های مشاوره در صورت وجود publication
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.platform_notifications; exception when duplicate_object then null; end;
    if to_regclass('public.counselor_messages') is not null then
      begin alter publication supabase_realtime add table public.counselor_messages; exception when duplicate_object then null; end;
    end if;
    if to_regclass('public.counselor_sessions') is not null then
      begin alter publication supabase_realtime add table public.counselor_sessions; exception when duplicate_object then null; end;
    end if;
  end if;
end $$;

-- ═══════════════ مدیریت هوش مصنوعی و API (پویا، چند Pool، چرخش اتمیک) ═══════════════

create table if not exists public.ai_credentials (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  provider text not null check (provider in ('google','groq','openai','anthropic','custom')),
  secret_name text check (secret_name is null or secret_name ~ '^[A-Z0-9_]{3,64}$'),
  is_active boolean not null default true,
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_use_cases (
  key text primary key,
  title text not null,
  kind text not null check (kind in ('assistant','interpretation','counseling')),
  is_enabled boolean not null default true,
  allow_fallback boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.ai_use_cases (key,title,kind,is_enabled,allow_fallback,config) values
  ('assistant_live','دستیار هوشمند اصلی (Gemini Live)','assistant',true,false,'{"exclusive_model":"gemini-live","text_always":true}'::jsonb),
  ('test_interpretation','تفسیر آزمون‌ها','interpretation',true,true,'{"models":["gemini-flash-lite","gpt-oss-120b","gpt-oss-20b"],"mode":"sequential"}'::jsonb),
  ('ai_counseling','مشاوره هوش مصنوعی','counseling',true,true,'{"models":["gemini-flash-lite","gpt-oss-120b","gpt-oss-20b"],"mode":"sequential"}'::jsonb)
on conflict (key) do nothing;

create table if not exists public.ai_pools (
  id uuid primary key default gen_random_uuid(),
  use_case_key text not null references public.ai_use_cases(key) on delete cascade,
  provider text not null,
  model text not null,
  title text not null,
  is_enabled boolean not null default true,
  cooldown_seconds integer not null default 43200 check (cooldown_seconds between 60 and 604800),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (use_case_key, provider, model)
);

create table if not exists public.ai_pool_members (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.ai_pools(id) on delete cascade,
  credential_id uuid not null references public.ai_credentials(id) on delete cascade,
  order_index integer not null default 0,
  is_enabled boolean not null default true,
  cooldown_until timestamptz,
  disabled_reason text,
  request_count bigint not null default 0,
  success_count bigint not null default 0,
  error_count bigint not null default 0,
  rate_limit_count bigint not null default 0,
  last_used_at timestamptz,
  last_error_at timestamptz,
  last_error text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (pool_id, credential_id)
);
create index if not exists ai_pool_members_pool_idx on public.ai_pool_members (pool_id, order_index, id);

create table if not exists public.ai_rotation_state (
  pool_id uuid primary key references public.ai_pools(id) on delete cascade,
  cursor_index bigint not null default -1,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_request_logs (
  id bigint generated always as identity primary key,
  use_case_key text references public.ai_use_cases(key) on delete set null,
  pool_id uuid references public.ai_pools(id) on delete set null,
  member_id uuid references public.ai_pool_members(id) on delete set null,
  credential_id uuid references public.ai_credentials(id) on delete set null,
  provider text,
  model text,
  status text not null check (status in ('queued','running','success','error','rate_limited','auth_error','cancelled','expired')),
  latency_ms integer,
  error_code text,
  error_message text,
  user_id uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ai_request_logs_pool_idx on public.ai_request_logs (pool_id, created_at desc);
create index if not exists ai_request_logs_use_case_idx on public.ai_request_logs (use_case_key, created_at desc);

create table if not exists public.ai_request_queue (
  id bigint generated always as identity primary key,
  use_case_key text not null references public.ai_use_cases(key) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','processing','done','failed','expired','cancelled')),
  attempts integer not null default 0,
  not_before timestamptz not null default now(),
  expires_at timestamptz,
  last_error text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_request_queue_status_idx on public.ai_request_queue (use_case_key, status, not_before, id);

create table if not exists public.ai_system_prompts (
  id uuid primary key default gen_random_uuid(),
  use_case_key text not null references public.ai_use_cases(key) on delete cascade,
  version integer not null default 1,
  title text,
  prompt text not null,
  is_active boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (use_case_key, version)
);

-- شمارنده‌های ساده روی درخواست‌ها/اعضا
create or replace function public.ai_log_result(
  p_member_id uuid, p_status text, p_latency_ms int default null,
  p_error_code text default null, p_error_message text default null,
  p_use_case text default null, p_pool_id uuid default null, p_credential_id uuid default null,
  p_provider text default null, p_model text default null, p_user_id uuid default null, p_metadata jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare v_cooldown int := 43200;
begin
  insert into public.ai_request_logs (use_case_key,pool_id,member_id,credential_id,provider,model,status,latency_ms,error_code,error_message,user_id,metadata)
  values (p_use_case,p_pool_id,p_member_id,p_credential_id,p_provider,p_model,coalesce(p_status,'error'),p_latency_ms,
          nullif(pg_catalog.left(coalesce(p_error_code,''),80),''),
          nullif(pg_catalog.left(coalesce(p_error_message,''),500),''),
          p_user_id, coalesce(p_metadata,'{}'::jsonb));

  if p_member_id is not null then
    if p_pool_id is not null then select cooldown_seconds into v_cooldown from public.ai_pools where id = p_pool_id; end if;
    update public.ai_pool_members
       set request_count = request_count + 1,
           success_count = success_count + case when p_status = 'success' then 1 else 0 end,
           error_count = error_count + case when p_status in ('error','auth_error') then 1 else 0 end,
           rate_limit_count = rate_limit_count + case when p_status = 'rate_limited' then 1 else 0 end,
           last_used_at = case when p_status = 'success' then now() else last_used_at end,
           last_error_at = case when p_status in ('error','rate_limited','auth_error') then now() else last_error_at end,
           last_error = case when p_status in ('error','rate_limited','auth_error') then nullif(pg_catalog.left(coalesce(p_error_message,p_error_code,''),300),'') else last_error end,
           cooldown_until = case when p_status = 'rate_limited' then now() + make_interval(secs => coalesce(v_cooldown,43200)) else cooldown_until end,
           is_enabled = case when p_status = 'auth_error' then false else is_enabled end,
           disabled_reason = case when p_status = 'auth_error' then coalesce(disabled_reason,'auth_error') else disabled_reason end,
           updated_at = now()
     where id = p_member_id;
  end if;
end $$;
revoke all on function public.ai_log_result(uuid,text,int,text,text,text,uuid,uuid,text,text,uuid,jsonb) from public, anon;
grant execute on function public.ai_log_result(uuid,text,int,text,text,text,uuid,uuid,text,text,uuid,jsonb) to service_role, authenticated;

-- انتخاب اتمیک عضو بعدی با Round-Robin (حتی پس از موفقیت؛ مستقل از نتیجه)
create or replace function public.ai_pick_next_member(p_pool_id uuid)
returns table (
  member_id uuid, credential_id uuid, secret_name text, provider text, model text,
  order_index int, cooldown_until timestamptz
) language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_cursor bigint;
  v_offset int;
  v_pool record;
begin
  select p.id, p.provider, p.model, p.is_enabled into v_pool from public.ai_pools p where p.id = p_pool_id for update;
  if v_pool.id is null or not v_pool.is_enabled then return; end if;

  insert into public.ai_rotation_state (pool_id, cursor_index) values (p_pool_id, -1)
  on conflict (pool_id) do nothing;

  select count(*) into v_count
  from public.ai_pool_members m
  where m.pool_id = p_pool_id and m.is_enabled = true
    and (m.cooldown_until is null or m.cooldown_until <= now());
  if coalesce(v_count,0) = 0 then return; end if;

  select cursor_index into v_cursor from public.ai_rotation_state where pool_id = p_pool_id for update;
  v_cursor := coalesce(v_cursor, -1) + 1;
  update public.ai_rotation_state set cursor_index = v_cursor, updated_at = now() where pool_id = p_pool_id;
  v_offset := (v_cursor % v_count)::int;

  return query
  with eligible as (
    select m.id, m.credential_id, m.order_index, m.cooldown_until,
           row_number() over (order by m.order_index asc, m.created_at asc, m.id asc) - 1 as rn
    from public.ai_pool_members m
    where m.pool_id = p_pool_id and m.is_enabled = true
      and (m.cooldown_until is null or m.cooldown_until <= now())
  )
  select e.id, e.credential_id, c.secret_name, v_pool.provider, v_pool.model, e.order_index, e.cooldown_until
  from eligible e
  join public.ai_credentials c on c.id = e.credential_id and c.is_active = true
  where e.rn = v_offset
  limit 1;
end $$;
revoke all on function public.ai_pick_next_member(uuid) from public, anon;
grant execute on function public.ai_pick_next_member(uuid) to service_role, authenticated;

-- RLS: داده‌های AI فقط برای مدیران مجاز و سرویس سمت سرور
alter table public.ai_credentials enable row level security;
alter table public.ai_use_cases enable row level security;
alter table public.ai_pools enable row level security;
alter table public.ai_pool_members enable row level security;
alter table public.ai_rotation_state enable row level security;
alter table public.ai_request_logs enable row level security;
alter table public.ai_request_queue enable row level security;
alter table public.ai_system_prompts enable row level security;

do $$ declare t text; begin
  foreach t in array array['ai_credentials','ai_use_cases','ai_pools','ai_pool_members','ai_rotation_state','ai_request_logs','ai_request_queue','ai_system_prompts'] loop
    execute format('drop policy if exists %I_admin_all on public.%I', t, t);
    execute format($p$create policy %I_admin_all on public.%I for all to authenticated
      using (public.has_permission('settings','api') or public.has_permission('settings','read'))
      with check (public.has_permission('settings','api'))$p$, t, t);
  end loop;
end $$;

-- به‌روزرسانی خودکار updated_at در صورت وجود تابع کمکی
do $$ begin
  if to_regprocedure('public.touch_updated_at()') is not null then
    if not exists (select 1 from pg_trigger where tgname='trg_ai_credentials_touch') then
      create trigger trg_ai_credentials_touch before update on public.ai_credentials for each row execute function public.touch_updated_at();
    end if;
    if not exists (select 1 from pg_trigger where tgname='trg_ai_pools_touch') then
      create trigger trg_ai_pools_touch before update on public.ai_pools for each row execute function public.touch_updated_at();
    end if;
    if not exists (select 1 from pg_trigger where tgname='trg_ai_pool_members_touch') then
      create trigger trg_ai_pool_members_touch before update on public.ai_pool_members for each row execute function public.touch_updated_at();
    end if;
    if not exists (select 1 from pg_trigger where tgname='trg_user_consents_touch') then
      create trigger trg_user_consents_touch before update on public.user_consents for each row execute function public.touch_updated_at();
    end if;
    if not exists (select 1 from pg_trigger where tgname='trg_session_reviews_touch') then
      create trigger trg_session_reviews_touch before update on public.session_reviews for each row execute function public.touch_updated_at();
    end if;
  end if;
end $$;

commit;
