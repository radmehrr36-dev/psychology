-- ═══════════════════════════════════════════════════════════════════
-- آریاسازه · تکمیل پلتفرم (بخش ۱۳–۱۵ دستور توسعه)
-- افزودنی، بدون تخریب: اعلان‌ها · امتیاز جلسات · مدیریت AI/API ·
-- جلوگیری از رزرو متداخل · فایل پیام · پروفایل تکمیلی · Realtime
-- ترتیب اجرا: پس از همه‌ی migrationهای قبلی
-- ═══════════════════════════════════════════════════════════════════

-- ── ۱) پروفایل تکمیلی کاربر (اطلاعات شخصی جدا از پرونده‌ی حساس) ──
alter table public.profiles
  add column if not exists first_name text check (first_name is null or char_length(first_name) between 1 and 80),
  add column if not exists last_name text check (last_name is null or char_length(last_name) between 1 and 80),
  add column if not exists birth_date date,
  add column if not exists gender text check (gender is null or gender in ('female','male','other','prefer_not_to_say')),
  add column if not exists city text check (city is null or char_length(city) between 1 and 80),
  add column if not exists bio text check (bio is null or char_length(bio) <= 600),
  add column if not exists notification_prefs jsonb not null default '{"in_app": true, "session": true, "message": true, "plan": true, "marketing": false}'::jsonb,
  add column if not exists privacy jsonb not null default '{"show_avatar": true, "show_city": false}'::jsonb;

-- ── ۲) سیستم اعلان مشترک ──
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('message','session_request','session_confirmed','session_rejected','session_cancelled','session_alternative','session_reminder','plan_assigned','plan_changed','test_assigned','test_completed','review_ready','ai_ready','system')),
  title text not null check (char_length(title) between 2 and 160),
  body text not null check (char_length(body) between 1 and 600),
  link text check (link is null or char_length(link) <= 300),
  related_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id, is_read) where is_read = false;
alter table public.notifications enable row level security;
drop policy if exists notifications_owner_select on public.notifications;
create policy notifications_owner_select on public.notifications for select using (auth.uid() = user_id);
drop policy if exists notifications_owner_update on public.notifications;
create policy notifications_owner_update on public.notifications for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists notifications_owner_delete on public.notifications;
create policy notifications_owner_delete on public.notifications for delete using (auth.uid() = user_id);

-- درج امن اعلان با جلوگیری از تکرار (همان kind+link در ۵ دقیقه‌ی اخیر)
create or replace function public.notify_user(p_user uuid, p_kind text, p_title text, p_body text, p_link text default null, p_related uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_user is null then return null; end if;
  select id into v_id from public.notifications
   where user_id = p_user and kind = p_kind and coalesce(link,'') = coalesce(p_link,'')
     and created_at > now() - interval '5 minutes'
   order by created_at desc limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.notifications (user_id, kind, title, body, link, related_id)
  values (p_user, p_kind, p_title, p_body, p_link, p_related) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.notify_user(uuid, text, text, text, text, uuid) from public;
grant execute on function public.notify_user(uuid, text, text, text, text, uuid) to service_role;

create or replace function public.my_notifications(p_limit int default 30)
returns setof public.notifications language sql stable security definer set search_path = '' as $$
  select * from public.notifications where user_id = auth.uid() order by created_at desc limit greatest(1, least(100, coalesce(p_limit, 30)));
$$;
create or replace function public.mark_notification_read(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.notifications set is_read = true where id = p_id and user_id = auth.uid();
$$;
create or replace function public.mark_all_notifications_read()
returns void language sql security definer set search_path = '' as $$
  update public.notifications set is_read = true where user_id = auth.uid() and is_read = false;
$$;
create or replace function public.my_unread_count()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'notifications', (select count(*) from public.notifications where user_id = auth.uid() and is_read = false),
    'messages', (select count(*) from public.counselor_messages m join public.psychologist_clients r on r.id = m.relationship_id
                  where m.read_at is null and m.sender_user_id <> auth.uid()
                    and (m.client_user_id = auth.uid() or m.psychologist_user_id = auth.uid()) and r.status = 'active'),
    'sessions_pending', (select count(*) from public.counselor_sessions s where s.status = 'requested'
                  and (s.client_user_id = auth.uid() or s.psychologist_user_id = auth.uid()))
  );
$$;

-- ── ۳) امتیاز و نظر جلسات (فقط برای جلسه‌ی واقعی تکمیل‌شده) ──
create table if not exists public.session_ratings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.counselor_sessions(id) on delete cascade,
  rater_user_id uuid not null references auth.users(id) on delete cascade,
  psychologist_user_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  is_visible boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists session_ratings_psy_idx on public.session_ratings (psychologist_user_id, created_at desc);
alter table public.session_ratings enable row level security;
drop policy if exists session_ratings_rater on public.session_ratings;
create policy session_ratings_rater on public.session_ratings for select using (auth.uid() = rater_user_id or auth.uid() = psychologist_user_id);
drop policy if exists session_ratings_insert on public.session_ratings;
create policy session_ratings_insert on public.session_ratings for insert with check (auth.uid() = rater_user_id);

create or replace function public.rate_session(p_session_id uuid, p_rating int, p_comment text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_session public.counselor_sessions%rowtype; v_id uuid;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'امتیاز باید بین ۱ تا ۵ باشد.'; end if;
  select * into v_session from public.counselor_sessions where id = p_session_id;
  if not found then raise exception 'جلسه یافت نشد.'; end if;
  if v_session.client_user_id <> auth.uid() then raise exception 'فقط مراجع جلسه می‌تواند امتیاز ثبت کند.'; end if;
  if v_session.status <> 'completed' then raise exception 'امتیاز فقط برای جلسه‌ی تکمیل‌شده ثبت می‌شود.'; end if;
  insert into public.session_ratings (session_id, rater_user_id, psychologist_user_id, rating, comment)
  values (p_session_id, auth.uid(), v_session.psychologist_user_id, p_rating, nullif(trim(coalesce(p_comment,'')), ''))
  on conflict (session_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.psychologist_public_rating(p_psychologist_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'avg', coalesce(round(avg(r.rating)::numeric, 2), 0),
    'count', count(*),
    'dist', jsonb_build_object('5', count(*) filter (where r.rating=5), '4', count(*) filter (where r.rating=4),
                               '3', count(*) filter (where r.rating=3), '2', count(*) filter (where r.rating=2), '1', count(*) filter (where r.rating=1))
  ) from public.session_ratings r
  join public.psychologists p on p.user_id = r.psychologist_user_id
  where p.id = p_psychologist_id and r.is_visible = true;
$$;

-- ── ۴) فایل/تصویر در پیام + ستون‌های پیشنهاد زمان جایگزین در جلسات ──
alter table public.counselor_messages
  add column if not exists attachment_url text check (attachment_url is null or attachment_url ~* '^https?://'),
  add column if not exists attachment_kind text check (attachment_kind is null or attachment_kind in ('image','file')),
  add column if not exists delivered_at timestamptz;
alter table public.counselor_sessions
  add column if not exists proposed_alternative_at timestamptz,
  add column if not exists proposed_alternative_by uuid references auth.users(id) on delete set null,
  add column if not exists proposed_alternative_note text check (proposed_alternative_note is null or char_length(proposed_alternative_note) <= 600),
  add column if not exists join_info text check (join_info is null or char_length(join_info) <= 600),
  add column if not exists contact_info text check (contact_info is null or char_length(contact_info) <= 300);
do $$ begin
  alter table public.counselor_sessions drop constraint if exists counselor_sessions_status_check;
  alter table public.counselor_sessions add constraint counselor_sessions_status_check
    check (status in ('requested','confirmed','completed','cancelled','no_show','rejected','alternative_proposed'));
exception when others then null; end $$;

-- ── ۵) جلوگیری از رزرو متداخل در سطح دیتابیس ──
create or replace function public.prevent_session_overlap()
returns trigger language plpgsql set search_path = '' as $$
declare v_end timestamptz; v_conflict uuid;
begin
  if NEW.status not in ('requested','confirmed','alternative_proposed') then return NEW; end if;
  v_end := NEW.scheduled_at + (NEW.duration_minutes || ' minutes')::interval;
  select s.id into v_conflict from public.counselor_sessions s
   where s.id <> coalesce(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
     and s.status in ('requested','confirmed','alternative_proposed')
     and (s.psychologist_user_id = NEW.psychologist_user_id or s.client_user_id = NEW.client_user_id)
     and tstzrange(s.scheduled_at, s.scheduled_at + (s.duration_minutes || ' minutes')::interval, '[)') &&
         tstzrange(NEW.scheduled_at, v_end, '[)')
   limit 1;
  if v_conflict is not null then
    raise exception 'این بازه‌ی زمانی با جلسه‌ی دیگری تداخل دارد.' using errcode = '23P01';
  end if;
  return NEW;
end $$;
drop trigger if exists trg_session_no_overlap on public.counselor_sessions;
create trigger trg_session_no_overlap before insert or update on public.counselor_sessions
  for each row execute function public.prevent_session_overlap();

-- ── ۶) تریگرهای اعلان خودکار (پیام / جلسه / یادآوری) ──
create or replace function public.trg_counselor_message_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_peer uuid; v_name text;
begin
  if NEW.sender_kind = 'system' then return NEW; end if;
  if NEW.sender_user_id = NEW.psychologist_user_id then v_peer := NEW.client_user_id;
  else v_peer := NEW.psychologist_user_id; end if;
  select coalesce(full_name, 'مشاور شما') into v_name from public.profiles where id = NEW.sender_user_id;
  perform public.notify_user(v_peer, 'message',
    'پیام جدید از ' || coalesce(v_name, 'همراه شما'),
    left(NEW.body, 120),
    '/account/messages?rel=' || NEW.relationship_id::text, NEW.relationship_id);
  return NEW;
end $$;
drop trigger if exists trg_msg_notify on public.counselor_messages;
create trigger trg_msg_notify after insert on public.counselor_messages
  for each row execute function public.trg_counselor_message_notify();

create or replace function public.trg_session_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP = 'INSERT' then
    perform public.notify_user(NEW.psychologist_user_id, 'session_request', 'درخواست جلسه‌ی جدید',
      'درخواست جلسه برای ' || to_char(NEW.scheduled_at, 'YYYY-MM-DD HH24:MI'), '/pro/schedule', NEW.id);
    perform public.notify_user(NEW.client_user_id, 'session_request', 'درخواست جلسه ثبت شد',
      'درخواست شما برای مشاور ارسال شد.', '/account/sessions', NEW.id);
  elsif NEW.status is distinct from OLD.status then
    if NEW.status = 'confirmed' then
      perform public.notify_user(NEW.client_user_id, 'session_confirmed', 'جلسه تأیید شد',
        'جلسه‌ی شما تأیید شد: ' || to_char(NEW.scheduled_at, 'YYYY-MM-DD HH24:MI'), '/account/sessions', NEW.id);
    elsif NEW.status = 'rejected' then
      perform public.notify_user(NEW.client_user_id, 'session_rejected', 'درخواست جلسه رد شد',
        coalesce(NEW.cancel_reason, 'درخواست شما رد شد.'), '/account/sessions', NEW.id);
    elsif NEW.status = 'cancelled' then
      perform public.notify_user(NEW.client_user_id, 'session_cancelled', 'جلسه لغو شد',
        coalesce(NEW.cancel_reason, 'جلسه لغو شد.'), '/account/sessions', NEW.id);
      perform public.notify_user(NEW.psychologist_user_id, 'session_cancelled', 'جلسه لغو شد',
        coalesce(NEW.cancel_reason, 'جلسه لغو شد.'), '/pro/schedule', NEW.id);
    elsif NEW.status = 'alternative_proposed' then
      perform public.notify_user(NEW.client_user_id, 'session_alternative', 'زمان جایگزین پیشنهاد شد',
        coalesce(NEW.proposed_alternative_note, 'مشاور زمان جایگزینی پیشنهاد داده است.'), '/account/sessions', NEW.id);
    elsif NEW.status = 'completed' then
      perform public.notify_user(NEW.client_user_id, 'system', 'جلسه برگزار شد',
        'می‌توانید نظر و امتیاز خود را ثبت کنید.', '/account/sessions', NEW.id);
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists trg_session_notify on public.counselor_sessions;
create trigger trg_session_notify after insert or update on public.counselor_sessions
  for each row execute function public.trg_session_notify();

create or replace function public.trg_reminder_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify_user(NEW.client_user_id, 'session_reminder', 'یادآوری جلسه', NEW.message, '/account/sessions', NEW.session_id);
  return NEW;
end $$;
drop trigger if exists trg_reminder_notify on public.counselor_session_reminders;
create trigger trg_reminder_notify after insert on public.counselor_session_reminders
  for each row execute function public.trg_reminder_notify();

-- ── ۷) مدیریت هوش مصنوعی و APIها (سه زیرسیستم مستقل) ──
create table if not exists public.ai_subsystems (
  key text primary key check (key in ('assistant','test_interpret','ai_counsel')),
  display_name text not null,
  is_enabled boolean not null default true,
  execution_order jsonb not null default '[]'::jsonb,
  cooldown_hours integer not null default 12 check (cooldown_hours between 1 and 72),
  max_retries smallint not null default 2 check (max_retries between 0 and 5),
  system_prompt text,
  prompt_version integer not null default 1,
  updated_at timestamptz not null default now()
);
create table if not exists public.ai_credentials (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  provider text not null check (provider in ('google','groq')),
  model text not null check (model in ('gemini-live','flash-lite','gpt-oss-120b','gpt-oss-20b')),
  secret_ref text not null,
  masked_preview text not null default '••••',
  is_active boolean not null default false,
  health text not null default 'unknown' check (health in ('ok','error','cooldown','disabled','unknown')),
  consec_errors integer not null default 0,
  rate_limited_until timestamptz,
  last_used_at timestamptz,
  last_error_at timestamptz,
  last_error text,
  total_requests bigint not null default 0,
  total_ok bigint not null default 0,
  total_errors bigint not null default 0,
  total_rate_limits bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_credentials_model_idx on public.ai_credentials (provider, model, is_active);
create table if not exists public.ai_pools (
  id uuid primary key default gen_random_uuid(),
  subsystem_key text not null references public.ai_subsystems(key) on delete cascade,
  provider text not null check (provider in ('google','groq')),
  model text not null check (model in ('gemini-live','flash-lite','gpt-oss-120b','gpt-oss-20b')),
  display_name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (subsystem_key, provider, model)
);
create table if not exists public.ai_pool_members (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.ai_pools(id) on delete cascade,
  credential_id uuid not null references public.ai_credentials(id) on delete cascade,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (pool_id, credential_id)
);
create index if not exists ai_pool_members_pool_idx on public.ai_pool_members (pool_id, sort_order);
create table if not exists public.ai_rotation_state (
  pool_id uuid primary key references public.ai_pools(id) on delete cascade,
  last_position integer not null default -1,
  updated_at timestamptz not null default now()
);
create table if not exists public.ai_request_logs (
  id uuid primary key default gen_random_uuid(),
  subsystem_key text not null,
  pool_id uuid references public.ai_pools(id) on delete set null,
  credential_id uuid references public.ai_credentials(id) on delete set null,
  model text,
  status text not null check (status in ('ok','error','rate_limited','queued','auth_error')),
  latency_ms integer,
  prompt_chars integer,
  error_code text,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ai_logs_sub_idx on public.ai_request_logs (subsystem_key, created_at desc);
create index if not exists ai_logs_cred_idx on public.ai_request_logs (credential_id, created_at desc);
create table if not exists public.ai_request_queue (
  id uuid primary key default gen_random_uuid(),
  subsystem_key text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','processing','done','expired','failed')),
  attempts integer not null default 0,
  next_run_at timestamptz not null default now(),
  last_error text,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ai_queue_status_idx on public.ai_request_queue (subsystem_key, status, next_run_at);
create table if not exists public.ai_prompts (
  id uuid primary key default gen_random_uuid(),
  subsystem_key text not null references public.ai_subsystems(key) on delete cascade,
  name text not null,
  content text not null,
  version integer not null default 1,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.ai_subsystems enable row level security;
alter table public.ai_credentials enable row level security;
alter table public.ai_pools enable row level security;
alter table public.ai_pool_members enable row level security;
alter table public.ai_rotation_state enable row level security;
alter table public.ai_request_logs enable row level security;
alter table public.ai_request_queue enable row level security;
alter table public.ai_prompts enable row level security;

-- نمایش امن اعتبارنامه‌ها (بدون secret_ref) برای مدیر
create or replace view public.ai_credentials_safe as
  select id, name, provider, model, masked_preview, is_active, health, consec_errors,
         rate_limited_until, last_used_at, last_error_at, last_error,
         total_requests, total_ok, total_errors, total_rate_limits, created_at, updated_at
  from public.ai_credentials;

-- سیاست‌ها: فقط مدیران دارای settings.api (نمایش امن برای همه‌ی مدیران مجاز، secret فقط service_role)
do $$ begin
  drop policy if exists ai_admin_all on public.ai_subsystems;
  create policy ai_admin_all on public.ai_subsystems for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;
do $$ begin
  drop policy if exists ai_admin_all on public.ai_credentials;
  create policy ai_admin_all on public.ai_credentials for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;
do $$ begin
  drop policy if exists ai_admin_all on public.ai_pools;
  create policy ai_admin_all on public.ai_pools for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;
do $$ begin
  drop policy if exists ai_admin_all on public.ai_pool_members;
  create policy ai_admin_all on public.ai_pool_members for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;
do $$ begin
  drop policy if exists ai_admin_all on public.ai_rotation_state;
  create policy ai_admin_all on public.ai_rotation_state for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;
do $$ begin
  drop policy if exists ai_admin_all on public.ai_request_logs;
  create policy ai_admin_all on public.ai_request_logs for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;
do $$ begin
  drop policy if exists ai_admin_all on public.ai_request_queue;
  create policy ai_admin_all on public.ai_request_queue for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;
do $$ begin
  drop policy if exists ai_admin_all on public.ai_prompts;
  create policy ai_admin_all on public.ai_prompts for all using (public.has_permission('settings','api')) with check (public.has_permission('settings','api'));
exception when others then null; end $$;

-- انتخاب اتمیک API بعدی (Round-Robin پایدار در دیتابیس؛ فقط service_role)
create or replace function public.ai_acquire_slot(p_pool_id uuid)
returns table (credential_id uuid, secret_ref text, provider text, model text)
language plpgsql security definer set search_path = '' as $$
declare v_pos int; v_total int; v_idx int; v_cred record;
begin
  if coalesce((auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  lock table public.ai_rotation_state in row exclusive mode;
  insert into public.ai_rotation_state (pool_id, last_position) values (p_pool_id, -1)
    on conflict (pool_id) do nothing;
  select count(*) into v_total from public.ai_pool_members m
    join public.ai_credentials c on c.id = m.credential_id
    join public.ai_pools p on p.id = m.pool_id
    where m.pool_id = p_pool_id and m.is_active and c.is_active and p.is_active
      and (c.rate_limited_until is null or c.rate_limited_until <= now());
  if v_total = 0 then return; end if;
  select last_position into v_pos from public.ai_rotation_state where pool_id = p_pool_id;
  v_idx := (coalesce(v_pos, -1) + 1) % v_total;
  update public.ai_rotation_state set last_position = v_idx, updated_at = now() where pool_id = p_pool_id;
  select c.id, c.secret_ref, c.provider, c.model into v_cred
    from public.ai_pool_members m
    join public.ai_credentials c on c.id = m.credential_id
    join public.ai_pools p on p.id = m.pool_id
    where m.pool_id = p_pool_id and m.is_active and c.is_active and p.is_active
      and (c.rate_limited_until is null or c.rate_limited_until <= now())
    order by m.sort_order, c.created_at offset v_idx limit 1;
  if v_cred.id is null then return; end if;
  update public.ai_credentials set last_used_at = now(), total_requests = total_requests + 1, updated_at = now() where id = v_cred.id;
  credential_id := v_cred.id; secret_ref := v_cred.secret_ref; provider := v_cred.provider; model := v_cred.model;
  return next;
end $$;
revoke all on function public.ai_acquire_slot(uuid) from public;
grant execute on function public.ai_acquire_slot(uuid) to service_role;

create or replace function public.ai_report_result(p_credential_id uuid, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cooldown int := 12;
begin
  if coalesce((auth.jwt() ->> 'role'), '') <> 'service_role' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status = 'ok' then
    update public.ai_credentials set total_ok = total_ok + 1, consec_errors = 0, health = 'ok', last_error = null, updated_at = now() where id = p_credential_id;
  elsif p_status = 'rate_limited' then
    select cooldown_hours into v_cooldown from public.ai_subsystems s join public.ai_pools p on p.subsystem_key = s.key
      join public.ai_pool_members m on m.pool_id = p.id where m.credential_id = p_credential_id limit 1;
    update public.ai_credentials set total_rate_limits = total_rate_limits + 1, total_errors = total_errors + 1,
      rate_limited_until = now() + (coalesce(v_cooldown, 12) || ' hours')::interval,
      health = 'cooldown', last_error_at = now(), last_error = coalesce(p_error, 'rate_limited'), updated_at = now()
      where id = p_credential_id;
  elsif p_status = 'auth_error' then
    update public.ai_credentials set is_active = false, health = 'error', total_errors = total_errors + 1,
      consec_errors = consec_errors + 1, last_error_at = now(), last_error = coalesce(p_error, 'auth_error'), updated_at = now()
      where id = p_credential_id;
  else
    update public.ai_credentials set total_errors = total_errors + 1, consec_errors = consec_errors + 1,
      health = case when consec_errors + 1 >= 5 then 'error' else health end,
      last_error_at = now(), last_error = p_error, updated_at = now() where id = p_credential_id;
  end if;
end $$;
revoke all on function public.ai_report_result(uuid, text, text) from public;
grant execute on function public.ai_report_result(uuid, text, text) to service_role;

-- بذر اولیه: سه زیرسیستم + هفت Pool + سی جایگاه منطقی (غیرفعال تا ورود کلید واقعی)
insert into public.ai_subsystems (key, display_name, is_enabled, execution_order, cooldown_hours, max_retries) values
  ('assistant', 'دستیار هوشمند (Gemini Live انحصاری)', true, '["gemini-live"]'::jsonb, 12, 2),
  ('test_interpret', 'تفسیر آزمون‌ها', true, '["flash-lite","gpt-oss-120b","gpt-oss-20b"]'::jsonb, 12, 2),
  ('ai_counsel', 'مشاوره هوش مصنوعی', true, '["flash-lite","gpt-oss-120b","gpt-oss-20b"]'::jsonb, 12, 2)
on conflict (key) do update set display_name = excluded.display_name;

insert into public.ai_pools (subsystem_key, provider, model, display_name, is_active) values
  ('assistant', 'google', 'gemini-live', 'دستیار · Gemini Live', true),
  ('test_interpret', 'google', 'flash-lite', 'تفسیر · Flash-Lite', true),
  ('test_interpret', 'groq', 'gpt-oss-120b', 'تفسیر · GPT-OSS-120B', true),
  ('test_interpret', 'groq', 'gpt-oss-20b', 'تفسیر · GPT-OSS-20B', true),
  ('ai_counsel', 'google', 'flash-lite', 'مشاوره · Flash-Lite', true),
  ('ai_counsel', 'groq', 'gpt-oss-120b', 'مشاوره · GPT-OSS-120B', true),
  ('ai_counsel', 'groq', 'gpt-oss-20b', 'مشاوره · GPT-OSS-20B', true)
on conflict (subsystem_key, provider, model) do nothing;

-- جایگاه‌های منطقی پیش‌فرض (۷ کلید Google برای Live و ۷ برای Flash-Lite + ۸+۸ جایگاه Groq)
do $$
declare
  v_pool uuid; v_cred uuid; i int;
  v_map text[][] := array[
    ['assistant|google|gemini-live', 'google', 'gemini-live', 'Gemini Live'],
    ['test_interpret|google|flash-lite', 'google', 'flash-lite', 'Flash-Lite (تفسیر)'],
    ['ai_counsel|google|flash-lite', 'google', 'flash-lite', 'Flash-Lite (مشاوره)'],
    ['test_interpret|groq|gpt-oss-120b', 'groq', 'gpt-oss-120b', 'GPT-OSS-120B (تفسیر)'],
    ['ai_counsel|groq|gpt-oss-120b', 'groq', 'gpt-oss-120b', 'GPT-OSS-120B (مشاوره)'],
    ['test_interpret|groq|gpt-oss-20b', 'groq', 'gpt-oss-20b', 'GPT-OSS-20B (تفسیر)'],
    ['ai_counsel|groq|gpt-oss-20b', 'groq', 'gpt-oss-20b', 'GPT-OSS-20B (مشاوره)']
  ];
  r text[]; parts text[]; cnt int;
begin
  foreach r slice 1 in array v_map loop
    parts := string_to_array(r[1], '|');
    select id into v_pool from public.ai_pools where subsystem_key = parts[1] and provider = parts[2] and model = parts[3];
    if v_pool is null then continue; end if;
    cnt := case when parts[2] = 'google' and parts[3] = 'gemini-live' then 7
                when parts[2] = 'google' then 7 else 8 end;
    for i in 1..cnt loop
      -- یک اعتبار مشترک برای هر شماره‌ی منطقی (قابل اشتراک امن بین Poolها)
      select id into v_cred from public.ai_credentials where provider = parts[2] and model = parts[3] and name = r[4] || ' ' || i::text;
      if v_cred is null then
        insert into public.ai_credentials (name, provider, model, secret_ref, masked_preview, is_active, health)
        values (r[4] || ' ' || i::text, parts[2], parts[3], parts[2] || '__' || parts[3] || '__' || i::text, '•••• (تنظیم نشده)', false, 'disabled')
        returning id into v_cred;
      end if;
      insert into public.ai_pool_members (pool_id, credential_id, sort_order, is_active)
      values (v_pool, v_cred, i, true) on conflict (pool_id, credential_id) do nothing;
    end loop;
    insert into public.ai_rotation_state (pool_id, last_position) values (v_pool, -1) on conflict (pool_id) do nothing;
  end loop;
end $$;

-- ── ۸) Realtime برای پیام، جلسات، اعلان‌ها ──
do $$ begin
  alter publication supabase_realtime add table public.counselor_messages;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.counselor_sessions;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.counselor_session_reminders;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.counselor_paths;
exception when duplicate_object then null; end $$;

-- ── ۸.۵) پیشنهاد زمان جایگزین (متقابل کاربر ↔ متخصص) ──
create or replace function public.pro_propose_alternative(p_session_id uuid, p_new_at timestamptz, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); s public.counselor_sessions%rowtype;
begin
  if not public.is_verified_psychologist() then raise exception 'دسترسی مجاز نیست' using errcode = '42501'; end if;
  select * into s from public.counselor_sessions where id = p_session_id and psychologist_user_id = v_uid for update;
  if s.id is null then raise exception 'جلسه یافت نشد' using errcode = 'P0002'; end if;
  if s.status not in ('requested','confirmed') then raise exception 'فقط جلسات در انتظار یا تأییدشده قابل جابه‌جایی هستند.'; end if;
  if p_new_at is null or p_new_at <= now() + interval '1 hour' then raise exception 'زمان جایگزین باید حداقل یک ساعت بعد باشد.'; end if;
  update public.counselor_sessions set status = 'alternative_proposed',
    proposed_alternative_at = p_new_at, proposed_alternative_by = v_uid,
    proposed_alternative_note = nullif(btrim(coalesce(p_note,'')), ''), updated_at = now() where id = s.id;
end $$;

create or replace function public.client_respond_alternative(p_session_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); s public.counselor_sessions%rowtype;
begin
  select * into s from public.counselor_sessions where id = p_session_id and client_user_id = v_uid for update;
  if s.id is null then raise exception 'جلسه یافت نشد' using errcode = 'P0002'; end if;
  if s.status <> 'alternative_proposed' or s.proposed_alternative_at is null then raise exception 'پیشنهاد فعالی برای این جلسه وجود ندارد.'; end if;
  if p_accept then
    update public.counselor_sessions set scheduled_at = s.proposed_alternative_at, status = 'confirmed',
      proposed_alternative_at = null, proposed_alternative_by = null, proposed_alternative_note = null, updated_at = now() where id = s.id;
  else
    update public.counselor_sessions set status = 'requested',
      proposed_alternative_at = null, proposed_alternative_by = null, proposed_alternative_note = null, updated_at = now() where id = s.id;
  end if;
end $$;

-- ── ۹) سطل‌های ذخیره‌سازی: فایل خصوصی گفت‌وگو + آواتار عمومی ──
insert into storage.buckets (id, name, public) values ('chat-attachments', 'chat-attachments', false)
on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
on conflict (id) do nothing;
do $$ begin
  drop policy if exists avatar_public_read on storage.objects;
  create policy avatar_public_read on storage.objects for select using (bucket_id = 'avatars');
  drop policy if exists avatar_owner_write on storage.objects;
  create policy avatar_owner_write on storage.objects for insert with check (bucket_id = 'avatars' and auth.role() = 'authenticated');
  drop policy if exists avatar_owner_update on storage.objects;
  create policy avatar_owner_update on storage.objects for update using (bucket_id = 'avatars' and auth.role() = 'authenticated') with check (bucket_id = 'avatars');
exception when others then null; end $$;
do $$ begin
  drop policy if exists chat_owner_insert on storage.objects;
  create policy chat_owner_insert on storage.objects for insert with check (bucket_id = 'chat-attachments' and auth.role() = 'authenticated');
  drop policy if exists chat_owner_select on storage.objects;
  create policy chat_owner_select on storage.objects for select using (bucket_id = 'chat-attachments' and auth.role() = 'authenticated');
exception when others then null; end $$;
