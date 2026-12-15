-- ═══════════════════════════════════════════════════════════════════════════
-- ⚠️ MIGRATION پیشنهادی — اجرا نشده است و عمداً بیرون از supabase/migrations قرار دارد
--    تا با «supabase db push» به‌طور ناخواسته اعمال نشود.
--    اجرا فقط پس از بررسی و تأیید جداگانه مسئول پروژه.
--
-- هدف:
--   ۱) تابع اتمیک pro_save_full_path_draft برای ذخیره‌ی کل پیش‌نویس مسیر بهبود
--      (مسیر + مراحل + تمرین‌ها) در یک تراکنش واحد. در حال حاضر فرانت‌اند از
--      ترکیب RPCهای موجود pro_save_counselor_path / pro_save_path_step /
--      pro_save_path_exercise استفاده می‌کند که اگر در میانه‌ی راه خطای شبکه رخ دهد
--      ممکن است پیش‌نویس ناقص باقی بماند.
--   ۲) هیچ جدول یا RPC موجودی حذف یا تغییر نمی‌کند (فقط افزودنی).
--   ۳) اگر این فایل اجرا نشود، دستیار مشاور همچنان با RPCهای موجود کار می‌کند.
-- ═══════════════════════════════════════════════════════════════════════════
begin;

create or replace function public.pro_save_full_path_draft(
  p_relationship_id uuid,
  p_path_id uuid default null,
  p_payload jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_path_id uuid;
  v_existing public.counselor_paths;
  v_step jsonb;
  v_ex jsonb;
  v_step_id uuid;
  v_steps jsonb := coalesce(p_payload->'steps', '[]'::jsonb);
  v_idx int := 0;
  v_old_step record;
begin
  if not public.is_verified_psychologist() then
    raise exception 'فقط روان‌شناسان تأییدشده دسترسی دارند' using errcode = '42501';
  end if;
  if not public.counselor_has_scope(p_relationship_id, 'paths') then
    raise exception 'اجازه‌ی طراحی یا ویرایش مسیر برای این مراجع وجود ندارد' using errcode = '42501';
  end if;
  if jsonb_typeof(v_steps) <> 'array' or jsonb_array_length(v_steps) = 0 then
    raise exception 'حداقل یک مرحله برای ذخیره‌ی مسیر لازم است' using errcode = '22023';
  end if;

  if p_path_id is not null then
    select * into v_existing
      from public.counselor_paths
     where id = p_path_id
       and relationship_id = p_relationship_id
       and psychologist_user_id = v_uid
       for update;
    if v_existing.id is null then
      raise exception 'مسیر یافت نشد یا متعلق به شما نیست' using errcode = '42501';
    end if;
    if v_existing.status <> 'draft' then
      raise exception 'فقط مسیرهای در وضعیت پیش‌نویس به‌صورت کامل بازنویسی می‌شوند' using errcode = '23514';
    end if;
  end if;

  -- همیشه با وضعیت draft ذخیره می‌شود؛ انتشار نیازمند فراخوانی جداگانه‌ی pro_set_counselor_path_status است
  v_path_id := public.pro_save_counselor_path(
    p_relationship_id,
    p_path_id,
    jsonb_build_object(
      'title', p_payload->>'title',
      'goal', p_payload->>'goal',
      'description', p_payload->>'description',
      'planned_steps_count', jsonb_array_length(v_steps),
      'status', 'draft'
    )
  );

  if p_path_id is not null then
    for v_old_step in select id from public.counselor_path_steps where path_id = v_path_id loop
      perform public.pro_archive_or_delete_step(v_old_step.id);
    end loop;
  end if;

  for v_step in select value from jsonb_array_elements(v_steps) loop
    v_idx := v_idx + 1;
    v_step_id := public.pro_save_path_step(
      v_path_id,
      null,
      jsonb_build_object(
        'title', coalesce(nullif(btrim(v_step->>'title'), ''), 'مرحله ' || v_idx),
        'goal', coalesce(v_step->>'goal', ''),
        'description', coalesce(v_step->>'description', ''),
        'entry_condition_type', case when v_idx = 1 then 'none' else 'previous_step_completed' end,
        'entry_condition_note', '',
        'unlock_date', null
      )
    );
    for v_ex in select value from jsonb_array_elements(coalesce(v_step->'exercises', '[]'::jsonb)) loop
      perform public.pro_save_path_exercise(v_step_id, null, v_ex);
    end loop;
  end loop;

  return v_path_id;
end;
$$;

revoke all on function public.pro_save_full_path_draft(uuid, uuid, jsonb) from public, anon;
grant execute on function public.pro_save_full_path_draft(uuid, uuid, jsonb) to authenticated;

commit;

-- Rollback:
-- drop function if exists public.pro_save_full_path_draft(uuid, uuid, jsonb);
