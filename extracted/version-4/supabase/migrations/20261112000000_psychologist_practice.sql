-- ============================================================
-- آریاسازه — توسعه‌ی پنل تخصصی روان‌شناس، مدیریت مراجعان و مسیرهای اختصاصی بهبود
--
-- اصول معماری:
--  • افزایشی و سازگار با migrationهای قبلی (idempotent؛ بدون بازنویسی جداول/احراز هویت موجود)
--  • ایزولاسیون کامل بین مشاوران و بین مراجعان با RLS و RPCهای SECURITY DEFINER
--  • حفظ سوابق تاریخی پس از قطع ارتباط یا لغو رضایت (بدون حذف مخرب)
--  • تفکیک کامل یادداشت‌های خصوصی مشاور از داده‌های قابل‌مشاهده‌ی مراجع
--  • آماده‌سازی ساختار برای مراکز مشاوره‌ی چندمشاوره و دستیار هوش مصنوعی با تأیید انسانی
--
-- وابستگی‌ها: 20260101000000_init.sql، 20260105000000_accounts_navigation_test_flow.sql،
--           20261109000000_auth_otp_support_ai.sql، 20261111000000_improvement_paths.sql
-- ============================================================
begin;

-- ═══════════════ ۱) زیرساخت آماده‌ی مراکز مشاوره (آینده) ═══════════════
create table if not exists public.counseling_centers (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,80}$'),
  name text not null check (char_length(name) between 2 and 160),
  description text,
  settings jsonb not null default '{}'::jsonb,
  is_active boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.center_memberships (
  id uuid primary key default gen_random_uuid(),
  center_id uuid not null references public.counseling_centers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  staff_role text not null check (staff_role in ('owner','manager','coordinator','psychologist','staff')),
  permissions jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (center_id, user_id)
);

create table if not exists public.center_services (
  id uuid primary key default gen_random_uuid(),
  center_id uuid references public.counseling_centers(id) on delete cascade,
  psychologist_id uuid references public.psychologists(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  service_type text not null default 'individual' check (service_type in ('individual','package','assessment')),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 10 and 240),
  price_irr bigint check (price_irr is null or price_irr >= 0),
  is_active boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ═══════════════ ۲) تکمیل پروفایل حرفه‌ای مشاور ═══════════════
alter table public.psychologists
  add column if not exists specialties text[] not null default '{}',
  add column if not exists approaches text[] not null default '{}',
  add column if not exists years_experience integer check (years_experience is null or years_experience between 0 and 70),
  add column if not exists education text,
  add column if not exists license_number text,
  add column if not exists languages text[] not null default array['فارسی']::text[],
  add column if not exists city text,
  add column if not exists consultation_modes text[] not null default '{}',
  add column if not exists accepting_clients boolean not null default false,
  add column if not exists center_id uuid references public.counseling_centers(id) on delete set null;

create or replace function public.guard_psychologist_self_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or old.user_id is distinct from auth.uid() then return new; end if;
  if public.has_permission('psychologists','write') then return new; end if;
  if new.verification_status is distinct from old.verification_status
     or new.is_active is distinct from old.is_active
     or new.user_id is distinct from old.user_id
     or new.credentials_summary is distinct from old.credentials_summary
     or new.center_id is distinct from old.center_id then
    raise exception 'وضعیت تأیید، مدارک تأییدشده و نمایش عمومی فقط توسط مدیر تغییر می‌کند' using errcode = '42501';
  end if;
  if old.verification_status = 'verified' and new.license_number is distinct from old.license_number then
    raise exception 'تغییر شماره‌ی پروانه‌ی تأییدشده نیازمند بررسی مجدد مدیریت است' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.review_psychologist_application(p_application_id uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.psychologist_applications; v_pid uuid;
begin
  if not public.has_permission('psychologists','write') then
    raise exception 'دسترسی لازم وجود ندارد' using errcode = '42501';
  end if;
  if p_decision not in ('verified','rejected') then raise exception 'تصمیم نامعتبر است'; end if;
  select * into a from public.psychologist_applications where id = p_application_id for update;
  if a is null then raise exception 'درخواست یافت نشد'; end if;

  update public.psychologist_applications
     set status = p_decision::public.verification_status, review_note = left(p_note, 1000),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_application_id;

  if p_decision = 'verified' then
    select id into v_pid from public.psychologists where user_id = a.user_id;
    if v_pid is null then
      insert into public.psychologists (
        display_name, title, bio, credentials_summary, verification_status, is_active, user_id, created_by,
        specialties, years_experience, education, license_number
      )
      values (
        a.full_name, a.title, a.bio, nullif(concat_ws(' · ', a.degree, nullif(a.license_number,'')), ''),
        'verified', false, a.user_id, auth.uid(),
        coalesce(a.specialties, '{}'), a.years_experience, a.degree, a.license_number
      )
      returning id into v_pid;
    else
      update public.psychologists
         set verification_status = 'verified',
             specialties = case when coalesce(array_length(specialties, 1), 0) = 0 then coalesce(a.specialties, '{}') else specialties end,
             years_experience = coalesce(years_experience, a.years_experience),
             education = coalesce(education, a.degree),
             license_number = coalesce(license_number, a.license_number)
       where id = v_pid;
    end if;
    update public.profiles set account_kind = 'psychologist' where id = a.user_id;
  end if;

  perform public.write_audit(case when p_decision = 'verified' then 'approve' else 'reject' end,
    'psychologist_applications', p_application_id::text, 'success', jsonb_build_object('has_note', p_note is not null));
end $$;

-- ═══════════════ ۳) توابع کمکی هویت و مجوز مشاور و مراجع ═══════════════
create or replace function public.pro_account_ok()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v boolean;
begin
  if auth.uid() is null then return false; end if;
  if pg_catalog.to_regprocedure('public.account_usable_hardening()') is not null then
    execute 'select public.account_usable_hardening()' into v;
    return coalesce(v, false);
  end if;
  return exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active');
end $$;

create or replace function public.is_verified_psychologist()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.pro_account_ok()
    and exists (
      select 1 from public.profiles pr
      join public.psychologists py on py.user_id = pr.id
      where pr.id = auth.uid()
        and pr.account_kind = 'psychologist'
        and pr.role is null
        and py.verification_status = 'verified'
    );
$$;

create or replace function public.current_psychologist_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select py.id
  from public.profiles pr
  join public.psychologists py on py.user_id = pr.id
  where pr.id = auth.uid()
    and pr.account_kind = 'psychologist'
    and pr.role is null
    and py.verification_status = 'verified'
    and public.pro_account_ok()
  limit 1;
$$;

create or replace function public.is_active_client_user()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.pro_account_ok()
    and exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid()
        and pr.account_kind = 'user'
        and pr.role is null
    );
$$;

-- ═══════════════ ۴) ارتباط مراجع-مشاور، رضایت‌نامه و لاگ دسترسی ═══════════════
create table if not exists public.psychologist_clients (
  id uuid primary key default gen_random_uuid(),
  psychologist_id uuid not null references public.psychologists(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete restrict,
  client_user_id uuid references auth.users(id) on delete restrict,
  center_id uuid references public.counseling_centers(id) on delete set null,
  assigned_by uuid references auth.users(id) on delete set null,
  display_label text not null check (char_length(display_label) between 1 and 120),
  invite_identifier text,
  invite_code text unique,
  invite_message text check (invite_message is null or char_length(invite_message) <= 1000),
  initiated_by text not null default 'psychologist' check (initiated_by in ('psychologist','client','center')),
  status text not null default 'invited'
    check (status in ('invited','requested_by_client','active','archived','disconnected','revoked','declined')),
  requested_scopes jsonb not null default '{"view_profile":true,"view_tests":true,"assign_tests":true,"manage_paths":true,"messaging":true,"sessions":true,"ai_summary":false}'::jsonb,
  tags text[] not null default '{}',
  connected_at timestamptz,
  archived_at timestamptz,
  disconnected_at timestamptz,
  disconnected_by uuid references auth.users(id) on delete set null,
  disconnect_reason text check (disconnect_reason is null or char_length(disconnect_reason) <= 600),
  last_interaction_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists psychologist_clients_pair_idx
  on public.psychologist_clients (psychologist_user_id, client_user_id)
  where client_user_id is not null;
create index if not exists psychologist_clients_pro_idx on public.psychologist_clients (psychologist_user_id, status, updated_at desc);
create index if not exists psychologist_clients_client_idx on public.psychologist_clients (client_user_id, status, updated_at desc);
create index if not exists psychologist_clients_invite_idx on public.psychologist_clients (lower(invite_identifier)) where invite_identifier is not null;

create table if not exists public.client_consents (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  client_user_id uuid not null references auth.users(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'granted' check (status in ('granted','revoked')),
  scope_view_profile boolean not null default true,
  scope_view_tests boolean not null default false,
  scope_assign_tests boolean not null default true,
  scope_manage_paths boolean not null default true,
  scope_messaging boolean not null default true,
  scope_sessions boolean not null default true,
  scope_ai_summary boolean not null default false,
  consent_version text not null default 'v1',
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoke_reason text check (revoke_reason is null or char_length(revoke_reason) <= 600),
  created_at timestamptz not null default now()
);
create unique index if not exists client_consents_one_active_idx
  on public.client_consents (relationship_id) where status = 'granted';
create index if not exists client_consents_client_idx on public.client_consents (client_user_id, status);

create table if not exists public.counselor_access_logs (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid references public.psychologist_clients(id) on delete set null,
  psychologist_user_id uuid not null references auth.users(id) on delete cascade,
  client_user_id uuid references auth.users(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  resource_type text not null,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists counselor_access_logs_rel_idx on public.counselor_access_logs (relationship_id, created_at desc);
create index if not exists counselor_access_logs_client_idx on public.counselor_access_logs (client_user_id, created_at desc);

-- بررسی دقیق سطح دسترسی و رضایت معتبر
create or replace function public.counselor_has_scope(p_relationship_id uuid, p_scope text default 'any')
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare rel public.psychologist_clients; c public.client_consents;
begin
  if not public.is_verified_psychologist() then return false; end if;
  select * into rel from public.psychologist_clients
   where id = p_relationship_id and psychologist_user_id = auth.uid();
  if rel.id is null or rel.status <> 'active' then return false; end if;
  select * into c from public.client_consents
   where relationship_id = rel.id and status = 'granted' and revoked_at is null
   limit 1;
  if c.id is null then return false; end if;
  return case p_scope
    when 'any' then true
    when 'profile' then c.scope_view_profile
    when 'tests' then c.scope_view_tests
    when 'assign_tests' then c.scope_assign_tests
    when 'paths' then c.scope_manage_paths
    when 'messaging' then c.scope_messaging
    when 'sessions' then c.scope_sessions
    when 'ai_summary' then c.scope_ai_summary
    else false end;
end $$;

-- مشاور می‌تواند سوابق کاریِ خودش را در حالت archived ببیند (فقط در صورتی که مراجع رضایت را لغو نکرده باشد)
create or replace function public.counselor_can_read_history(p_relationship_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_verified_psychologist()
    and exists (
      select 1 from public.psychologist_clients rel
      where rel.id = p_relationship_id
        and rel.psychologist_user_id = auth.uid()
        and (
          (rel.status = 'active' and exists (
            select 1 from public.client_consents c where c.relationship_id = rel.id and c.status = 'granted' and c.revoked_at is null
          ))
          or (rel.status = 'archived' and exists (
            select 1 from public.client_consents c where c.relationship_id = rel.id and c.status = 'granted' and c.revoked_at is null
          ))
        )
    );
$$;

create or replace function public.log_counselor_access(
  p_relationship_id uuid,
  p_psychologist_user_id uuid,
  p_client_user_id uuid,
  p_action text,
  p_resource_type text,
  p_resource_id text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_dedup_minutes int default 0
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_dedup_minutes > 0 and exists (
    select 1 from public.counselor_access_logs l
    where l.relationship_id is not distinct from p_relationship_id
      and l.actor_user_id = auth.uid()
      and l.action = p_action
      and l.resource_type = p_resource_type
      and l.created_at > now() - pg_catalog.make_interval(mins => p_dedup_minutes)
  ) then
    return;
  end if;
  insert into public.counselor_access_logs (
    relationship_id, psychologist_user_id, client_user_id, actor_user_id, action, resource_type, resource_id, metadata
  ) values (
    p_relationship_id, p_psychologist_user_id, p_client_user_id, auth.uid(), p_action, p_resource_type, p_resource_id, coalesce(p_metadata, '{}'::jsonb)
  );
end $$;

-- ═══════════════ ۵) سیستم مسیر اختصاصی بهبود مراجع ═══════════════
create table if not exists public.counselor_paths (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete restrict,
  client_user_id uuid not null references auth.users(id) on delete restrict,
  center_id uuid references public.counseling_centers(id) on delete set null,
  title text not null check (char_length(title) between 2 and 180),
  description text check (description is null or char_length(description) <= 3000),
  goal text check (goal is null or char_length(goal) <= 1000),
  planned_steps_count integer check (planned_steps_count is null or planned_steps_count between 1 and 100),
  active_step_id uuid,
  status text not null default 'draft' check (status in ('draft','active','paused','completed','archived')),
  started_at timestamptz,
  paused_at timestamptz,
  completed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists counselor_paths_rel_idx on public.counselor_paths (relationship_id, status, updated_at desc);
create index if not exists counselor_paths_client_idx on public.counselor_paths (client_user_id, status, updated_at desc);

create table if not exists public.counselor_path_steps (
  id uuid primary key default gen_random_uuid(),
  path_id uuid not null references public.counselor_paths(id) on delete cascade,
  step_order integer not null default 1 check (step_order between 1 and 200),
  title text not null check (char_length(title) between 2 and 180),
  description text check (description is null or char_length(description) <= 2500),
  goal text check (goal is null or char_length(goal) <= 1000),
  entry_condition_type text not null default 'none'
    check (entry_condition_type in ('none','previous_step_completed','required_exercises_completed','counselor_approval','date_reached')),
  entry_condition_note text check (entry_condition_note is null or char_length(entry_condition_note) <= 500),
  unlock_date date,
  status text not null default 'available' check (status in ('locked','available','active','completed','archived')),
  unlocked_at timestamptz,
  completed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists counselor_path_steps_path_idx on public.counselor_path_steps (path_id, step_order);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'counselor_paths_active_step_fk') then
    alter table public.counselor_paths
      add constraint counselor_paths_active_step_fk
      foreign key (active_step_id) references public.counselor_path_steps(id) on delete set null;
  end if;
end $$;

create table if not exists public.counselor_path_exercises (
  id uuid primary key default gen_random_uuid(),
  path_id uuid not null references public.counselor_paths(id) on delete cascade,
  step_id uuid not null references public.counselor_path_steps(id) on delete cascade,
  template_exercise_id uuid references public.improvement_exercises(id) on delete set null,
  title text not null check (char_length(title) between 2 and 180),
  description text check (description is null or char_length(description) <= 2500),
  instructions text not null check (char_length(instructions) between 2 and 5000),
  exercise_type text not null check (exercise_type in ('reflection','checklist','rating','practice','reading')),
  content jsonb not null default '{}'::jsonb,
  duration_minutes integer check (duration_minutes is null or duration_minutes between 1 and 240),
  start_date date,
  due_date date,
  recurrence text not null default 'none' check (recurrence in ('none','daily','weekly')),
  attachment_title text check (attachment_title is null or char_length(attachment_title) <= 200),
  attachment_url text check (attachment_url is null or char_length(attachment_url) <= 500),
  library_item_type text check (library_item_type is null or library_item_type in ('article','book','magazine','external')),
  library_item_slug text check (library_item_slug is null or char_length(library_item_slug) <= 120),
  counselor_note text check (counselor_note is null or char_length(counselor_note) <= 2000),
  counselor_feedback text check (counselor_feedback is null or char_length(counselor_feedback) <= 2000),
  counselor_feedback_at timestamptz,
  is_required boolean not null default true,
  status text not null default 'pending' check (status in ('pending','in_progress','completed','needs_revision','skipped','archived')),
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists counselor_path_exercises_step_idx on public.counselor_path_exercises (step_id, sort_order);
create index if not exists counselor_path_exercises_path_idx on public.counselor_path_exercises (path_id, status);

create table if not exists public.counselor_exercise_submissions (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.counselor_path_exercises(id) on delete cascade,
  path_id uuid not null references public.counselor_paths(id) on delete cascade,
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  client_user_id uuid not null references auth.users(id) on delete restrict,
  submission_date date not null default ((now() at time zone 'Asia/Tehran')::date),
  status text not null default 'completed' check (status in ('in_progress','completed','needs_revision','skipped')),
  response jsonb not null default '{}'::jsonb,
  client_feedback text check (client_feedback is null or char_length(client_feedback) <= 3000),
  counselor_feedback text check (counselor_feedback is null or char_length(counselor_feedback) <= 3000),
  counselor_feedback_at timestamptz,
  counselor_feedback_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists counselor_submissions_ex_idx on public.counselor_exercise_submissions (exercise_id, created_at desc);
create index if not exists counselor_submissions_rel_idx on public.counselor_exercise_submissions (relationship_id, created_at desc);

create table if not exists public.counselor_path_events (
  id uuid primary key default gen_random_uuid(),
  path_id uuid not null references public.counselor_paths(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('psychologist','client','system')),
  event_type text not null,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists counselor_path_events_path_idx on public.counselor_path_events (path_id, created_at desc);

-- ═══════════════ ۶) یادداشت‌های خصوصی مشاور (کاملاً مخفی از مراجع) ═══════════════
create table if not exists public.counselor_private_notes (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete restrict,
  title text check (title is null or char_length(title) <= 180),
  body text not null check (char_length(body) between 1 and 8000),
  category text not null default 'session' check (category in ('session','observation','assessment','plan','general')),
  is_pinned boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists counselor_private_notes_rel_idx on public.counselor_private_notes (relationship_id, created_at desc);

-- ═══════════════ ۷) اختصاص آزمون و همگام‌سازی خودکار با جریان فعلی آزمون‌ها ═══════════════
create table if not exists public.counselor_test_assignments (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete restrict,
  client_user_id uuid not null references auth.users(id) on delete restrict,
  test_id uuid not null references public.tests(id) on delete cascade,
  attempt_id uuid references public.test_attempts(id) on delete set null,
  note_for_client text check (note_for_client is null or char_length(note_for_client) <= 1000),
  due_date date,
  status text not null default 'assigned' check (status in ('assigned','started','completed','cancelled')),
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists counselor_test_assign_rel_idx on public.counselor_test_assignments (relationship_id, assigned_at desc);
create index if not exists counselor_test_assign_client_idx on public.counselor_test_assignments (client_user_id, test_id, status);

create or replace function public.trg_sync_counselor_test_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'started' then
      update public.counselor_test_assignments
         set status = 'started', attempt_id = coalesce(attempt_id, new.id), updated_at = now()
       where client_user_id = new.user_id and test_id = new.test_id and status = 'assigned';
    elsif new.status = 'completed' then
      update public.counselor_test_assignments
         set status = 'completed', attempt_id = new.id, completed_at = coalesce(new.completed_at, now()), updated_at = now()
       where client_user_id = new.user_id and test_id = new.test_id and status in ('assigned','started');
    end if;
  exception when others then
    null;
  end;
  return new;
end $$;
drop trigger if exists trg_sync_counselor_test_assignment on public.test_attempts;
create trigger trg_sync_counselor_test_assignment after insert or update of status on public.test_attempts
  for each row execute function public.trg_sync_counselor_test_assignment();

-- ═══════════════ ۸) تقویم، زمان‌های آزاد، نوبت‌دهی و یادآوری‌ها ═══════════════
-- weekday: 0=شنبه، 1=یکشنبه، 2=دوشنبه، 3=سه‌شنبه، 4=چهارشنبه، 5=پنج‌شنبه، 6=جمعه
create table if not exists public.counselor_availability (
  id uuid primary key default gen_random_uuid(),
  psychologist_user_id uuid not null references auth.users(id) on delete cascade,
  psychologist_id uuid not null references public.psychologists(id) on delete cascade,
  center_id uuid references public.counseling_centers(id) on delete set null,
  weekday smallint check (weekday is null or weekday between 0 and 6),
  specific_date date,
  start_time time not null,
  end_time time not null,
  slot_minutes integer not null default 50 check (slot_minutes between 15 and 180),
  session_mode text not null default 'online' check (session_mode in ('online','in_person','phone')),
  location_note text check (location_note is null or char_length(location_note) <= 300),
  is_blocked boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((weekday is not null) <> (specific_date is not null)),
  check (end_time > start_time)
);
create index if not exists counselor_availability_pro_idx on public.counselor_availability (psychologist_user_id, is_active, weekday, specific_date);

create table if not exists public.counselor_sessions (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete restrict,
  client_user_id uuid not null references auth.users(id) on delete restrict,
  center_id uuid references public.counseling_centers(id) on delete set null,
  service_id uuid references public.center_services(id) on delete set null,
  order_ref text,
  title text not null default 'جلسه‌ی مشاوره' check (char_length(title) between 2 and 160),
  session_mode text not null default 'online' check (session_mode in ('online','in_person','phone')),
  scheduled_at timestamptz not null,
  duration_minutes integer not null default 50 check (duration_minutes between 15 and 240),
  status text not null default 'requested'
    check (status in ('requested','confirmed','completed','cancelled','no_show','rejected')),
  meeting_url text check (meeting_url is null or meeting_url ~* '^https://'),
  location_note text check (location_note is null or char_length(location_note) <= 300),
  client_note text check (client_note is null or char_length(client_note) <= 1000),
  counselor_note text check (counselor_note is null or char_length(counselor_note) <= 2000),
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 600),
  cancelled_by uuid references auth.users(id) on delete set null,
  requested_by text not null default 'client' check (requested_by in ('client','psychologist')),
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists counselor_sessions_pro_idx on public.counselor_sessions (psychologist_user_id, scheduled_at);
create index if not exists counselor_sessions_client_idx on public.counselor_sessions (client_user_id, scheduled_at);
create index if not exists counselor_sessions_rel_idx on public.counselor_sessions (relationship_id, scheduled_at desc);

create table if not exists public.counselor_session_reminders (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.counselor_sessions(id) on delete cascade,
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete cascade,
  client_user_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (char_length(message) between 2 and 500),
  channel text not null default 'in_app' check (channel in ('in_app')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists counselor_reminders_client_idx on public.counselor_session_reminders (client_user_id, created_at desc);

-- ═══════════════ ۹) گفت‌وگوی دوطرفه‌ی مشاور و مراجع ═══════════════
create table if not exists public.counselor_messages (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete restrict,
  client_user_id uuid not null references auth.users(id) on delete restrict,
  sender_user_id uuid not null references auth.users(id) on delete restrict,
  sender_kind text not null check (sender_kind in ('psychologist','client','system')),
  body text not null check (char_length(body) between 1 and 5000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists counselor_messages_rel_idx on public.counselor_messages (relationship_id, created_at);
create index if not exists counselor_messages_unread_idx on public.counselor_messages (relationship_id, sender_user_id) where read_at is null;

-- ═══════════════ ۱۰) آمادگی دستیار هوشمند مشاور (آینده؛ نیازمند تأیید مشاور) ═══════════════
create table if not exists public.counselor_ai_drafts (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.psychologist_clients(id) on delete restrict,
  psychologist_user_id uuid not null references auth.users(id) on delete cascade,
  draft_type text not null check (draft_type in ('dossier_summary','exercise_reminder','progress_report','path_proposal')),
  status text not null default 'draft' check (status in ('draft','approved','discarded')),
  content jsonb not null default '{}'::jsonb,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

-- ═══════════════ ۱۱) توابع محاسبه‌ی پیشرفت مسیر اختصاصی ═══════════════
create or replace function public.counselor_path_metrics(p_path_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with ex as (
    select e.*
    from public.counselor_path_exercises e
    join public.counselor_path_steps s on s.id = e.step_id
    where e.path_id = p_path_id and e.status <> 'archived' and s.status <> 'archived'
  ),
  st as (
    select s.* from public.counselor_path_steps s
    where s.path_id = p_path_id and s.status <> 'archived'
  )
  select jsonb_build_object(
    'steps_total', (select count(*) from st),
    'steps_completed', (select count(*) from st where status = 'completed'),
    'exercises_total', (select count(*) from ex),
    'exercises_completed', (select count(*) from ex where status = 'completed'),
    'exercises_skipped', (select count(*) from ex where status = 'skipped'),
    'exercises_needs_revision', (select count(*) from ex where status = 'needs_revision'),
    'exercises_remaining', (select count(*) from ex where status in ('pending','in_progress','needs_revision')),
    'required_total', (select count(*) from ex where is_required),
    'required_completed', (select count(*) from ex where is_required and status = 'completed'),
    'percent', case
      when (select count(*) from ex where status <> 'skipped') = 0 then 0
      else round(100.0 * (select count(*) from ex where status = 'completed') / (select count(*) from ex where status <> 'skipped'))
    end
  );
$$;

-- همگام‌سازی خودکار قفل/بازشدن مراحل بر اساس شرایط ورود
create or replace function public.recompute_counselor_path_steps(p_path_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.counselor_paths;
  st record;
  prev_done boolean := true;
  today date := (now() at time zone 'Asia/Tehran')::date;
  req_left int;
  all_left int;
  can_open boolean;
begin
  select * into p from public.counselor_paths where id = p_path_id;
  if p.id is null then return; end if;

  for st in
    select * from public.counselor_path_steps
    where path_id = p_path_id and status <> 'archived'
    order by step_order asc, created_at asc
  loop
    select count(*) filter (where is_required and status not in ('completed','skipped')),
           count(*) filter (where status not in ('completed','skipped'))
      into req_left, all_left
      from public.counselor_path_exercises
     where step_id = st.id and status <> 'archived';

    if st.status = 'completed' then
      prev_done := true;
      continue;
    end if;

    can_open := case st.entry_condition_type
      when 'none' then true
      when 'previous_step_completed' then prev_done
      when 'required_exercises_completed' then prev_done
      when 'date_reached' then (st.unlock_date is null or today >= st.unlock_date)
      when 'counselor_approval' then (st.unlocked_at is not null or st.status in ('available','active'))
      else true
    end;

    if p.active_step_id = st.id then
      update public.counselor_path_steps set status = 'active', unlocked_at = coalesce(unlocked_at, now()), updated_at = now() where id = st.id and status <> 'active';
    elsif not can_open and st.status <> 'locked' then
      update public.counselor_path_steps set status = 'locked', updated_at = now() where id = st.id;
    elsif can_open and st.status = 'locked' then
      update public.counselor_path_steps set status = 'available', unlocked_at = coalesce(unlocked_at, now()), updated_at = now() where id = st.id;
    end if;

    prev_done := (st.status = 'completed')
      or (st.entry_condition_type <> 'counselor_approval' and req_left = 0
          and exists (select 1 from public.counselor_path_exercises where step_id = st.id and status <> 'archived'));
  end loop;
end $$;

-- ═══════════════ ۱۲) RPCهای عملیاتی مشاور ═══════════════

create or replace function public.pro_dashboard_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_pid uuid;
  v_30d timestamptz := now() - interval '30 days';
begin
  v_pid := public.current_psychologist_id();
  if v_pid is null then
    raise exception 'فقط روان‌شناسان تأییدشده به این بخش دسترسی دارند' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'stats', jsonb_build_object(
      'active_clients', (
        select count(*) from public.psychologist_clients r
        join public.client_consents c on c.relationship_id = r.id and c.status = 'granted' and c.revoked_at is null
        where r.psychologist_user_id = v_uid and r.status = 'active'
      ),
      'new_clients_30d', (
        select count(*) from public.psychologist_clients r
        where r.psychologist_user_id = v_uid and r.status = 'active' and r.connected_at >= v_30d
      ),
      'active_paths', (
        select count(*) from public.counselor_paths cp
        join public.psychologist_clients r on r.id = cp.relationship_id
        where cp.psychologist_user_id = v_uid and cp.status = 'active' and r.status = 'active'
      ),
      'completed_exercises', (
        select count(*) from public.counselor_path_exercises e
        join public.counselor_paths cp on cp.id = e.path_id
        where cp.psychologist_user_id = v_uid and e.status = 'completed' and cp.status <> 'archived'
      ),
      'pending_exercises', (
        select count(*) from public.counselor_path_exercises e
        join public.counselor_paths cp on cp.id = e.path_id
        where cp.psychologist_user_id = v_uid and cp.status = 'active' and e.status in ('pending','in_progress','needs_revision')
      ),
      'upcoming_sessions', (
        select count(*) from public.counselor_sessions s
        where s.psychologist_user_id = v_uid and s.status in ('requested','confirmed') and s.scheduled_at >= now()
      ),
      'pending_client_requests', (
        select count(*) from public.psychologist_clients r
        where r.psychologist_user_id = v_uid and r.status = 'requested_by_client'
      ),
      'pending_session_requests', (
        select count(*) from public.counselor_sessions s
        where s.psychologist_user_id = v_uid and s.status = 'requested'
      ),
      'unread_messages', (
        select count(*) from public.counselor_messages m
        join public.psychologist_clients r on r.id = m.relationship_id
        where m.psychologist_user_id = v_uid and r.status = 'active' and m.sender_user_id <> v_uid and m.read_at is null
      )
    ),
    'upcoming_sessions', coalesce((
      select jsonb_agg(q.item order by q.scheduled_at asc) from (
        select s.scheduled_at, jsonb_build_object(
          'id', s.id, 'relationship_id', s.relationship_id, 'client_label', r.display_label,
          'client_name', coalesce(nullif(pr.full_name,''), r.display_label),
          'title', s.title, 'session_mode', s.session_mode, 'scheduled_at', s.scheduled_at,
          'duration_minutes', s.duration_minutes, 'status', s.status, 'meeting_url', s.meeting_url
        ) as item
        from public.counselor_sessions s
        join public.psychologist_clients r on r.id = s.relationship_id
        left join public.profiles pr on pr.id = r.client_user_id
        where s.psychologist_user_id = v_uid and s.status in ('requested','confirmed') and s.scheduled_at >= now() - interval '2 hours'
        order by s.scheduled_at asc limit 8
      ) q
    ), '[]'::jsonb),
    'client_requests', coalesce((
      select jsonb_agg(q.item order by q.created_at desc) from (
        select r.created_at, jsonb_build_object(
          'id', r.id, 'display_label', r.display_label,
          'client_name', coalesce(nullif(pr.full_name,''), r.display_label),
          'invite_message', r.invite_message, 'requested_scopes', r.requested_scopes, 'created_at', r.created_at
        ) as item
        from public.psychologist_clients r
        left join public.profiles pr on pr.id = r.client_user_id
        where r.psychologist_user_id = v_uid and r.status = 'requested_by_client'
        order by r.created_at desc limit 10
      ) q
    ), '[]'::jsonb),
    'follow_ups', coalesce((
      select jsonb_agg(lim.item order by lim.at desc) from (
        select q.item, q.at from (
          (
            select sub.created_at as at, jsonb_build_object(
              'kind', 'submission_review',
              'relationship_id', sub.relationship_id,
              'path_id', sub.path_id,
              'exercise_id', sub.exercise_id,
              'client_name', coalesce(nullif(pr.full_name,''), r.display_label),
              'title', 'پاسخ یا بازخورد منتظر بررسی: ' || e.title,
              'at', sub.created_at
            ) as item
            from public.counselor_exercise_submissions sub
            join public.counselor_path_exercises e on e.id = sub.exercise_id
            join public.psychologist_clients r on r.id = sub.relationship_id
            left join public.profiles pr on pr.id = r.client_user_id
            where r.psychologist_user_id = v_uid and r.status = 'active' and sub.counselor_feedback is null
            order by sub.created_at desc limit 5
          )
          union all
          (
            select max(m.created_at) as at, jsonb_build_object(
              'kind', 'unread_message',
              'relationship_id', m.relationship_id,
              'client_name', coalesce(nullif(pr.full_name,''), r.display_label),
              'title', 'پیام خوانده‌نشده از مراجع',
              'at', max(m.created_at)
            ) as item
            from public.counselor_messages m
            join public.psychologist_clients r on r.id = m.relationship_id
            left join public.profiles pr on pr.id = r.client_user_id
            where m.psychologist_user_id = v_uid and r.status = 'active' and m.sender_user_id <> v_uid and m.read_at is null
            group by m.relationship_id, pr.full_name, r.display_label
            order by max(m.created_at) desc limit 5
          )
          union all
          (
            select e.due_date::timestamptz as at, jsonb_build_object(
              'kind', 'overdue_exercise',
              'relationship_id', cp.relationship_id,
              'path_id', cp.id,
              'client_name', coalesce(nullif(pr.full_name,''), r.display_label),
              'title', 'تمرین گذشته‌ازمهلت: ' || e.title,
              'at', e.due_date::timestamptz
            ) as item
            from public.counselor_path_exercises e
            join public.counselor_paths cp on cp.id = e.path_id
            join public.psychologist_clients r on r.id = cp.relationship_id
            left join public.profiles pr on pr.id = r.client_user_id
            where cp.psychologist_user_id = v_uid and cp.status = 'active' and r.status = 'active'
              and e.status in ('pending','in_progress','needs_revision')
              and e.due_date is not null and e.due_date < (now() at time zone 'Asia/Tehran')::date
            order by e.due_date asc limit 5
          )
        ) q
        order by q.at desc limit 12
      ) lim
    ), '[]'::jsonb),
    'recent_activities', coalesce((
      select jsonb_agg(lim.act order by lim.at desc) from (
        select u.act, u.at from (
          (
            select ev.created_at as at, jsonb_build_object(
              'kind', 'path_event',
              'relationship_id', cp.relationship_id,
              'path_id', cp.id,
              'client_name', coalesce(nullif(pr.full_name,''), r.display_label),
              'summary', ev.summary,
              'at', ev.created_at
            ) as act
            from public.counselor_path_events ev
            join public.counselor_paths cp on cp.id = ev.path_id
            join public.psychologist_clients r on r.id = cp.relationship_id
            left join public.profiles pr on pr.id = r.client_user_id
            where cp.psychologist_user_id = v_uid
            order by ev.created_at desc limit 8
          )
          union all
          (
            select ta.completed_at as at, jsonb_build_object(
              'kind', 'test_completed',
              'relationship_id', ta.relationship_id,
              'client_name', coalesce(nullif(pr.full_name,''), r.display_label),
              'summary', 'تکمیل آزمون «' || t.title_fa || '»',
              'at', ta.completed_at
            ) as act
            from public.counselor_test_assignments ta
            join public.tests t on t.id = ta.test_id
            join public.psychologist_clients r on r.id = ta.relationship_id
            left join public.profiles pr on pr.id = r.client_user_id
            where ta.psychologist_user_id = v_uid and ta.status = 'completed' and ta.completed_at is not null
            order by ta.completed_at desc limit 6
          )
        ) u
        order by u.at desc limit 12
      ) lim
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.pro_list_clients(p_search text default '', p_status text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  term text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));
begin
  if not public.is_verified_psychologist() then
    raise exception 'فقط روان‌شناسان تأییدشده دسترسی دارند' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(row_json order by updated_at desc) from (
      select
        r.updated_at,
        jsonb_build_object(
          'id', r.id,
          'status', r.status,
          'initiated_by', r.initiated_by,
          'display_label', r.display_label,
          'tags', r.tags,
          'connected_at', r.connected_at,
          'archived_at', r.archived_at,
          'disconnected_at', r.disconnected_at,
          'last_interaction_at', r.last_interaction_at,
          'created_at', r.created_at,
          'invite_code', case when r.status = 'invited' then r.invite_code else null end,
          'consent_granted', (c.id is not null),
          'scopes', case when c.id is not null then jsonb_build_object(
            'view_profile', c.scope_view_profile, 'view_tests', c.scope_view_tests, 'assign_tests', c.scope_assign_tests,
            'manage_paths', c.scope_manage_paths, 'messaging', c.scope_messaging, 'sessions', c.scope_sessions, 'ai_summary', c.scope_ai_summary
          ) else null end,
          -- اطلاعات پروفایل فقط پس از اتصال و رضایت فعال نمایش داده می‌شود (هیچ افشای PII پیش از تأیید یا پس از لغو)
          'client_name', case when r.status in ('active','archived') and c.id is not null and c.scope_view_profile then coalesce(nullif(pr.full_name,''), r.display_label) else r.display_label end,
          'client_avatar', case when r.status in ('active','archived') and c.id is not null and c.scope_view_profile then pr.avatar_url else null end,
          'client_last_seen', case when r.status = 'active' and c.id is not null and c.scope_view_profile then pr.last_seen_at else null end,
          'active_paths_count', case when r.status in ('active','archived') and c.id is not null then (select count(*) from public.counselor_paths cp where cp.relationship_id = r.id and cp.status = 'active') else 0 end,
          'completed_exercises_count', case when r.status in ('active','archived') and c.id is not null then (select count(*) from public.counselor_path_exercises e join public.counselor_paths cp on cp.id = e.path_id where cp.relationship_id = r.id and e.status = 'completed') else 0 end,
          'unread_messages_count', case when r.status = 'active' and c.id is not null then (
            select count(*) from public.counselor_messages m where m.relationship_id = r.id and m.sender_user_id <> v_uid and m.read_at is null
          ) else 0 end,
          'next_session_at', case when r.status = 'active' and c.id is not null then (
            select min(s.scheduled_at) from public.counselor_sessions s
            where s.relationship_id = r.id and s.status in ('requested','confirmed') and s.scheduled_at >= now()
          ) else null end
        ) as row_json
      from public.psychologist_clients r
      left join public.client_consents c on c.relationship_id = r.id and c.status = 'granted' and c.revoked_at is null
      left join public.profiles pr on pr.id = r.client_user_id
      where r.psychologist_user_id = v_uid
        and (p_status = '' or r.status = p_status)
        and (term = '' or strpos(lower(r.display_label), term) > 0
          or (r.status in ('active','archived') and c.id is not null and c.scope_view_profile and strpos(lower(coalesce(pr.full_name,'')), term) > 0)
          or exists (select 1 from unnest(r.tags) tg where strpos(lower(tg), term) > 0))
    ) q
  ), '[]'::jsonb);
end $$;

-- دعوت مراجع (با ایمیل/موبایل/نام کاربری دقیق یا کد دعوت؛ بدون افشای وجود حساب پیش از پذیرش)
create or replace function public.pro_invite_client(
  p_identifier text default null,
  p_display_label text default '',
  p_message text default null,
  p_scopes jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_pid uuid;
  v_label text := pg_catalog.btrim(coalesce(p_display_label, ''));
  v_ident text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_identifier, '')));
  v_phone text;
  v_target_uid uuid := null;
  v_rel public.psychologist_clients;
  v_code text;
  v_scopes jsonb;
begin
  v_pid := public.current_psychologist_id();
  if v_pid is null then raise exception 'فقط روان‌شناسان تأییدشده امکان دعوت مراجع دارند' using errcode = '42501'; end if;
  if char_length(v_label) < 2 or char_length(v_label) > 120 then
    raise exception 'نام یا عنوان ارجاع مراجع باید بین ۲ تا ۱۲۰ کاراکتر باشد' using errcode = '22023';
  end if;

  if v_ident <> '' then
    if pg_catalog.to_regprocedure('public.normalize_phone_identity(text)') is not null then
      v_phone := public.normalize_phone_identity(v_ident);
    end if;
    select p.id into v_target_uid from public.profiles p
     where p.account_kind = 'user' and p.role is null and p.account_status = 'active'
       and (
         (v_ident like '%@%' and lower(coalesce(p.email,'')) = v_ident)
         or (v_phone is not null and p.phone = v_phone)
         or (v_ident !~ '@' and v_phone is null and lower(coalesce(p.username,'')) = v_ident)
       )
     limit 1;
    if v_phone is not null then v_ident := v_phone; end if;
  end if;

  v_scopes := jsonb_build_object(
    'view_profile', coalesce((p_scopes->>'view_profile')::boolean, true),
    'view_tests', coalesce((p_scopes->>'view_tests')::boolean, true),
    'assign_tests', coalesce((p_scopes->>'assign_tests')::boolean, true),
    'manage_paths', coalesce((p_scopes->>'manage_paths')::boolean, true),
    'messaging', coalesce((p_scopes->>'messaging')::boolean, true),
    'sessions', coalesce((p_scopes->>'sessions')::boolean, true),
    'ai_summary', coalesce((p_scopes->>'ai_summary')::boolean, false)
  );
  v_code := pg_catalog.upper(pg_catalog.replace(pg_catalog.substr(pg_catalog.gen_random_uuid()::text, 1, 13), '-', ''));

  if v_target_uid is not null then
    select * into v_rel from public.psychologist_clients
     where psychologist_user_id = v_uid and client_user_id = v_target_uid;
    if v_rel.id is not null then
      if v_rel.status = 'active' then
        raise exception 'این مراجع در حال حاضر به حساب شما متصل است' using errcode = '23505';
      end if;
      update public.psychologist_clients
         set status = 'invited',
             display_label = v_label,
             invite_identifier = coalesce(nullif(v_ident, ''), invite_identifier),
             invite_code = v_code,
             invite_message = nullif(pg_catalog.btrim(coalesce(p_message, '')), ''),
             initiated_by = 'psychologist',
             requested_scopes = v_scopes,
             updated_at = now()
       where id = v_rel.id
       returning * into v_rel;
    end if;
  end if;

  if v_rel.id is null then
    insert into public.psychologist_clients (
      psychologist_id, psychologist_user_id, client_user_id, display_label, invite_identifier,
      invite_code, invite_message, initiated_by, status, requested_scopes
    ) values (
      v_pid, v_uid, v_target_uid, v_label, nullif(v_ident, ''),
      v_code, nullif(pg_catalog.btrim(coalesce(p_message, '')), ''), 'psychologist', 'invited', v_scopes
    ) returning * into v_rel;
  end if;

  perform public.log_counselor_access(v_rel.id, v_uid, v_target_uid, 'invite_client', 'psychologist_clients', v_rel.id::text, jsonb_build_object('has_identifier', v_ident <> ''));
  return jsonb_build_object('id', v_rel.id, 'invite_code', v_rel.invite_code, 'status', v_rel.status);
end $$;

create or replace function public.pro_respond_client_request(p_relationship_id uuid, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  sc jsonb;
begin
  if not public.is_verified_psychologist() then
    raise exception 'فقط روان‌شناسان تأییدشده دسترسی دارند' using errcode = '42501';
  end if;
  select * into rel from public.psychologist_clients
   where id = p_relationship_id and psychologist_user_id = v_uid for update;
  if rel.id is null then raise exception 'درخواست یافت نشد' using errcode = 'P0002'; end if;
  if rel.status <> 'requested_by_client' then raise exception 'این درخواست دیگر در انتظار پاسخ نیست' using errcode = '23514'; end if;

  if p_accept then
    if rel.client_user_id is null then raise exception 'حساب مراجع معتبر نیست' using errcode = '22023'; end if;
    sc := coalesce(rel.requested_scopes, '{}'::jsonb);
    update public.client_consents set status = 'revoked', revoked_at = now(), revoke_reason = 'جایگزینی با تأیید جدید'
     where relationship_id = rel.id and status = 'granted';
    insert into public.client_consents (
      relationship_id, client_user_id, psychologist_user_id, status,
      scope_view_profile, scope_view_tests, scope_assign_tests, scope_manage_paths, scope_messaging, scope_sessions, scope_ai_summary
    ) values (
      rel.id, rel.client_user_id, v_uid, 'granted',
      coalesce((sc->>'view_profile')::boolean, true),
      coalesce((sc->>'view_tests')::boolean, false),
      coalesce((sc->>'assign_tests')::boolean, true),
      coalesce((sc->>'manage_paths')::boolean, true),
      coalesce((sc->>'messaging')::boolean, true),
      coalesce((sc->>'sessions')::boolean, true),
      coalesce((sc->>'ai_summary')::boolean, false)
    );
    update public.psychologist_clients
       set status = 'active', connected_at = coalesce(connected_at, now()),
           last_interaction_at = now(), updated_at = now()
     where id = rel.id;
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'accept_client_request', 'psychologist_clients', rel.id::text);
  else
    update public.psychologist_clients
       set status = 'declined', disconnect_reason = nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_note, '')), 500), ''), updated_at = now()
     where id = rel.id;
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'decline_client_request', 'psychologist_clients', rel.id::text);
  end if;
end $$;

-- آرشیو، بازگردانی، قطع ارتباط یا ارسال دعوت مجدد (بدون حذف تاریخچه)
create or replace function public.pro_set_relationship_status(p_relationship_id uuid, p_action text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  has_consent boolean;
  v_code text;
begin
  if not public.is_verified_psychologist() then
    raise exception 'فقط روان‌شناسان تأییدشده دسترسی دارند' using errcode = '42501';
  end if;
  select * into rel from public.psychologist_clients
   where id = p_relationship_id and psychologist_user_id = v_uid for update;
  if rel.id is null then raise exception 'پرونده‌ی مراجع یافت نشد' using errcode = 'P0002'; end if;

  if p_action = 'archive' then
    if rel.status <> 'active' then raise exception 'فقط مراجع فعال قابل بایگانی است' using errcode = '23514'; end if;
    update public.psychologist_clients set status = 'archived', archived_at = now(), updated_at = now() where id = rel.id returning * into rel;
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'archive_client', 'psychologist_clients', rel.id::text);
  elsif p_action = 'restore' then
    if rel.status <> 'archived' then raise exception 'فقط مراجع بایگانی‌شده قابل بازگردانی مستقیم است؛ برای ارتباط قطع‌شده درخواست اتصال مجدد بفرستید' using errcode = '23514'; end if;
    select exists (select 1 from public.client_consents where relationship_id = rel.id and status = 'granted' and revoked_at is null) into has_consent;
    if not has_consent then
      raise exception 'رضایت مراجع لغو شده است؛ ابتدا دعوت اتصال مجدد ارسال کنید' using errcode = '42501';
    end if;
    update public.psychologist_clients set status = 'active', archived_at = null, updated_at = now() where id = rel.id returning * into rel;
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'restore_client', 'psychologist_clients', rel.id::text);
  elsif p_action = 'disconnect' then
    if rel.status not in ('active','archived','invited') then raise exception 'این ارتباط در حال حاضر فعال نیست' using errcode = '23514'; end if;
    update public.client_consents set status = 'revoked', revoked_at = now(), revoke_reason = coalesce(nullif(pg_catalog.btrim(p_reason), ''), 'قطع ارتباط توسط مشاور')
     where relationship_id = rel.id and status = 'granted';
    update public.psychologist_clients
       set status = 'disconnected', disconnected_at = now(), disconnected_by = v_uid,
           disconnect_reason = nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_reason, '')), 500), ''), updated_at = now()
     where id = rel.id returning * into rel;
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'disconnect_client', 'psychologist_clients', rel.id::text);
  elsif p_action = 'request_reconnect' then
    if rel.status not in ('disconnected','revoked','declined') then raise exception 'امکان ارسال دعوت مجدد در این وضعیت وجود ندارد' using errcode = '23514'; end if;
    v_code := pg_catalog.upper(pg_catalog.replace(pg_catalog.substr(pg_catalog.gen_random_uuid()::text, 1, 13), '-', ''));
    update public.psychologist_clients
       set status = 'invited', initiated_by = 'psychologist', invite_code = v_code,
           invite_message = nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_reason, '')), 800), ''),
           disconnected_at = null, updated_at = now()
     where id = rel.id returning * into rel;
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'request_reconnect', 'psychologist_clients', rel.id::text);
  else
    raise exception 'عملیات نامعتبر است' using errcode = '22023';
  end if;

  return jsonb_build_object('id', rel.id, 'status', rel.status, 'invite_code', rel.invite_code);
end $$;

-- پرونده‌ی کامل مراجع (بدون یادداشت خصوصی اگر خوانده نشد، و با محافظ کامل رضایت)
create or replace function public.pro_client_dossier(p_relationship_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  pr public.profiles;
  c public.client_consents;
  active_access boolean;
  hist_access boolean;
begin
  if not public.is_verified_psychologist() then
    raise exception 'فقط روان‌شناسان تأییدشده دسترسی دارند' using errcode = '42501';
  end if;
  select * into rel from public.psychologist_clients
   where id = p_relationship_id and psychologist_user_id = v_uid;
  if rel.id is null then raise exception 'پرونده یافت نشد یا متعلق به شما نیست' using errcode = '42501'; end if;

  select * into c from public.client_consents
   where relationship_id = rel.id and status = 'granted' and revoked_at is null limit 1;
  active_access := (rel.status = 'active' and c.id is not null);
  hist_access := public.counselor_can_read_history(rel.id);
  if active_access and c.scope_view_profile and rel.client_user_id is not null then
    select * into pr from public.profiles where id = rel.client_user_id;
  end if;

  if active_access then
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'view_dossier', 'psychologist_clients', rel.id::text, '{}'::jsonb, 5);
  end if;

  return jsonb_build_object(
    'relationship', jsonb_build_object(
      'id', rel.id,
      'status', rel.status,
      'display_label', rel.display_label,
      'initiated_by', rel.initiated_by,
      'invite_code', case when rel.status = 'invited' then rel.invite_code else null end,
      'invite_message', rel.invite_message,
      'tags', rel.tags,
      'connected_at', rel.connected_at,
      'archived_at', rel.archived_at,
      'disconnected_at', rel.disconnected_at,
      'disconnect_reason', rel.disconnect_reason,
      'last_interaction_at', rel.last_interaction_at,
      'created_at', rel.created_at
    ),
    'client', case when active_access and c.scope_view_profile and pr.id is not null then jsonb_build_object(
      'full_name', coalesce(nullif(pr.full_name,''), rel.display_label),
      'avatar_url', pr.avatar_url,
      'username', pr.username,
      'last_seen_at', pr.last_seen_at
    ) else jsonb_build_object(
      'full_name', rel.display_label,
      'avatar_url', null,
      'username', null,
      'last_seen_at', null
    ) end,
    'consent', case when c.id is not null then jsonb_build_object(
      'id', c.id, 'status', c.status, 'granted_at', c.granted_at, 'consent_version', c.consent_version,
      'scopes', jsonb_build_object(
        'view_profile', c.scope_view_profile, 'view_tests', c.scope_view_tests, 'assign_tests', c.scope_assign_tests,
        'manage_paths', c.scope_manage_paths, 'messaging', c.scope_messaging, 'sessions', c.scope_sessions, 'ai_summary', c.scope_ai_summary
      )
    ) else null end,
    'consent_history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ch.id, 'status', ch.status, 'granted_at', ch.granted_at, 'revoked_at', ch.revoked_at, 'revoke_reason', ch.revoke_reason,
        'scope_view_tests', ch.scope_view_tests, 'scope_manage_paths', ch.scope_manage_paths
      ) order by ch.created_at desc)
      from public.client_consents ch where ch.relationship_id = rel.id
    ), '[]'::jsonb),
    'paths', case when hist_access then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cp.id, 'title', cp.title, 'description', cp.description, 'goal', cp.goal,
        'planned_steps_count', cp.planned_steps_count, 'active_step_id', cp.active_step_id,
        'status', cp.status, 'started_at', cp.started_at, 'completed_at', cp.completed_at, 'updated_at', cp.updated_at,
        'metrics', public.counselor_path_metrics(cp.id)
      ) order by cp.updated_at desc)
      from public.counselor_paths cp where cp.relationship_id = rel.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'sessions', case when hist_access then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'title', s.title, 'session_mode', s.session_mode, 'scheduled_at', s.scheduled_at,
        'duration_minutes', s.duration_minutes, 'status', s.status, 'meeting_url', s.meeting_url,
        'location_note', s.location_note, 'client_note', s.client_note, 'counselor_note', s.counselor_note,
        'cancel_reason', s.cancel_reason, 'requested_by', s.requested_by, 'reminder_sent_at', s.reminder_sent_at
      ) order by s.scheduled_at desc)
      from public.counselor_sessions s where s.relationship_id = rel.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'private_notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'title', n.title, 'body', n.body, 'category', n.category,
        'is_pinned', n.is_pinned, 'created_at', n.created_at, 'updated_at', n.updated_at
      ) order by n.is_pinned desc, n.created_at desc)
      from public.counselor_private_notes n where n.relationship_id = rel.id and n.psychologist_user_id = v_uid and n.archived_at is null
    ), '[]'::jsonb),
    'unread_messages', case when active_access then (
      select count(*) from public.counselor_messages m
      where m.relationship_id = rel.id and m.sender_user_id <> v_uid and m.read_at is null
    ) else 0 end,
    'activities', case when hist_access then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ev.id, 'path_id', ev.path_id, 'actor_kind', ev.actor_kind, 'event_type', ev.event_type,
        'summary', ev.summary, 'created_at', ev.created_at
      ) order by ev.created_at desc)
      from (
        select ev.* from public.counselor_path_events ev
        join public.counselor_paths cp on cp.id = ev.path_id
        where cp.relationship_id = rel.id
        order by ev.created_at desc limit 30
      ) ev
    ), '[]'::jsonb) else '[]'::jsonb end,
    'access_logs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'action', l.action, 'resource_type', l.resource_type, 'created_at', l.created_at
      ) order by l.created_at desc)
      from (
        select l.* from public.counselor_access_logs l
        where l.relationship_id = rel.id and l.psychologist_user_id = v_uid
        order by l.created_at desc limit 30
      ) l
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.pro_update_client_meta(p_relationship_id uuid, p_display_label text, p_tags text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_label text := pg_catalog.btrim(coalesce(p_display_label, ''));
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  if char_length(v_label) < 2 or char_length(v_label) > 120 then raise exception 'نام نمایشی نامعتبر است' using errcode = '22023'; end if;
  update public.psychologist_clients
     set display_label = v_label,
         tags = coalesce(p_tags, '{}'),
         updated_at = now()
   where id = p_relationship_id and psychologist_user_id = v_uid;
  if not found then raise exception 'پرونده یافت نشد' using errcode = 'P0002'; end if;
end $$;

-- ═══════════════ ۱۳) RPCهای آزمون و گزارش پیشرفت مراجع ═══════════════
create or replace function public.pro_client_test_overview(p_relationship_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  can_view_results boolean;
  can_assign boolean;
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and psychologist_user_id = v_uid;
  if rel.id is null then raise exception 'پرونده یافت نشد' using errcode = '42501'; end if;

  can_view_results := public.counselor_has_scope(rel.id, 'tests');
  can_assign := public.counselor_has_scope(rel.id, 'assign_tests');
  if not can_view_results and not can_assign then
    raise exception 'مراجع مجوز دسترسی به آزمون‌ها یا نتایج را فعال نکرده است یا ارتباط فعال نیست' using errcode = '42501';
  end if;

  if can_view_results then
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'view_test_results', 'test_results', rel.client_user_id::text, '{}'::jsonb, 5);
  end if;

  return jsonb_build_object(
    'can_view_results', can_view_results,
    'can_assign', can_assign,
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'test_id', a.test_id, 'test_slug', t.slug, 'test_title', t.title_fa,
        'duration_minutes', t.duration_minutes, 'note_for_client', a.note_for_client, 'due_date', a.due_date,
        'status', a.status, 'attempt_id', a.attempt_id, 'assigned_at', a.assigned_at, 'completed_at', a.completed_at,
        'attempt_status', att.status, 'attempt_started_at', att.started_at
      ) order by a.assigned_at desc)
      from public.counselor_test_assignments a
      join public.tests t on t.id = a.test_id
      left join public.test_attempts att on att.id = a.attempt_id
      where a.relationship_id = rel.id and a.psychologist_user_id = v_uid
    ), '[]'::jsonb),
    -- نتایج مجاز با برچسب نسخه (هرگز snapshot یا scoring_rules یا پاسخ‌های خام سؤال‌به‌سؤال برگردانده نمی‌شود)
    'results', case when can_view_results and rel.client_user_id is not null then coalesce((
      select jsonb_agg(jsonb_build_object(
        'attempt_id', r.attempt_id, 'test_id', r.test_id, 'test_slug', t.slug, 'test_title', t.title_fa,
        'version_id', r.version_id, 'version_label', coalesce(v.version_label, 'نسخه‌ی آزمون'),
        'total_score', r.total_score, 'min_score', r.min_score, 'max_score', r.max_score,
        'dimension_scores', r.dimension_scores, 'interpretation', r.interpretation, 'computed_at', r.computed_at
      ) order by r.computed_at asc)
      from public.test_results r
      join public.tests t on t.id = r.test_id
      left join public.test_versions v on v.id = r.version_id
      where r.user_id = rel.client_user_id
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;

create or replace function public.pro_assign_test(p_relationship_id uuid, p_test_id uuid, p_due_date date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); rel public.psychologist_clients; v_id uuid;
begin
  if not public.counselor_has_scope(p_relationship_id, 'assign_tests') then
    raise exception 'اجازه‌ی اختصاص آزمون برای این مراجع وجود ندارد' using errcode = '42501';
  end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and psychologist_user_id = v_uid;
  if rel.client_user_id is null then raise exception 'مراجع هنوز دعوت را نپذیرفته است' using errcode = '23514'; end if;
  if not exists (
    select 1 from public.tests t where t.id = p_test_id and t.status = 'published' and t.review_status = 'approved'
  ) then
    raise exception 'فقط آزمون‌های منتشرشده و تأییدشده قابل اختصاص هستند' using errcode = '23514';
  end if;

  insert into public.counselor_test_assignments (
    relationship_id, psychologist_user_id, client_user_id, test_id, due_date, note_for_client
  ) values (
    rel.id, v_uid, rel.client_user_id, p_test_id, p_due_date, nullif(pg_catalog.btrim(coalesce(p_note, '')), '')
  ) returning id into v_id;

  update public.psychologist_clients set last_interaction_at = now() where id = rel.id;
  perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'assign_test', 'counselor_test_assignments', v_id::text);
  return v_id;
end $$;

create or replace function public.pro_cancel_test_assignment(p_assignment_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  update public.counselor_test_assignments
     set status = 'cancelled', updated_at = now()
   where id = p_assignment_id and psychologist_user_id = v_uid and status in ('assigned','started');
  if not found then raise exception 'تخصیص قابل لغو یافت نشد' using errcode = 'P0002'; end if;
end $$;

-- گزارش جامع پیشرفت مراجع (تفکیک کامل مشارکت در تمرین‌ها، روند آزمون‌ها و خوداظهاری/بازخوردها)
create or replace function public.pro_client_progress_report(p_relationship_id uuid, p_days int default 30)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  d int := least(greatest(coalesce(p_days, 30), 7), 365);
  cur_from timestamptz := now() - pg_catalog.make_interval(days => d);
  prev_from timestamptz := now() - pg_catalog.make_interval(days => d * 2);
  rel public.psychologist_clients;
  can_tests boolean;
  can_paths boolean;
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and psychologist_user_id = v_uid;
  if rel.id is null or not public.counselor_can_read_history(rel.id) then
    raise exception 'دسترسی به گزارش این مراجع مجاز نیست' using errcode = '42501';
  end if;

  can_tests := public.counselor_has_scope(rel.id, 'tests');
  can_paths := public.counselor_has_scope(rel.id, 'paths') or (rel.status = 'archived' and public.counselor_can_read_history(rel.id));
  if rel.status = 'active' then
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'view_progress', 'progress_report', rel.id::text, jsonb_build_object('days', d), 5);
  end if;

  return jsonb_build_object(
    'period_days', d,
    'exercise_participation', case when can_paths then jsonb_build_object(
      'total_assigned', (select count(*) from public.counselor_path_exercises e join public.counselor_paths cp on cp.id = e.path_id where cp.relationship_id = rel.id and e.status <> 'archived'),
      'completed_total', (select count(*) from public.counselor_path_exercises e join public.counselor_paths cp on cp.id = e.path_id where cp.relationship_id = rel.id and e.status = 'completed'),
      'remaining_total', (select count(*) from public.counselor_path_exercises e join public.counselor_paths cp on cp.id = e.path_id where cp.relationship_id = rel.id and e.status in ('pending','in_progress','needs_revision')),
      'skipped_total', (select count(*) from public.counselor_path_exercises e join public.counselor_paths cp on cp.id = e.path_id where cp.relationship_id = rel.id and e.status = 'skipped'),
      'steps_completed', (select count(*) from public.counselor_path_steps s join public.counselor_paths cp on cp.id = s.path_id where cp.relationship_id = rel.id and s.status = 'completed'),
      'steps_total', (select count(*) from public.counselor_path_steps s join public.counselor_paths cp on cp.id = s.path_id where cp.relationship_id = rel.id and s.status <> 'archived'),
      'submissions_current_period', (select count(*) from public.counselor_exercise_submissions sub where sub.relationship_id = rel.id and sub.created_at >= cur_from),
      'submissions_previous_period', (select count(*) from public.counselor_exercise_submissions sub where sub.relationship_id = rel.id and sub.created_at >= prev_from and sub.created_at < cur_from),
      'paths', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', cp.id, 'title', cp.title, 'status', cp.status, 'metrics', public.counselor_path_metrics(cp.id)
        ) order by cp.created_at desc)
        from public.counselor_paths cp where cp.relationship_id = rel.id and cp.status <> 'archived'
      ), '[]'::jsonb)
    ) else null end,
    'test_results', case when can_tests and rel.client_user_id is not null then coalesce((
      select jsonb_agg(jsonb_build_object(
        'attempt_id', r.attempt_id, 'test_id', r.test_id, 'test_title', t.title_fa,
        'version_id', r.version_id, 'version_label', coalesce(v.version_label, 'نسخه‌ی آزمون'),
        'total_score', r.total_score, 'min_score', r.min_score, 'max_score', r.max_score,
        'dimension_scores', r.dimension_scores, 'interpretation', r.interpretation, 'computed_at', r.computed_at
      ) order by r.computed_at asc)
      from public.test_results r
      join public.tests t on t.id = r.test_id
      left join public.test_versions v on v.id = r.version_id
      where r.user_id = rel.client_user_id
    ), '[]'::jsonb) else null end,
    'self_reports', case when can_paths then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sub.id, 'exercise_id', sub.exercise_id, 'exercise_title', e.title, 'exercise_type', e.exercise_type,
        'path_title', cp.title, 'submission_date', sub.submission_date, 'status', sub.status,
        'response', sub.response, 'client_feedback', sub.client_feedback,
        'counselor_feedback', sub.counselor_feedback, 'counselor_feedback_at', sub.counselor_feedback_at,
        'created_at', sub.created_at
      ) order by sub.created_at desc)
      from (
        select sub.* from public.counselor_exercise_submissions sub
        where sub.relationship_id = rel.id order by sub.created_at desc limit 50
      ) sub
      join public.counselor_path_exercises e on e.id = sub.exercise_id
      join public.counselor_paths cp on cp.id = sub.path_id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'counselor_reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'title', n.title, 'body', n.body, 'category', n.category, 'created_at', n.created_at
      ) order by n.created_at desc)
      from public.counselor_private_notes n
      where n.relationship_id = rel.id and n.psychologist_user_id = v_uid and n.archived_at is null and n.category in ('assessment','plan','session')
    ), '[]'::jsonb)
  );
end $$;

-- ═══════════════ ۱۴) RPCهای طراحی و مدیریت مسیر اختصاصی بهبود ═══════════════

create or replace function public.pro_save_counselor_path(p_relationship_id uuid, p_path_id uuid default null, p_payload jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  v_id uuid;
  v_title text := pg_catalog.btrim(coalesce(p_payload->>'title', ''));
  v_status text := coalesce(nullif(p_payload->>'status', ''), 'draft');
  v_planned int := nullif(p_payload->>'planned_steps_count', '')::int;
begin
  if not public.counselor_has_scope(p_relationship_id, 'paths') then
    raise exception 'اجازه‌ی طراحی یا ویرایش مسیر برای این مراجع وجود ندارد' using errcode = '42501';
  end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and psychologist_user_id = v_uid;
  if rel.client_user_id is null then raise exception 'مراجع هنوز دعوت را نپذیرفته است' using errcode = '23514'; end if;
  if char_length(v_title) < 2 or char_length(v_title) > 180 then raise exception 'عنوان مسیر باید بین ۲ تا ۱۸۰ کاراکتر باشد' using errcode = '22023'; end if;
  if v_status not in ('draft','active','paused','completed','archived') then raise exception 'وضعیت مسیر نامعتبر است' using errcode = '22023'; end if;

  if p_path_id is null then
    insert into public.counselor_paths (
      relationship_id, psychologist_user_id, client_user_id, center_id, title, description, goal, planned_steps_count, status, started_at
    ) values (
      rel.id, v_uid, rel.client_user_id, rel.center_id, v_title,
      nullif(pg_catalog.btrim(coalesce(p_payload->>'description', '')), ''),
      nullif(pg_catalog.btrim(coalesce(p_payload->>'goal', '')), ''),
      v_planned, v_status, case when v_status = 'active' then now() else null end
    ) returning id into v_id;

    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (v_id, v_uid, 'psychologist', 'path_created', 'ساخت مسیر اختصاصی «' || v_title || '»');
    perform public.log_counselor_access(rel.id, v_uid, rel.client_user_id, 'create_path', 'counselor_paths', v_id::text);
  else
    update public.counselor_paths
       set title = v_title,
           description = nullif(pg_catalog.btrim(coalesce(p_payload->>'description', '')), ''),
           goal = nullif(pg_catalog.btrim(coalesce(p_payload->>'goal', '')), ''),
           planned_steps_count = v_planned,
           updated_at = now()
     where id = p_path_id and relationship_id = rel.id and psychologist_user_id = v_uid
     returning id into v_id;
    if v_id is null then raise exception 'مسیر یافت نشد' using errcode = 'P0002'; end if;

    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (v_id, v_uid, 'psychologist', 'path_updated', 'به‌روزرسانی مشخصات مسیر «' || v_title || '»');
  end if;

  update public.psychologist_clients set last_interaction_at = now() where id = rel.id;
  return v_id;
end $$;

create or replace function public.pro_set_counselor_path_status(p_path_id uuid, p_status text default null, p_active_step_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  p public.counselor_paths;
  st_title text;
  ev_msg text;
begin
  select * into p from public.counselor_paths where id = p_path_id and psychologist_user_id = v_uid for update;
  if p.id is null then raise exception 'مسیر یافت نشد' using errcode = 'P0002'; end if;
  if not public.counselor_has_scope(p.relationship_id, 'paths') then
    raise exception 'اجازه‌ی تغییر مسیر برای این مراجع وجود ندارد' using errcode = '42501';
  end if;

  if p_status is not null then
    if p_status not in ('draft','active','paused','completed','archived') then raise exception 'وضعیت مسیر نامعتبر است' using errcode = '22023'; end if;
    if p_status = 'active' and not exists (select 1 from public.counselor_path_steps where path_id = p.id and status <> 'archived') then
      raise exception 'برای فعال‌سازی مسیر، ابتدا حداقل یک مرحله تعریف کنید' using errcode = '23514';
    end if;
    update public.counselor_paths
       set status = p_status,
           started_at = case when p_status = 'active' then coalesce(started_at, now()) else started_at end,
           paused_at = case when p_status = 'paused' then now() else null end,
           completed_at = case when p_status = 'completed' then now() else completed_at end,
           archived_at = case when p_status = 'archived' then now() else archived_at end,
           updated_at = now()
     where id = p.id;
    ev_msg := case p_status
      when 'active' then 'فعال‌سازی مسیر'
      when 'paused' then 'توقف موقت مسیر'
      when 'completed' then 'ثبت تکمیل مسیر توسط مشاور'
      when 'archived' then 'بایگانی مسیر'
      else 'بازگشت مسیر به پیش‌نویس' end;
    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary, metadata)
    values (p.id, v_uid, 'psychologist', 'status_changed', ev_msg, jsonb_build_object('from', p.status, 'to', p_status));
  end if;

  if p_active_step_id is not null then
    select title into st_title from public.counselor_path_steps where id = p_active_step_id and path_id = p.id and status <> 'archived';
    if st_title is null then raise exception 'مرحله‌ی انتخاب‌شده معتبر نیست' using errcode = '22023'; end if;
    update public.counselor_path_steps set status = 'available', updated_at = now() where path_id = p.id and status = 'active' and id <> p_active_step_id;
    update public.counselor_path_steps set status = 'active', unlocked_at = coalesce(unlocked_at, now()), updated_at = now() where id = p_active_step_id;
    update public.counselor_paths set active_step_id = p_active_step_id, updated_at = now() where id = p.id;
    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'active_step_changed', 'تغییر مرحله‌ی فعال به «' || st_title || '»');
  end if;

  perform public.recompute_counselor_path_steps(p.id);
end $$;

create or replace function public.pro_save_path_step(p_path_id uuid, p_step_id uuid default null, p_payload jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  p public.counselor_paths;
  v_id uuid;
  v_title text := pg_catalog.btrim(coalesce(p_payload->>'title', ''));
  v_cond text := coalesce(nullif(p_payload->>'entry_condition_type', ''), 'none');
  v_status text := coalesce(nullif(p_payload->>'status', ''), 'available');
  v_order int;
begin
  select * into p from public.counselor_paths where id = p_path_id and psychologist_user_id = v_uid;
  if p.id is null then raise exception 'مسیر یافت نشد' using errcode = 'P0002'; end if;
  if not public.counselor_has_scope(p.relationship_id, 'paths') then raise exception 'دسترسی طراحی مسیر مجاز نیست' using errcode = '42501'; end if;
  if char_length(v_title) < 2 or char_length(v_title) > 180 then raise exception 'عنوان مرحله باید بین ۲ تا ۱۸۰ کاراکتر باشد' using errcode = '22023'; end if;
  if v_cond not in ('none','previous_step_completed','required_exercises_completed','counselor_approval','date_reached') then
    raise exception 'شرط ورود نامعتبر است' using errcode = '22023';
  end if;

  if p_step_id is null then
    select coalesce(max(step_order), 0) + 1 into v_order from public.counselor_path_steps where path_id = p.id and status <> 'archived';
    insert into public.counselor_path_steps (
      path_id, step_order, title, description, goal, entry_condition_type, entry_condition_note, unlock_date, status, unlocked_at
    ) values (
      p.id, coalesce(nullif(p_payload->>'step_order', '')::int, v_order), v_title,
      nullif(pg_catalog.btrim(coalesce(p_payload->>'description', '')), ''),
      nullif(pg_catalog.btrim(coalesce(p_payload->>'goal', '')), ''),
      v_cond,
      nullif(pg_catalog.btrim(coalesce(p_payload->>'entry_condition_note', '')), ''),
      nullif(p_payload->>'unlock_date', '')::date,
      case when v_cond = 'none' then 'available' else 'locked' end,
      case when v_cond = 'none' then now() else null end
    ) returning id into v_id;

    if p.active_step_id is null then
      update public.counselor_paths set active_step_id = v_id, updated_at = now() where id = p.id;
      update public.counselor_path_steps set status = 'active', unlocked_at = now() where id = v_id;
    end if;

    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'step_added', 'افزودن مرحله‌ی «' || v_title || '»');
  else
    if v_status not in ('locked','available','active','completed','archived') then raise exception 'وضعیت مرحله نامعتبر است' using errcode = '22023'; end if;
    update public.counselor_path_steps
       set title = v_title,
           description = nullif(pg_catalog.btrim(coalesce(p_payload->>'description', '')), ''),
           goal = nullif(pg_catalog.btrim(coalesce(p_payload->>'goal', '')), ''),
           entry_condition_type = v_cond,
           entry_condition_note = nullif(pg_catalog.btrim(coalesce(p_payload->>'entry_condition_note', '')), ''),
           unlock_date = nullif(p_payload->>'unlock_date', '')::date,
           status = v_status,
           unlocked_at = case when v_status in ('available','active','completed') then coalesce(unlocked_at, now()) else unlocked_at end,
           completed_at = case when v_status = 'completed' then coalesce(completed_at, now()) else null end,
           updated_at = now()
     where id = p_step_id and path_id = p.id
     returning id into v_id;
    if v_id is null then raise exception 'مرحله یافت نشد' using errcode = 'P0002'; end if;

    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'step_updated', 'ویرایش مرحله‌ی «' || v_title || '»');
  end if;

  perform public.recompute_counselor_path_steps(p.id);
  update public.counselor_paths set updated_at = now() where id = p.id;
  return v_id;
end $$;

create or replace function public.pro_reorder_path_steps(p_path_id uuid, p_step_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.counselor_paths; i int; sid uuid;
begin
  select * into p from public.counselor_paths where id = p_path_id and psychologist_user_id = v_uid;
  if p.id is null or not public.counselor_has_scope(p.relationship_id, 'paths') then
    raise exception 'دسترسی مجاز نیست' using errcode = '42501';
  end if;
  i := 0;
  foreach sid in array coalesce(p_step_ids, '{}'::uuid[]) loop
    i := i + 1;
    update public.counselor_path_steps set step_order = i, updated_at = now() where id = sid and path_id = p.id;
  end loop;
  insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
  values (p.id, v_uid, 'psychologist', 'steps_reordered', 'تغییر ترتیب مراحل مسیر');
  perform public.recompute_counselor_path_steps(p.id);
end $$;

-- حذف امن مرحله: اگر سابقه/پاسخ دارد یا مسیر غیرپیش‌نویس است، بایگانی می‌شود تا سابقه از بین نرود
create or replace function public.pro_archive_or_delete_step(p_step_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  st public.counselor_path_steps;
  p public.counselor_paths;
  has_subs boolean;
begin
  select * into st from public.counselor_path_steps where id = p_step_id;
  if st.id is null then raise exception 'مرحله یافت نشد' using errcode = 'P0002'; end if;
  select * into p from public.counselor_paths where id = st.path_id and psychologist_user_id = v_uid;
  if p.id is null or not public.counselor_has_scope(p.relationship_id, 'paths') then
    raise exception 'دسترسی مجاز نیست' using errcode = '42501';
  end if;

  select exists (
    select 1 from public.counselor_exercise_submissions sub
    join public.counselor_path_exercises e on e.id = sub.exercise_id
    where e.step_id = st.id
  ) into has_subs;

  if p.status = 'draft' and not has_subs then
    delete from public.counselor_path_steps where id = st.id;
    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'step_deleted', 'حذف مرحله‌ی پیش‌نویس «' || st.title || '»');
    return 'deleted';
  else
    update public.counselor_path_steps set status = 'archived', archived_at = now(), updated_at = now() where id = st.id;
    update public.counselor_path_exercises set status = 'archived', archived_at = now(), updated_at = now() where step_id = st.id and status <> 'archived';
    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'step_archived', 'بایگانی مرحله‌ی «' || st.title || '» با حفظ سوابق');
    return 'archived';
  end if;
end $$;

create or replace function public.pro_save_path_exercise(p_step_id uuid, p_exercise_id uuid default null, p_payload jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  st public.counselor_path_steps;
  p public.counselor_paths;
  v_id uuid;
  v_title text := pg_catalog.btrim(coalesce(p_payload->>'title', ''));
  v_instr text := pg_catalog.btrim(coalesce(p_payload->>'instructions', ''));
  v_type text := coalesce(nullif(p_payload->>'exercise_type', ''), 'reflection');
  v_rec text := coalesce(nullif(p_payload->>'recurrence', ''), 'none');
  v_status text := coalesce(nullif(p_payload->>'status', ''), 'pending');
  v_att_url text := nullif(pg_catalog.btrim(coalesce(p_payload->>'attachment_url', '')), '');
  v_cnt jsonb := coalesce(p_payload->'content', '{}'::jsonb);
  v_order int;
begin
  select * into st from public.counselor_path_steps where id = p_step_id;
  if st.id is null then raise exception 'مرحله یافت نشد' using errcode = 'P0002'; end if;
  select * into p from public.counselor_paths where id = st.path_id and psychologist_user_id = v_uid;
  if p.id is null or not public.counselor_has_scope(p.relationship_id, 'paths') then
    raise exception 'دسترسی مجاز نیست' using errcode = '42501';
  end if;
  if char_length(v_title) < 2 or char_length(v_title) > 180 then raise exception 'عنوان تمرین نامعتبر است' using errcode = '22023'; end if;
  if char_length(v_instr) < 2 then raise exception 'دستورالعمل انجام تمرین را بنویسید' using errcode = '22023'; end if;
  if v_type not in ('reflection','checklist','rating','practice','reading') then raise exception 'نوع تمرین نامعتبر است' using errcode = '22023'; end if;
  if v_rec not in ('none','daily','weekly') then raise exception 'الگوی تکرار نامعتبر است' using errcode = '22023'; end if;
  if v_att_url is not null and v_att_url !~* '^(https://|/)' then
    raise exception 'آدرس فایل یا لینک آموزشی باید با https:// یا / شروع شود' using errcode = '22023';
  end if;

  if p_exercise_id is null then
    select coalesce(max(sort_order), -1) + 1 into v_order from public.counselor_path_exercises where step_id = st.id;
    insert into public.counselor_path_exercises (
      path_id, step_id, template_exercise_id, title, description, instructions, exercise_type, content,
      duration_minutes, start_date, due_date, recurrence, attachment_title, attachment_url,
      library_item_type, library_item_slug, counselor_note, is_required, status, sort_order
    ) values (
      p.id, st.id, nullif(p_payload->>'template_exercise_id', '')::uuid, v_title,
      nullif(pg_catalog.btrim(coalesce(p_payload->>'description', '')), ''),
      v_instr, v_type, v_cnt,
      nullif(p_payload->>'duration_minutes', '')::int,
      nullif(p_payload->>'start_date', '')::date,
      nullif(p_payload->>'due_date', '')::date,
      v_rec,
      nullif(pg_catalog.btrim(coalesce(p_payload->>'attachment_title', '')), ''),
      v_att_url,
      nullif(p_payload->>'library_item_type', ''),
      nullif(pg_catalog.btrim(coalesce(p_payload->>'library_item_slug', '')), ''),
      nullif(pg_catalog.btrim(coalesce(p_payload->>'counselor_note', '')), ''),
      coalesce((p_payload->>'is_required')::boolean, true),
      case when v_status in ('pending','in_progress','completed','needs_revision','skipped') then v_status else 'pending' end,
      v_order
    ) returning id into v_id;

    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'exercise_added', 'افزودن تمرین «' || v_title || '» به مرحله‌ی «' || st.title || '»');
  else
    if v_status not in ('pending','in_progress','completed','needs_revision','skipped','archived') then
      raise exception 'وضعیت تمرین نامعتبر است' using errcode = '22023';
    end if;
    update public.counselor_path_exercises
       set title = v_title,
           description = nullif(pg_catalog.btrim(coalesce(p_payload->>'description', '')), ''),
           instructions = v_instr,
           exercise_type = v_type,
           content = v_cnt,
           duration_minutes = nullif(p_payload->>'duration_minutes', '')::int,
           start_date = nullif(p_payload->>'start_date', '')::date,
           due_date = nullif(p_payload->>'due_date', '')::date,
           recurrence = v_rec,
           attachment_title = nullif(pg_catalog.btrim(coalesce(p_payload->>'attachment_title', '')), ''),
           attachment_url = v_att_url,
           library_item_type = nullif(p_payload->>'library_item_type', ''),
           library_item_slug = nullif(pg_catalog.btrim(coalesce(p_payload->>'library_item_slug', '')), ''),
           counselor_note = nullif(pg_catalog.btrim(coalesce(p_payload->>'counselor_note', '')), ''),
           is_required = coalesce((p_payload->>'is_required')::boolean, is_required),
           status = v_status,
           updated_at = now()
     where id = p_exercise_id and step_id = st.id
     returning id into v_id;
    if v_id is null then raise exception 'تمرین یافت نشد' using errcode = 'P0002'; end if;

    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'exercise_updated', 'ویرایش تمرین «' || v_title || '»');
  end if;

  update public.counselor_paths set updated_at = now() where id = p.id;
  update public.psychologist_clients set last_interaction_at = now() where id = p.relationship_id;
  return v_id;
end $$;

create or replace function public.pro_reorder_path_exercises(p_step_id uuid, p_exercise_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); st public.counselor_path_steps; p public.counselor_paths; i int := 0; eid uuid;
begin
  select * into st from public.counselor_path_steps where id = p_step_id;
  if st.id is null then raise exception 'مرحله یافت نشد' using errcode = 'P0002'; end if;
  select * into p from public.counselor_paths where id = st.path_id and psychologist_user_id = v_uid;
  if p.id is null or not public.counselor_has_scope(p.relationship_id, 'paths') then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  foreach eid in array coalesce(p_exercise_ids, '{}'::uuid[]) loop
    i := i + 1;
    update public.counselor_path_exercises set sort_order = i, updated_at = now() where id = eid and step_id = st.id;
  end loop;
  insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
  values (p.id, v_uid, 'psychologist', 'exercises_reordered', 'تغییر ترتیب تمرین‌های مرحله‌ی «' || st.title || '»');
end $$;

create or replace function public.pro_archive_or_delete_exercise(p_exercise_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); ex public.counselor_path_exercises; p public.counselor_paths; has_subs boolean;
begin
  select * into ex from public.counselor_path_exercises where id = p_exercise_id;
  if ex.id is null then raise exception 'تمرین یافت نشد' using errcode = 'P0002'; end if;
  select * into p from public.counselor_paths where id = ex.path_id and psychologist_user_id = v_uid;
  if p.id is null or not public.counselor_has_scope(p.relationship_id, 'paths') then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;

  select exists (select 1 from public.counselor_exercise_submissions where exercise_id = ex.id) into has_subs;
  if p.status = 'draft' and not has_subs then
    delete from public.counselor_path_exercises where id = ex.id;
    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'exercise_deleted', 'حذف تمرین «' || ex.title || '»');
    return 'deleted';
  else
    update public.counselor_path_exercises set status = 'archived', archived_at = now(), updated_at = now() where id = ex.id;
    insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
    values (p.id, v_uid, 'psychologist', 'exercise_archived', 'بایگانی تمرین «' || ex.title || '» با حفظ گزارش‌ها');
    return 'archived';
  end if;
end $$;

create or replace function public.pro_review_exercise_submission(
  p_exercise_id uuid,
  p_submission_id uuid default null,
  p_feedback text default '',
  p_new_status text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  ex public.counselor_path_exercises;
  p public.counselor_paths;
  fb text := pg_catalog.btrim(coalesce(p_feedback, ''));
begin
  select * into ex from public.counselor_path_exercises where id = p_exercise_id;
  if ex.id is null then raise exception 'تمرین یافت نشد' using errcode = 'P0002'; end if;
  select * into p from public.counselor_paths where id = ex.path_id and psychologist_user_id = v_uid;
  if p.id is null or not public.counselor_has_scope(p.relationship_id, 'paths') then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  if char_length(fb) < 1 then raise exception 'متن بازخورد مشاور را بنویسید' using errcode = '22023'; end if;
  if p_new_status is not null and p_new_status not in ('pending','in_progress','completed','needs_revision','skipped') then
    raise exception 'وضعیت جدید نامعتبر است' using errcode = '22023';
  end if;

  update public.counselor_path_exercises
     set counselor_feedback = fb,
         counselor_feedback_at = now(),
         status = coalesce(p_new_status, status),
         updated_at = now()
   where id = ex.id;

  if p_submission_id is not null then
    update public.counselor_exercise_submissions
       set counselor_feedback = fb,
           counselor_feedback_at = now(),
           counselor_feedback_by = v_uid,
           status = case when p_new_status in ('in_progress','completed','needs_revision','skipped') then p_new_status else status end,
           updated_at = now()
     where id = p_submission_id and exercise_id = ex.id;
  end if;

  insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
  values (p.id, v_uid, 'psychologist', 'counselor_feedback', 'ثبت بازخورد مشاور برای تمرین «' || ex.title || '»');
  perform public.recompute_counselor_path_steps(p.id);
  update public.psychologist_clients set last_interaction_at = now() where id = p.relationship_id;
end $$;

create or replace function public.pro_path_detail(p_path_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.counselor_paths;
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into p from public.counselor_paths where id = p_path_id and psychologist_user_id = v_uid;
  if p.id is null or not public.counselor_can_read_history(p.relationship_id) then
    raise exception 'مسیر یافت نشد یا مجوز دسترسی ندارید' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'path', jsonb_build_object(
      'id', p.id, 'relationship_id', p.relationship_id, 'title', p.title, 'description', p.description, 'goal', p.goal,
      'planned_steps_count', p.planned_steps_count, 'active_step_id', p.active_step_id, 'status', p.status,
      'started_at', p.started_at, 'paused_at', p.paused_at, 'completed_at', p.completed_at, 'updated_at', p.updated_at,
      'metrics', public.counselor_path_metrics(p.id)
    ),
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'step_order', s.step_order, 'title', s.title, 'description', s.description, 'goal', s.goal,
        'entry_condition_type', s.entry_condition_type, 'entry_condition_note', s.entry_condition_note,
        'unlock_date', s.unlock_date, 'status', s.status, 'unlocked_at', s.unlocked_at, 'completed_at', s.completed_at,
        'exercises', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', e.id, 'template_exercise_id', e.template_exercise_id, 'title', e.title, 'description', e.description,
            'instructions', e.instructions, 'exercise_type', e.exercise_type, 'content', e.content,
            'duration_minutes', e.duration_minutes, 'start_date', e.start_date, 'due_date', e.due_date, 'recurrence', e.recurrence,
            'attachment_title', e.attachment_title, 'attachment_url', e.attachment_url,
            'library_item_type', e.library_item_type, 'library_item_slug', e.library_item_slug,
            'counselor_note', e.counselor_note, 'counselor_feedback', e.counselor_feedback, 'counselor_feedback_at', e.counselor_feedback_at,
            'is_required', e.is_required, 'status', e.status, 'sort_order', e.sort_order,
            'submissions', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', sub.id, 'submission_date', sub.submission_date, 'status', sub.status, 'response', sub.response,
                'client_feedback', sub.client_feedback, 'counselor_feedback', sub.counselor_feedback,
                'counselor_feedback_at', sub.counselor_feedback_at, 'created_at', sub.created_at
              ) order by sub.created_at desc)
              from public.counselor_exercise_submissions sub where sub.exercise_id = e.id
            ), '[]'::jsonb)
          ) order by e.sort_order, e.created_at)
          from public.counselor_path_exercises e where e.step_id = s.id and e.status <> 'archived'
        ), '[]'::jsonb)
      ) order by s.step_order, s.created_at)
      from public.counselor_path_steps s where s.path_id = p.id and s.status <> 'archived'
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ev.id, 'actor_kind', ev.actor_kind, 'event_type', ev.event_type, 'summary', ev.summary, 'created_at', ev.created_at
      ) order by ev.created_at desc)
      from (select * from public.counselor_path_events where path_id = p.id order by created_at desc limit 40) ev
    ), '[]'::jsonb)
  );
end $$;

-- ═══════════════ ۱۵) RPCهای تقویم، نوبت‌دهی، یادآوری و گفت‌وگو ═══════════════

create or replace function public.pro_manage_availability(
  p_action text,
  p_id uuid default null,
  p_payload jsonb default '{}'::jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_pid uuid := public.current_psychologist_id();
  v_row public.counselor_availability;
begin
  if v_pid is null then raise exception 'فقط روان‌شناسان تأییدشده دسترسی دارند' using errcode = '42501'; end if;
  if p_action = 'list' then
    return coalesce((
      select jsonb_agg(to_jsonb(a) order by coalesce(a.specific_date::text, lpad(a.weekday::text, 2, '0')), a.start_time)
      from public.counselor_availability a where a.psychologist_user_id = v_uid
    ), '[]'::jsonb);
  elsif p_action = 'save' then
    if p_id is null then
      insert into public.counselor_availability (
        psychologist_user_id, psychologist_id, weekday, specific_date, start_time, end_time,
        slot_minutes, session_mode, location_note, is_blocked, is_active
      ) values (
        v_uid, v_pid,
        nullif(p_payload->>'weekday', '')::smallint,
        nullif(p_payload->>'specific_date', '')::date,
        (p_payload->>'start_time')::time,
        (p_payload->>'end_time')::time,
        coalesce(nullif(p_payload->>'slot_minutes', '')::int, 50),
        coalesce(nullif(p_payload->>'session_mode', ''), 'online'),
        nullif(pg_catalog.btrim(coalesce(p_payload->>'location_note', '')), ''),
        coalesce((p_payload->>'is_blocked')::boolean, false),
        coalesce((p_payload->>'is_active')::boolean, true)
      ) returning * into v_row;
    else
      update public.counselor_availability
         set weekday = nullif(p_payload->>'weekday', '')::smallint,
             specific_date = nullif(p_payload->>'specific_date', '')::date,
             start_time = coalesce(nullif(p_payload->>'start_time', '')::time, start_time),
             end_time = coalesce(nullif(p_payload->>'end_time', '')::time, end_time),
             slot_minutes = coalesce(nullif(p_payload->>'slot_minutes', '')::int, slot_minutes),
             session_mode = coalesce(nullif(p_payload->>'session_mode', ''), session_mode),
             location_note = nullif(pg_catalog.btrim(coalesce(p_payload->>'location_note', '')), ''),
             is_blocked = coalesce((p_payload->>'is_blocked')::boolean, is_blocked),
             is_active = coalesce((p_payload->>'is_active')::boolean, is_active)
       where id = p_id and psychologist_user_id = v_uid
       returning * into v_row;
      if v_row.id is null then raise exception 'بازه یافت نشد' using errcode = 'P0002'; end if;
    end if;
    return to_jsonb(v_row);
  elsif p_action = 'delete' then
    delete from public.counselor_availability where id = p_id and psychologist_user_id = v_uid;
    return jsonb_build_object('deleted', true);
  end if;
  raise exception 'عملیات نامعتبر است' using errcode = '22023';
end $$;

create or replace function public.pro_list_sessions(p_relationship_id uuid default null, p_status text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'relationship_id', s.relationship_id,
      'client_name', case when r.status in ('active','archived') and c.id is not null and c.scope_view_profile then coalesce(nullif(pr.full_name,''), r.display_label) else r.display_label end,
      'title', s.title, 'session_mode', s.session_mode, 'scheduled_at', s.scheduled_at, 'duration_minutes', s.duration_minutes,
      'status', s.status, 'meeting_url', s.meeting_url, 'location_note', s.location_note,
      'client_note', s.client_note, 'counselor_note', s.counselor_note, 'cancel_reason', s.cancel_reason,
      'requested_by', s.requested_by, 'reminder_sent_at', s.reminder_sent_at, 'created_at', s.created_at
    ) order by s.scheduled_at desc)
    from public.counselor_sessions s
    join public.psychologist_clients r on r.id = s.relationship_id
    left join public.client_consents c on c.relationship_id = r.id and c.status = 'granted' and c.revoked_at is null
    left join public.profiles pr on pr.id = r.client_user_id
    where s.psychologist_user_id = v_uid
      and (p_relationship_id is null or s.relationship_id = p_relationship_id)
      and (p_status = '' or s.status = p_status)
  ), '[]'::jsonb);
end $$;

create or replace function public.pro_create_session(
  p_relationship_id uuid,
  p_scheduled_at timestamptz,
  p_duration_minutes int default 50,
  p_mode text default 'online',
  p_title text default 'جلسه‌ی مشاوره',
  p_meeting_url text default null,
  p_location_note text default null,
  p_counselor_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  v_id uuid;
  v_url text := nullif(pg_catalog.btrim(coalesce(p_meeting_url, '')), '');
begin
  if not public.counselor_has_scope(p_relationship_id, 'sessions') then
    raise exception 'اجازه‌ی مدیریت جلسات برای این مراجع وجود ندارد' using errcode = '42501';
  end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and psychologist_user_id = v_uid;
  if rel.client_user_id is null then raise exception 'مراجع هنوز دعوت را نپذیرفته است' using errcode = '23514'; end if;
  if v_url is not null and v_url !~* '^https://' then
    raise exception 'لینک جلسه آنلاین باید آدرس معتبر https:// باشد' using errcode = '22023';
  end if;

  insert into public.counselor_sessions (
    relationship_id, psychologist_user_id, client_user_id, center_id, title, session_mode,
    scheduled_at, duration_minutes, status, meeting_url, location_note, counselor_note, requested_by
  ) values (
    rel.id, v_uid, rel.client_user_id, rel.center_id, coalesce(nullif(pg_catalog.btrim(p_title), ''), 'جلسه‌ی مشاوره'),
    p_mode, p_scheduled_at, coalesce(p_duration_minutes, 50), 'confirmed',
    v_url, nullif(pg_catalog.btrim(coalesce(p_location_note, '')), ''), nullif(pg_catalog.btrim(coalesce(p_counselor_note, '')), ''),
    'psychologist'
  ) returning id into v_id;

  update public.psychologist_clients set last_interaction_at = now() where id = rel.id;
  return v_id;
end $$;

create or replace function public.pro_update_session(
  p_session_id uuid,
  p_action text,
  p_scheduled_at timestamptz default null,
  p_meeting_url text default null,
  p_location_note text default null,
  p_counselor_note text default null,
  p_reason text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  s public.counselor_sessions;
  v_url text := nullif(pg_catalog.btrim(coalesce(p_meeting_url, '')), '');
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into s from public.counselor_sessions where id = p_session_id and psychologist_user_id = v_uid for update;
  if s.id is null then raise exception 'جلسه یافت نشد' using errcode = 'P0002'; end if;
  if v_url is not null and v_url !~* '^https://' then
    raise exception 'لینک جلسه آنلاین باید آدرس معتبر https:// باشد' using errcode = '22023';
  end if;

  if p_action in ('confirm','reschedule','complete','no_show','update_details') and not public.counselor_has_scope(s.relationship_id, 'sessions') then
    raise exception 'ارتباط یا مجوز جلسات برای این مراجع فعال نیست' using errcode = '42501';
  end if;

  if p_action = 'confirm' then
    update public.counselor_sessions set status = 'confirmed', meeting_url = coalesce(v_url, meeting_url), location_note = coalesce(nullif(pg_catalog.btrim(p_location_note), ''), location_note), counselor_note = coalesce(nullif(pg_catalog.btrim(p_counselor_note), ''), counselor_note), updated_at = now() where id = s.id;
  elsif p_action = 'reject' then
    update public.counselor_sessions set status = 'rejected', cancel_reason = nullif(pg_catalog.btrim(p_reason), ''), cancelled_by = v_uid, updated_at = now() where id = s.id;
  elsif p_action = 'reschedule' then
    if p_scheduled_at is null then raise exception 'زمان جدید الزامی است' using errcode = '22023'; end if;
    update public.counselor_sessions set scheduled_at = p_scheduled_at, status = 'confirmed', counselor_note = coalesce(nullif(pg_catalog.btrim(p_counselor_note), ''), counselor_note), updated_at = now() where id = s.id;
  elsif p_action = 'cancel' then
    update public.counselor_sessions set status = 'cancelled', cancel_reason = nullif(pg_catalog.btrim(p_reason), ''), cancelled_by = v_uid, updated_at = now() where id = s.id;
  elsif p_action = 'complete' then
    update public.counselor_sessions set status = 'completed', counselor_note = coalesce(nullif(pg_catalog.btrim(p_counselor_note), ''), counselor_note), updated_at = now() where id = s.id;
  elsif p_action = 'no_show' then
    update public.counselor_sessions set status = 'no_show', counselor_note = coalesce(nullif(pg_catalog.btrim(p_counselor_note), ''), counselor_note), updated_at = now() where id = s.id;
  elsif p_action = 'update_details' then
    update public.counselor_sessions set meeting_url = v_url, location_note = nullif(pg_catalog.btrim(coalesce(p_location_note, '')), ''), counselor_note = nullif(pg_catalog.btrim(coalesce(p_counselor_note, '')), ''), updated_at = now() where id = s.id;
  else
    raise exception 'عملیات نامعتبر است' using errcode = '22023';
  end if;
  update public.psychologist_clients set last_interaction_at = now() where id = s.relationship_id;
end $$;

create or replace function public.pro_send_session_reminder(p_session_id uuid, p_message text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  s public.counselor_sessions;
  v_id uuid;
  v_msg text;
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into s from public.counselor_sessions where id = p_session_id and psychologist_user_id = v_uid;
  if s.id is null then raise exception 'جلسه یافت نشد' using errcode = 'P0002'; end if;
  if not public.counselor_has_scope(s.relationship_id, 'sessions') then
    raise exception 'ارتباط یا مجوز جلسات فعال نیست' using errcode = '42501';
  end if;
  v_msg := coalesce(nullif(pg_catalog.btrim(p_message), ''), 'یادآوری جلسه‌ی «' || s.title || '»');
  insert into public.counselor_session_reminders (session_id, relationship_id, psychologist_user_id, client_user_id, message)
  values (s.id, s.relationship_id, v_uid, s.client_user_id, pg_catalog.left(v_msg, 500))
  returning id into v_id;
  update public.counselor_sessions set reminder_sent_at = now(), updated_at = now() where id = s.id;
  return v_id;
end $$;

-- گفت‌وگوی دوطرفه (مشاور و مراجع)
create or replace function public.send_counselor_message(p_relationship_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  c public.client_consents;
  v_kind text;
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if not public.pro_account_ok() then raise exception 'حساب فعال و تأییدشده لازم است' using errcode = '42501'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 5000 then raise exception 'متن پیام باید بین ۱ تا ۵۰۰۰ کاراکتر باشد' using errcode = '22023'; end if;

  select * into rel from public.psychologist_clients where id = p_relationship_id;
  if rel.id is null or rel.status <> 'active' then raise exception 'ارتباط مشاور و مراجع فعال نیست' using errcode = '42501'; end if;
  select * into c from public.client_consents where relationship_id = rel.id and status = 'granted' and revoked_at is null;
  if c.id is null or not c.scope_messaging then raise exception 'مجوز ارسال پیام در این ارتباط فعال نیست' using errcode = '42501'; end if;

  if rel.psychologist_user_id = v_uid and public.is_verified_psychologist() then
    v_kind := 'psychologist';
  elsif rel.client_user_id = v_uid and public.is_active_client_user() then
    v_kind := 'client';
  else
    raise exception 'دسترسی به این گفت‌وگو مجاز نیست' using errcode = '42501';
  end if;

  insert into public.counselor_messages (relationship_id, psychologist_user_id, client_user_id, sender_user_id, sender_kind, body)
  values (rel.id, rel.psychologist_user_id, rel.client_user_id, v_uid, v_kind, v_body)
  returning id into v_id;

  update public.psychologist_clients set last_interaction_at = now() where id = rel.id;
  return v_id;
end $$;

create or replace function public.mark_counselor_messages_read(p_relationship_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); rel public.psychologist_clients;
begin
  if not public.pro_account_ok() then return; end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id;
  if rel.id is null then return; end if;
  if (rel.psychologist_user_id = v_uid and public.counselor_can_read_history(rel.id)) or rel.client_user_id = v_uid then
    update public.counselor_messages set read_at = now()
     where relationship_id = rel.id and sender_user_id <> v_uid and read_at is null;
  end if;
end $$;

-- ═══════════════ ۱۶) RPCهای پنل مراجع (کاربر عادی) ═══════════════

create or replace function public.client_care_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_phone text;
begin
  if not public.is_active_client_user() then
    raise exception 'فقط کاربران عادی فعال دسترسی دارند' using errcode = '42501';
  end if;
  select pg_catalog.lower(coalesce(email, '')), phone into v_email, v_phone from public.profiles where id = v_uid;

  return jsonb_build_object(
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'invite_code', r.invite_code, 'psychologist_id', py.id, 'counselor_name', py.display_name, 'counselor_title', py.title,
        'counselor_avatar', py.avatar_url, 'invite_message', r.invite_message, 'requested_scopes', r.requested_scopes,
        'created_at', r.created_at
      ) order by r.created_at desc)
      from public.psychologist_clients r
      join public.psychologists py on py.id = r.psychologist_id
      where r.status = 'invited'
        and (
          r.client_user_id = v_uid
          or (r.client_user_id is null and r.invite_identifier is not null and (
            (v_email <> '' and pg_catalog.lower(r.invite_identifier) = v_email)
            or (v_phone is not null and r.invite_identifier = v_phone)
          ))
        )
    ), '[]'::jsonb),
    'relationships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'status', r.status, 'psychologist_id', py.id, 'counselor_name', py.display_name,
        'counselor_title', py.title, 'counselor_avatar', py.avatar_url, 'specialties', py.specialties,
        'connected_at', r.connected_at, 'disconnected_at', r.disconnected_at, 'created_at', r.created_at,
        'consent', case when c.id is not null then jsonb_build_object(
          'id', c.id, 'granted_at', c.granted_at,
          'scopes', jsonb_build_object(
            'view_profile', c.scope_view_profile, 'view_tests', c.scope_view_tests, 'assign_tests', c.scope_assign_tests,
            'manage_paths', c.scope_manage_paths, 'messaging', c.scope_messaging, 'sessions', c.scope_sessions, 'ai_summary', c.scope_ai_summary
          )
        ) else null end,
        'unread_messages', (select count(*) from public.counselor_messages m where m.relationship_id = r.id and m.sender_user_id <> v_uid and m.read_at is null)
      ) order by (r.status = 'active') desc, r.updated_at desc)
      from public.psychologist_clients r
      join public.psychologists py on py.id = r.psychologist_id
      left join public.client_consents c on c.relationship_id = r.id and c.status = 'granted' and c.revoked_at is null
      where r.client_user_id = v_uid and r.status in ('active','archived','requested_by_client','disconnected','revoked')
    ), '[]'::jsonb),
    'paths', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cp.id, 'relationship_id', cp.relationship_id, 'counselor_name', py.display_name,
        'title', cp.title, 'description', cp.description, 'goal', cp.goal, 'status', cp.status,
        'active_step_id', cp.active_step_id, 'started_at', cp.started_at, 'completed_at', cp.completed_at,
        'updated_at', cp.updated_at, 'metrics', public.counselor_path_metrics(cp.id)
      ) order by (cp.status = 'active') desc, cp.updated_at desc)
      from public.counselor_paths cp
      join public.psychologist_clients r on r.id = cp.relationship_id
      join public.psychologists py on py.id = r.psychologist_id
      where cp.client_user_id = v_uid and cp.status in ('active','paused','completed')
    ), '[]'::jsonb),
    'assigned_tests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'relationship_id', a.relationship_id, 'counselor_name', py.display_name,
        'test_id', t.id, 'slug', t.slug, 'title', t.title_fa, 'duration_minutes', t.duration_minutes,
        'note_for_client', a.note_for_client, 'due_date', a.due_date, 'status', a.status,
        'attempt_id', a.attempt_id, 'assigned_at', a.assigned_at, 'completed_at', a.completed_at
      ) order by (a.status in ('assigned','started')) desc, a.assigned_at desc)
      from public.counselor_test_assignments a
      join public.tests t on t.id = a.test_id
      join public.psychologist_clients r on r.id = a.relationship_id
      join public.psychologists py on py.id = r.psychologist_id
      where a.client_user_id = v_uid and a.status <> 'cancelled'
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'relationship_id', s.relationship_id, 'counselor_name', py.display_name,
        'title', s.title, 'session_mode', s.session_mode, 'scheduled_at', s.scheduled_at,
        'duration_minutes', s.duration_minutes, 'status', s.status, 'meeting_url', s.meeting_url,
        'location_note', s.location_note, 'client_note', s.client_note, 'cancel_reason', s.cancel_reason,
        'reminder_sent_at', s.reminder_sent_at
      ) order by s.scheduled_at desc)
      from public.counselor_sessions s
      join public.psychologist_clients r on r.id = s.relationship_id
      join public.psychologists py on py.id = r.psychologist_id
      where s.client_user_id = v_uid
    ), '[]'::jsonb),
    'reminders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rm.id, 'session_id', rm.session_id, 'message', rm.message, 'created_at', rm.created_at, 'read_at', rm.read_at
      ) order by rm.created_at desc)
      from public.counselor_session_reminders rm where rm.client_user_id = v_uid and rm.read_at is null
    ), '[]'::jsonb),
    'access_logs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'counselor_name', py.display_name, 'action', l.action, 'resource_type', l.resource_type, 'created_at', l.created_at
      ) order by l.created_at desc)
      from (select * from public.counselor_access_logs where client_user_id = v_uid order by created_at desc limit 25) l
      left join public.psychologist_clients r on r.id = l.relationship_id
      left join public.psychologists py on py.id = r.psychologist_id
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.client_respond_invitation(
  p_relationship_id uuid default null,
  p_invite_code text default null,
  p_accept boolean default true,
  p_scopes jsonb default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  existing_rel public.psychologist_clients;
  sc jsonb;
  v_code text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_invite_code, '')));
begin
  if not public.is_active_client_user() then raise exception 'فقط کاربران عادی فعال دسترسی دارند' using errcode = '42501'; end if;

  if p_relationship_id is not null then
    select * into rel from public.psychologist_clients where id = p_relationship_id and status = 'invited' for update;
    if rel.id is not null and rel.client_user_id is null then
      if not exists (
        select 1 from public.profiles pr where pr.id = v_uid
          and ((rel.invite_identifier is not null and pg_catalog.lower(rel.invite_identifier) = pg_catalog.lower(coalesce(pr.email, '')))
            or (rel.invite_identifier is not null and pr.phone is not null and rel.invite_identifier = pr.phone))
      ) then
        rel := null;
      end if;
    end if;
  elsif v_code <> '' then
    select * into rel from public.psychologist_clients where invite_code = v_code and status = 'invited' for update;
  end if;
  if rel.id is null or rel.status <> 'invited' then raise exception 'دعوت‌نامه‌ی معتبر یافت نشد یا منقضی شده است' using errcode = 'P0002'; end if;
  if rel.client_user_id is not null and rel.client_user_id <> v_uid then
    raise exception 'این دعوت‌نامه متعلق به حساب دیگری است' using errcode = '42501';
  end if;

  if not p_accept then
    update public.psychologist_clients set status = 'declined', client_user_id = v_uid, updated_at = now() where id = rel.id;
    return rel.id;
  end if;

  -- اگر قبلاً رابطه‌ی دیگری بین همین مراجع و مشاور بوده، تاریخچه تجمیع و روی آن فعال می‌شود
  if rel.client_user_id is null then
    select * into existing_rel from public.psychologist_clients
     where psychologist_user_id = rel.psychologist_user_id and client_user_id = v_uid and id <> rel.id;
    if existing_rel.id is not null then
      update public.psychologist_clients set status = 'declined', invite_code = null where id = rel.id;
      rel := existing_rel;
    else
      update public.psychologist_clients set client_user_id = v_uid where id = rel.id;
    end if;
  end if;

  sc := coalesce(p_scopes, rel.requested_scopes, '{}'::jsonb);
  update public.client_consents set status = 'revoked', revoked_at = now(), revoke_reason = 'جایگزینی با رضایت جدید'
   where relationship_id = rel.id and status = 'granted';
  insert into public.client_consents (
    relationship_id, client_user_id, psychologist_user_id, status,
    scope_view_profile, scope_view_tests, scope_assign_tests, scope_manage_paths, scope_messaging, scope_sessions, scope_ai_summary
  ) values (
    rel.id, v_uid, rel.psychologist_user_id, 'granted',
    coalesce((sc->>'view_profile')::boolean, true),
    coalesce((sc->>'view_tests')::boolean, false),
    coalesce((sc->>'assign_tests')::boolean, true),
    coalesce((sc->>'manage_paths')::boolean, true),
    coalesce((sc->>'messaging')::boolean, true),
    coalesce((sc->>'sessions')::boolean, true),
    coalesce((sc->>'ai_summary')::boolean, false)
  );
  update public.psychologist_clients
     set status = 'active', client_user_id = v_uid, invite_code = null,
         connected_at = coalesce(connected_at, now()), archived_at = null, disconnected_at = null,
         last_interaction_at = now(), updated_at = now()
   where id = rel.id;

  perform public.log_counselor_access(rel.id, rel.psychologist_user_id, v_uid, 'consent_granted', 'client_consents', rel.id::text);
  return rel.id;
end $$;

create or replace function public.client_request_counselor(p_psychologist_id uuid, p_message text default null, p_scopes jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  py public.psychologists;
  pr public.profiles;
  rel public.psychologist_clients;
  v_scopes jsonb;
begin
  if not public.is_active_client_user() then raise exception 'فقط کاربران عادی فعال دسترسی دارند' using errcode = '42501'; end if;
  select * into py from public.psychologists where id = p_psychologist_id and verification_status = 'verified' and is_active = true and user_id is not null;
  if py.id is null then raise exception 'متخصص انتخاب‌شده قابل دریافت درخواست نیست' using errcode = 'P0002'; end if;
  select * into pr from public.profiles where id = v_uid;

  v_scopes := jsonb_build_object(
    'view_profile', coalesce((p_scopes->>'view_profile')::boolean, true),
    'view_tests', coalesce((p_scopes->>'view_tests')::boolean, true),
    'assign_tests', coalesce((p_scopes->>'assign_tests')::boolean, true),
    'manage_paths', coalesce((p_scopes->>'manage_paths')::boolean, true),
    'messaging', coalesce((p_scopes->>'messaging')::boolean, true),
    'sessions', coalesce((p_scopes->>'sessions')::boolean, true),
    'ai_summary', coalesce((p_scopes->>'ai_summary')::boolean, false)
  );

  select * into rel from public.psychologist_clients where psychologist_user_id = py.user_id and client_user_id = v_uid;
  if rel.id is not null then
    if rel.status = 'active' then raise exception 'شما هم‌اکنون به این مشاور متصل هستید' using errcode = '23505'; end if;
    update public.psychologist_clients
       set status = 'requested_by_client', initiated_by = 'client',
           invite_message = nullif(pg_catalog.btrim(coalesce(p_message, '')), ''),
           requested_scopes = v_scopes, updated_at = now()
     where id = rel.id returning * into rel;
  else
    insert into public.psychologist_clients (
      psychologist_id, psychologist_user_id, client_user_id, display_label,
      invite_message, initiated_by, status, requested_scopes
    ) values (
      py.id, py.user_id, v_uid, coalesce(nullif(pg_catalog.btrim(pr.full_name), ''), 'مراجع جدید'),
      nullif(pg_catalog.btrim(coalesce(p_message, '')), ''), 'client', 'requested_by_client', v_scopes
    ) returning * into rel;
  end if;
  return rel.id;
end $$;

create or replace function public.client_update_consent(p_relationship_id uuid, p_scopes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); rel public.psychologist_clients;
begin
  if not public.is_active_client_user() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and client_user_id = v_uid and status = 'active' for update;
  if rel.id is null then raise exception 'ارتباط فعال یافت نشد' using errcode = 'P0002'; end if;

  update public.client_consents set status = 'revoked', revoked_at = now(), revoke_reason = 'تغییر سطح دسترسی توسط مراجع'
   where relationship_id = rel.id and status = 'granted';
  insert into public.client_consents (
    relationship_id, client_user_id, psychologist_user_id, status,
    scope_view_profile, scope_view_tests, scope_assign_tests, scope_manage_paths, scope_messaging, scope_sessions, scope_ai_summary
  ) values (
    rel.id, v_uid, rel.psychologist_user_id, 'granted',
    coalesce((p_scopes->>'view_profile')::boolean, true),
    coalesce((p_scopes->>'view_tests')::boolean, false),
    coalesce((p_scopes->>'assign_tests')::boolean, true),
    coalesce((p_scopes->>'manage_paths')::boolean, true),
    coalesce((p_scopes->>'messaging')::boolean, true),
    coalesce((p_scopes->>'sessions')::boolean, true),
    coalesce((p_scopes->>'ai_summary')::boolean, false)
  );
  perform public.log_counselor_access(rel.id, rel.psychologist_user_id, v_uid, 'consent_updated', 'client_consents', rel.id::text);
end $$;

create or replace function public.client_revoke_consent(p_relationship_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); rel public.psychologist_clients;
begin
  if not public.is_active_client_user() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and client_user_id = v_uid for update;
  if rel.id is null then raise exception 'ارتباط یافت نشد' using errcode = 'P0002'; end if;

  update public.client_consents
     set status = 'revoked', revoked_at = now(), revoke_reason = coalesce(nullif(pg_catalog.btrim(p_reason), ''), 'لغو رضایت و قطع دسترسی توسط مراجع')
   where relationship_id = rel.id and status = 'granted';
  update public.psychologist_clients
     set status = 'revoked', disconnected_at = now(), disconnected_by = v_uid,
         disconnect_reason = nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''), updated_at = now()
   where id = rel.id;
  perform public.log_counselor_access(rel.id, rel.psychologist_user_id, v_uid, 'consent_revoked', 'client_consents', rel.id::text);
end $$;

create or replace function public.client_counselor_path_detail(p_path_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); p public.counselor_paths; py_name text;
begin
  if not public.is_active_client_user() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into p from public.counselor_paths where id = p_path_id and client_user_id = v_uid;
  if p.id is null or p.status = 'draft' then raise exception 'این مسیر در دسترس شما نیست' using errcode = '42501'; end if;
  perform public.recompute_counselor_path_steps(p.id);
  select py.display_name into py_name from public.psychologist_clients r join public.psychologists py on py.id = r.psychologist_id where r.id = p.relationship_id;

  return jsonb_build_object(
    'path', jsonb_build_object(
      'id', p.id, 'relationship_id', p.relationship_id, 'counselor_name', py_name, 'title', p.title,
      'description', p.description, 'goal', p.goal, 'active_step_id', p.active_step_id,
      'status', p.status, 'started_at', p.started_at, 'completed_at', p.completed_at,
      'metrics', public.counselor_path_metrics(p.id)
    ),
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'step_order', s.step_order, 'title', s.title, 'description', s.description, 'goal', s.goal,
        'entry_condition_type', s.entry_condition_type, 'entry_condition_note', s.entry_condition_note,
        'unlock_date', s.unlock_date, 'status', s.status,
        'exercises', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', e.id, 'title', e.title, 'description', e.description, 'instructions', e.instructions,
            'exercise_type', e.exercise_type, 'content', e.content, 'duration_minutes', e.duration_minutes,
            'start_date', e.start_date, 'due_date', e.due_date, 'recurrence', e.recurrence,
            'attachment_title', e.attachment_title, 'attachment_url', e.attachment_url,
            'library_item_type', e.library_item_type, 'library_item_slug', e.library_item_slug,
            'counselor_note', e.counselor_note, 'counselor_feedback', e.counselor_feedback, 'counselor_feedback_at', e.counselor_feedback_at,
            'is_required', e.is_required, 'status', e.status, 'sort_order', e.sort_order,
            'submissions', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', sub.id, 'submission_date', sub.submission_date, 'status', sub.status, 'response', sub.response,
                'client_feedback', sub.client_feedback, 'counselor_feedback', sub.counselor_feedback,
                'counselor_feedback_at', sub.counselor_feedback_at, 'created_at', sub.created_at
              ) order by sub.created_at desc)
              from public.counselor_exercise_submissions sub where sub.exercise_id = e.id
            ), '[]'::jsonb)
          ) order by e.sort_order, e.created_at)
          from public.counselor_path_exercises e where e.step_id = s.id and e.status <> 'archived'
        ), '[]'::jsonb)
      ) order by s.step_order, s.created_at)
      from public.counselor_path_steps s where s.path_id = p.id and s.status <> 'archived'
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.client_submit_exercise(
  p_exercise_id uuid,
  p_status text default 'completed',
  p_response jsonb default '{}'::jsonb,
  p_feedback text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  ex public.counselor_path_exercises;
  st public.counselor_path_steps;
  p public.counselor_paths;
  rel public.psychologist_clients;
  v_sub_id uuid;
  v_fb text := nullif(pg_catalog.btrim(coalesce(p_feedback, '')), '');
  v_status text := coalesce(nullif(p_status, ''), 'completed');
  req_left int;
begin
  if not public.is_active_client_user() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into ex from public.counselor_path_exercises where id = p_exercise_id and status <> 'archived' for update;
  if ex.id is null then raise exception 'تمرین یافت نشد' using errcode = 'P0002'; end if;
  select * into st from public.counselor_path_steps where id = ex.step_id;
  select * into p from public.counselor_paths where id = ex.path_id and client_user_id = v_uid for update;
  if p.id is null then raise exception 'شما به این تمرین دسترسی ندارید' using errcode = '42501'; end if;
  select * into rel from public.psychologist_clients where id = p.relationship_id;
  if rel.status <> 'active' or p.status <> 'active' then
    raise exception 'این مسیر یا ارتباط در حال حاضر فعال نیست' using errcode = '23514';
  end if;
  if st.status = 'locked' then
    raise exception 'این مرحله هنوز باز نشده است' using errcode = '23514';
  end if;
  if v_status not in ('in_progress','completed','skipped') then
    raise exception 'وضعیت ثبت‌شده مجاز نیست' using errcode = '22023';
  end if;
  if v_status = 'skipped' and ex.is_required then
    raise exception 'تمرین الزامی قابل رد کردن نیست' using errcode = '23514';
  end if;

  insert into public.counselor_exercise_submissions (
    exercise_id, path_id, relationship_id, client_user_id, status, response, client_feedback
  ) values (
    ex.id, p.id, rel.id, v_uid, v_status, coalesce(p_response, '{}'::jsonb), v_fb
  ) returning id into v_sub_id;

  update public.counselor_path_exercises set status = v_status, updated_at = now() where id = ex.id;

  -- اگر تمام تمرین‌های الزامی این مرحله کامل شدند، مرحله کامل می‌شود
  select count(*) into req_left from public.counselor_path_exercises
   where step_id = st.id and status <> 'archived' and is_required and status not in ('completed','skipped');
  if req_left = 0 and exists (select 1 from public.counselor_path_exercises where step_id = st.id and status <> 'archived') then
    update public.counselor_path_steps set status = 'completed', completed_at = coalesce(completed_at, now()), updated_at = now() where id = st.id;
    -- اگر مرحله‌ی فعال همین مرحله بود، به‌طور خودکار مرحله‌ی بازِ بعدی را فعال کن
    if p.active_step_id = st.id then
      update public.counselor_paths cp
         set active_step_id = coalesce((
           select nx.id from public.counselor_path_steps nx
           where nx.path_id = p.id and nx.status <> 'archived' and nx.status <> 'completed'
             and nx.step_order > st.step_order
             and nx.entry_condition_type <> 'counselor_approval'
             and (nx.entry_condition_type <> 'date_reached' or nx.unlock_date is null or (now() at time zone 'Asia/Tehran')::date >= nx.unlock_date)
           order by nx.step_order asc limit 1
         ), cp.active_step_id)
       where cp.id = p.id;
    end if;
  end if;

  perform public.recompute_counselor_path_steps(p.id);

  -- اگر تمام تمرین‌های الزامی کل مسیر کامل شدند، مسیر خودکار تکمیل می‌شود
  if not exists (
    select 1 from public.counselor_path_exercises e
    join public.counselor_path_steps s on s.id = e.step_id
    where e.path_id = p.id and e.status <> 'archived' and s.status <> 'archived' and e.is_required and e.status not in ('completed','skipped')
  ) then
    update public.counselor_paths set status = 'completed', completed_at = now(), updated_at = now() where id = p.id and status = 'active';
  end if;

  insert into public.counselor_path_events (path_id, actor_user_id, actor_kind, event_type, summary)
  values (p.id, v_uid, 'client', 'exercise_submitted', 'ثبت وضعیت تمرین «' || ex.title || '» توسط مراجع');
  update public.psychologist_clients set last_interaction_at = now() where id = rel.id;

  return jsonb_build_object('submission_id', v_sub_id, 'metrics', public.counselor_path_metrics(p.id));
end $$;

create or replace function public.client_available_slots(p_relationship_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  d date;
  w int;
  av record;
  slot_start timestamptz;
  slot_end timestamptz;
  out jsonb := '[]'::jsonb;
  has_specific boolean;
  is_blocked_day boolean;
begin
  if not public.is_active_client_user() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and client_user_id = v_uid and status = 'active';
  if rel.id is null then raise exception 'ارتباط فعال یافت نشد' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 31 then raise exception 'بازه‌ی تاریخ باید حداکثر ۳۱ روز باشد' using errcode = '22023'; end if;

  d := greatest(p_from, (now() at time zone 'Asia/Tehran')::date);
  while d <= p_to loop
    w := (extract(dow from d)::int + 1) % 7; -- 0=شنبه .. 6=جمعه
    select exists (select 1 from public.counselor_availability a where a.psychologist_user_id = rel.psychologist_user_id and a.specific_date = d and a.is_active and a.is_blocked) into is_blocked_day;
    if not is_blocked_day then
      select exists (select 1 from public.counselor_availability a where a.psychologist_user_id = rel.psychologist_user_id and a.specific_date = d and a.is_active and not a.is_blocked) into has_specific;
      for av in
        select * from public.counselor_availability a
        where a.psychologist_user_id = rel.psychologist_user_id and a.is_active and not a.is_blocked
          and ((has_specific and a.specific_date = d) or (not has_specific and a.weekday = w))
        order by a.start_time
      loop
        slot_start := ((d::text || ' ' || av.start_time::text)::timestamp at time zone 'Asia/Tehran');
        slot_end := ((d::text || ' ' || av.end_time::text)::timestamp at time zone 'Asia/Tehran');
        while slot_start + pg_catalog.make_interval(mins => av.slot_minutes) <= slot_end loop
          if slot_start > now() + interval '1 hour'
             and not exists (
               select 1 from public.counselor_sessions s
               where s.psychologist_user_id = rel.psychologist_user_id
                 and s.status in ('requested','confirmed')
                 and s.scheduled_at < slot_start + pg_catalog.make_interval(mins => av.slot_minutes)
                 and s.scheduled_at + pg_catalog.make_interval(mins => s.duration_minutes) > slot_start
             ) then
            out := out || jsonb_build_array(jsonb_build_object(
              'scheduled_at', slot_start,
              'duration_minutes', av.slot_minutes,
              'session_mode', av.session_mode,
              'location_note', av.location_note
            ));
          end if;
          slot_start := slot_start + pg_catalog.make_interval(mins => av.slot_minutes);
        end loop;
      end loop;
    end if;
    d := d + 1;
  end loop;
  return out;
end $$;

create or replace function public.client_request_session(p_relationship_id uuid, p_scheduled_at timestamptz, p_mode text default 'online', p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  rel public.psychologist_clients;
  c public.client_consents;
  v_id uuid;
begin
  if not public.is_active_client_user() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into rel from public.psychologist_clients where id = p_relationship_id and client_user_id = v_uid and status = 'active';
  if rel.id is null then raise exception 'ارتباط فعال نیست' using errcode = '42501'; end if;
  select * into c from public.client_consents where relationship_id = rel.id and status = 'granted' and revoked_at is null;
  if c.id is null or not c.scope_sessions then raise exception 'مجوز نوبت‌دهی فعال نیست' using errcode = '42501'; end if;
  if p_scheduled_at <= now() then raise exception 'زمان جلسه باید در آینده باشد' using errcode = '22023'; end if;
  if p_mode not in ('online','in_person','phone') then raise exception 'نوع جلسه نامعتبر است' using errcode = '22023'; end if;

  if exists (
    select 1 from public.counselor_sessions s
    where s.psychologist_user_id = rel.psychologist_user_id and s.status in ('requested','confirmed')
      and s.scheduled_at < p_scheduled_at + interval '50 minutes'
      and s.scheduled_at + pg_catalog.make_interval(mins => s.duration_minutes) > p_scheduled_at
  ) then
    raise exception 'این زمان دیگر خالی نیست؛ زمان دیگری انتخاب کنید' using errcode = '23505';
  end if;

  insert into public.counselor_sessions (
    relationship_id, psychologist_user_id, client_user_id, center_id, title, session_mode,
    scheduled_at, duration_minutes, status, client_note, requested_by
  ) values (
    rel.id, rel.psychologist_user_id, v_uid, rel.center_id, 'درخواست جلسه‌ی مشاوره', p_mode,
    p_scheduled_at, 50, 'requested', nullif(pg_catalog.btrim(coalesce(p_note, '')), ''), 'client'
  ) returning id into v_id;

  update public.psychologist_clients set last_interaction_at = now() where id = rel.id;
  return v_id;
end $$;

create or replace function public.client_cancel_session(p_session_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not public.is_active_client_user() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  update public.counselor_sessions
     set status = 'cancelled', cancel_reason = nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''), cancelled_by = v_uid, updated_at = now()
   where id = p_session_id and client_user_id = v_uid and status in ('requested','confirmed');
  if not found then raise exception 'جلسه‌ی قابل لغو یافت نشد' using errcode = 'P0002'; end if;
end $$;

create or replace function public.client_mark_reminder_read(p_reminder_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.counselor_session_reminders set read_at = now()
   where id = p_reminder_id and client_user_id = auth.uid() and read_at is null;
end $$;

-- ═══════════════ ۱۷) RLS، مجوزها، triggerها و Realtime ═══════════════
do $$
declare t text;
begin
  foreach t in array array[
    'counseling_centers','center_memberships','center_services',
    'psychologist_clients','client_consents','counselor_access_logs',
    'counselor_paths','counselor_path_steps','counselor_path_exercises','counselor_exercise_submissions','counselor_path_events',
    'counselor_private_notes','counselor_test_assignments',
    'counselor_availability','counselor_sessions','counselor_session_reminders',
    'counselor_messages','counselor_ai_drafts'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- مراکز مشاوره (آینده: مدیران سایت و اعضای مرکز)
drop policy if exists centers_admin_all on public.counseling_centers;
create policy centers_admin_all on public.counseling_centers for all to authenticated
  using (public.has_permission('psychologists','write')) with check (public.has_permission('psychologists','write'));
drop policy if exists center_members_own on public.center_memberships;
create policy center_members_own on public.center_memberships for select to authenticated
  using (user_id = auth.uid() or public.has_permission('psychologists','read'));
drop policy if exists center_services_read on public.center_services;
create policy center_services_read on public.center_services for select to authenticated
  using (is_active = true or public.has_permission('psychologists','read'));

-- ارتباط و رضایت‌نامه: خواندن مستقیم محدود به طرفین؛ تغییرات فقط از RPC
drop policy if exists psy_clients_pro_select on public.psychologist_clients;
create policy psy_clients_pro_select on public.psychologist_clients for select to authenticated
  using (psychologist_user_id = auth.uid() and public.is_verified_psychologist());
drop policy if exists psy_clients_client_select on public.psychologist_clients;
create policy psy_clients_client_select on public.psychologist_clients for select to authenticated
  using (client_user_id = auth.uid() and public.is_active_client_user());
revoke all on public.psychologist_clients, public.client_consents, public.counselor_access_logs from authenticated;
grant select on public.psychologist_clients, public.client_consents, public.counselor_access_logs to authenticated;

drop policy if exists consents_party_select on public.client_consents;
create policy consents_party_select on public.client_consents for select to authenticated
  using ((client_user_id = auth.uid() and public.is_active_client_user())
      or (psychologist_user_id = auth.uid() and public.is_verified_psychologist()));

drop policy if exists access_logs_select on public.counselor_access_logs;
create policy access_logs_select on public.counselor_access_logs for select to authenticated
  using ((client_user_id = auth.uid() and public.is_active_client_user())
      or (psychologist_user_id = auth.uid() and public.is_verified_psychologist())
      or public.has_permission('audit','read'));

-- مسیرها، مراحل، تمرین‌ها، گزارش‌ها: خواندن محدود به صاحب مسیر؛ نوشتن از RPC
revoke all on public.counselor_paths, public.counselor_path_steps, public.counselor_path_exercises,
  public.counselor_exercise_submissions, public.counselor_path_events from authenticated;
grant select on public.counselor_paths, public.counselor_path_steps, public.counselor_path_exercises,
  public.counselor_exercise_submissions, public.counselor_path_events to authenticated;

drop policy if exists c_paths_pro_select on public.counselor_paths;
create policy c_paths_pro_select on public.counselor_paths for select to authenticated
  using (psychologist_user_id = auth.uid() and public.counselor_can_read_history(relationship_id));
drop policy if exists c_paths_client_select on public.counselor_paths;
create policy c_paths_client_select on public.counselor_paths for select to authenticated
  using (client_user_id = auth.uid() and status <> 'draft' and public.is_active_client_user());

drop policy if exists c_steps_select on public.counselor_path_steps;
create policy c_steps_select on public.counselor_path_steps for select to authenticated
  using (exists (
    select 1 from public.counselor_paths cp where cp.id = path_id
      and ((cp.psychologist_user_id = auth.uid() and public.counselor_can_read_history(cp.relationship_id))
        or (cp.client_user_id = auth.uid() and cp.status <> 'draft' and public.is_active_client_user()))
  ));

drop policy if exists c_exercises_select on public.counselor_path_exercises;
create policy c_exercises_select on public.counselor_path_exercises for select to authenticated
  using (exists (
    select 1 from public.counselor_paths cp where cp.id = path_id
      and ((cp.psychologist_user_id = auth.uid() and public.counselor_can_read_history(cp.relationship_id))
        or (cp.client_user_id = auth.uid() and cp.status <> 'draft' and public.is_active_client_user()))
  ));

drop policy if exists c_submissions_select on public.counselor_exercise_submissions;
create policy c_submissions_select on public.counselor_exercise_submissions for select to authenticated
  using (
    (client_user_id = auth.uid() and public.is_active_client_user())
    or exists (
      select 1 from public.counselor_paths cp where cp.id = path_id
        and cp.psychologist_user_id = auth.uid() and public.counselor_can_read_history(cp.relationship_id)
    )
  );

drop policy if exists c_events_select on public.counselor_path_events;
create policy c_events_select on public.counselor_path_events for select to authenticated
  using (exists (
    select 1 from public.counselor_paths cp where cp.id = path_id
      and cp.psychologist_user_id = auth.uid() and public.counselor_can_read_history(cp.relationship_id)
  ));

-- یادداشت‌های خصوصی مشاور: هیچ سیاست SELECT/INSERT/UPDATE/DELETE برای مراجع وجود ندارد!
revoke all on public.counselor_private_notes from authenticated;
grant select, insert, update, delete on public.counselor_private_notes to authenticated;
drop policy if exists c_notes_pro_select on public.counselor_private_notes;
create policy c_notes_pro_select on public.counselor_private_notes for select to authenticated
  using (psychologist_user_id = auth.uid() and public.is_verified_psychologist());
drop policy if exists c_notes_pro_insert on public.counselor_private_notes;
create policy c_notes_pro_insert on public.counselor_private_notes for insert to authenticated
  with check (
    psychologist_user_id = auth.uid() and public.counselor_can_read_history(relationship_id)
    and exists (
      select 1 from public.psychologist_clients r where r.id = relationship_id
        and r.psychologist_user_id = auth.uid() and r.status = 'active'
    )
  );
drop policy if exists c_notes_pro_update on public.counselor_private_notes;
create policy c_notes_pro_update on public.counselor_private_notes for update to authenticated
  using (psychologist_user_id = auth.uid() and public.is_verified_psychologist())
  with check (psychologist_user_id = auth.uid() and public.is_verified_psychologist());
drop policy if exists c_notes_pro_delete on public.counselor_private_notes;
create policy c_notes_pro_delete on public.counselor_private_notes for delete to authenticated
  using (psychologist_user_id = auth.uid() and public.is_verified_psychologist());

-- آزمون‌ها، جلسات، زمان‌های آزاد، پیام‌ها، پیش‌نویس AI
revoke all on public.counselor_test_assignments, public.counselor_availability, public.counselor_sessions,
  public.counselor_session_reminders, public.counselor_messages, public.counselor_ai_drafts from authenticated;
grant select on public.counselor_test_assignments, public.counselor_availability, public.counselor_sessions,
  public.counselor_session_reminders, public.counselor_messages, public.counselor_ai_drafts to authenticated;

drop policy if exists c_test_assign_select on public.counselor_test_assignments;
create policy c_test_assign_select on public.counselor_test_assignments for select to authenticated
  using ((client_user_id = auth.uid() and public.is_active_client_user())
      or (psychologist_user_id = auth.uid() and public.counselor_can_read_history(relationship_id)));

drop policy if exists c_avail_select on public.counselor_availability;
create policy c_avail_select on public.counselor_availability for select to authenticated
  using (psychologist_user_id = auth.uid() and public.is_verified_psychologist());

drop policy if exists c_sessions_select on public.counselor_sessions;
create policy c_sessions_select on public.counselor_sessions for select to authenticated
  using ((client_user_id = auth.uid() and public.is_active_client_user())
      or (psychologist_user_id = auth.uid() and public.counselor_can_read_history(relationship_id)));

drop policy if exists c_reminders_select on public.counselor_session_reminders;
create policy c_reminders_select on public.counselor_session_reminders for select to authenticated
  using ((client_user_id = auth.uid() and public.is_active_client_user())
      or (psychologist_user_id = auth.uid() and public.is_verified_psychologist()));

drop policy if exists c_messages_select on public.counselor_messages;
create policy c_messages_select on public.counselor_messages for select to authenticated
  using ((client_user_id = auth.uid() and public.is_active_client_user())
      or (psychologist_user_id = auth.uid() and public.counselor_can_read_history(relationship_id)));

drop policy if exists c_ai_drafts_pro_select on public.counselor_ai_drafts;
create policy c_ai_drafts_pro_select on public.counselor_ai_drafts for select to authenticated
  using (psychologist_user_id = auth.uid() and public.counselor_has_scope(relationship_id, 'ai_summary'));

-- مشاور تأییدشده می‌تواند تمرین‌های منتشرشده‌ی بانک استاندارد را به‌عنوان الگو مشاهده کند (فقط‌خواندنی)
drop policy if exists improvement_exercises_pro_read on public.improvement_exercises;
create policy improvement_exercises_pro_read on public.improvement_exercises for select to authenticated
  using (status = 'published' and public.is_verified_psychologist());

-- triggerهای updated_at و audit
do $$
declare t text;
begin
  foreach t in array array[
    'counseling_centers','center_services','psychologist_clients',
    'counselor_paths','counselor_path_steps','counselor_path_exercises','counselor_exercise_submissions',
    'counselor_private_notes','counselor_test_assignments','counselor_sessions'
  ] loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_updated', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', 'trg_' || t || '_updated', t);
  end loop;
  foreach t in array array['psychologist_clients','client_consents','counselor_paths','counselor_sessions'] loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row_change()', 'trg_' || t || '_audit', t);
  end loop;
end $$;

-- دسترسی اجرای RPCها فقط برای authenticated (توابع داخلی قفل می‌شوند)
do $$
declare f text;
begin
  foreach f in array array[
    'pro_account_ok()', 'is_verified_psychologist()', 'current_psychologist_id()', 'is_active_client_user()',
    'counselor_has_scope(uuid,text)', 'counselor_can_read_history(uuid)', 'counselor_path_metrics(uuid)',
    'pro_dashboard_overview()', 'pro_list_clients(text,text)', 'pro_invite_client(text,text,text,jsonb)',
    'pro_respond_client_request(uuid,boolean,text)', 'pro_set_relationship_status(uuid,text,text)',
    'pro_client_dossier(uuid)', 'pro_update_client_meta(uuid,text,text[])',
    'pro_client_test_overview(uuid)', 'pro_assign_test(uuid,uuid,date,text)', 'pro_cancel_test_assignment(uuid)',
    'pro_client_progress_report(uuid,integer)',
    'pro_save_counselor_path(uuid,uuid,jsonb)', 'pro_set_counselor_path_status(uuid,text,uuid)',
    'pro_save_path_step(uuid,uuid,jsonb)', 'pro_reorder_path_steps(uuid,uuid[])', 'pro_archive_or_delete_step(uuid)',
    'pro_save_path_exercise(uuid,uuid,jsonb)', 'pro_reorder_path_exercises(uuid,uuid[])', 'pro_archive_or_delete_exercise(uuid)',
    'pro_review_exercise_submission(uuid,uuid,text,text)', 'pro_path_detail(uuid)',
    'pro_manage_availability(text,uuid,jsonb)', 'pro_list_sessions(uuid,text)',
    'pro_create_session(uuid,timestamptz,integer,text,text,text,text,text)',
    'pro_update_session(uuid,text,timestamptz,text,text,text,text)', 'pro_send_session_reminder(uuid,text)',
    'send_counselor_message(uuid,text)', 'mark_counselor_messages_read(uuid)',
    'client_care_overview()', 'client_respond_invitation(uuid,text,boolean,jsonb)',
    'client_request_counselor(uuid,text,jsonb)', 'client_update_consent(uuid,jsonb)', 'client_revoke_consent(uuid,text)',
    'client_counselor_path_detail(uuid)', 'client_submit_exercise(uuid,text,jsonb,text)',
    'client_available_slots(uuid,date,date)', 'client_request_session(uuid,timestamptz,text,text)',
    'client_cancel_session(uuid,text)', 'client_mark_reminder_read(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array[
    'log_counselor_access(uuid,uuid,uuid,text,text,text,jsonb,integer)',
    'recompute_counselor_path_steps(uuid)',
    'trg_sync_counselor_test_assignment()'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- Realtime برای پیام‌های مشاور/مراجع و جلسات
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.counselor_messages;
    exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.counselor_sessions;
    exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.counselor_session_reminders;
    exception when duplicate_object then null; end;
  end if;
end $$;

commit;

