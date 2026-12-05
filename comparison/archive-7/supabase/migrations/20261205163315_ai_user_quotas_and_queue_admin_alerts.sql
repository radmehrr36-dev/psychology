ALTER TABLE public.ai_subsystems
 ADD COLUMN IF NOT EXISTS user_hourly_limit integer NOT NULL DEFAULT 60,
 ADD COLUMN IF NOT EXISTS user_daily_limit integer NOT NULL DEFAULT 300;
DO $x$ BEGIN ALTER TABLE public.ai_subsystems ADD CONSTRAINT ai_subsystems_hourly_limit_check CHECK(user_hourly_limit BETWEEN 1 AND 10000); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.ai_subsystems ADD CONSTRAINT ai_subsystems_daily_limit_check CHECK(user_daily_limit BETWEEN 1 AND 100000); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;

CREATE TABLE IF NOT EXISTS public.ai_user_usage_windows(
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 subsystem_key text NOT NULL REFERENCES public.ai_subsystems(key) ON DELETE CASCADE,
 hour_window_start timestamptz NOT NULL DEFAULT date_trunc('hour',now()),
 hourly_count integer NOT NULL DEFAULT 0,
 day_window_start date NOT NULL DEFAULT current_date,
 daily_count integer NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,subsystem_key)
);
ALTER TABLE public.ai_user_usage_windows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_user_usage_admin_read ON public.ai_user_usage_windows;
CREATE POLICY ai_user_usage_admin_read ON public.ai_user_usage_windows FOR SELECT TO authenticated USING(public.has_permission('settings','read'));
REVOKE ALL ON public.ai_user_usage_windows FROM anon,authenticated;
GRANT SELECT ON public.ai_user_usage_windows TO authenticated;
GRANT ALL ON public.ai_user_usage_windows TO service_role;

CREATE OR REPLACE FUNCTION public.ai_consume_user_quota(p_user_id uuid,p_subsystem_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_hour_limit int; v_day_limit int; v_hour_start timestamptz; v_hour_count int; v_day_start date; v_day_count int;
BEGIN
 IF COALESCE(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_required'; END IF;
 SELECT user_hourly_limit,user_daily_limit INTO v_hour_limit,v_day_limit FROM public.ai_subsystems WHERE key=p_subsystem_key AND is_enabled=true;
 IF NOT FOUND THEN RAISE EXCEPTION 'subsystem_disabled'; END IF;
 INSERT INTO public.ai_user_usage_windows(user_id,subsystem_key) VALUES(p_user_id,p_subsystem_key) ON CONFLICT(user_id,subsystem_key) DO NOTHING;
 SELECT hour_window_start,hourly_count,day_window_start,daily_count INTO v_hour_start,v_hour_count,v_day_start,v_day_count
 FROM public.ai_user_usage_windows WHERE user_id=p_user_id AND subsystem_key=p_subsystem_key FOR UPDATE;
 IF v_hour_start<date_trunc('hour',now()) THEN v_hour_start:=date_trunc('hour',now()); v_hour_count:=0; END IF;
 IF v_day_start<current_date THEN v_day_start:=current_date; v_day_count:=0; END IF;
 IF v_hour_count>=v_hour_limit OR v_day_count>=v_day_limit THEN
  RETURN jsonb_build_object('allowed',false,'hourly_remaining',GREATEST(0,v_hour_limit-v_hour_count),'daily_remaining',GREATEST(0,v_day_limit-v_day_count),
   'retry_at',CASE WHEN v_hour_count>=v_hour_limit THEN v_hour_start+interval '1 hour' ELSE (v_day_start+1)::timestamptz END);
 END IF;
 UPDATE public.ai_user_usage_windows SET hour_window_start=v_hour_start,hourly_count=v_hour_count+1,day_window_start=v_day_start,daily_count=v_day_count+1,updated_at=now()
 WHERE user_id=p_user_id AND subsystem_key=p_subsystem_key;
 RETURN jsonb_build_object('allowed',true,'hourly_remaining',GREATEST(0,v_hour_limit-v_hour_count-1),'daily_remaining',GREATEST(0,v_day_limit-v_day_count-1));
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_consume_user_quota(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_consume_user_quota(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.trg_ai_queue_notify_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE a record;
BEGIN
 IF NEW.status<>'queued' THEN RETURN NEW; END IF;
 FOR a IN SELECT p.id FROM public.profiles p
  WHERE p.account_status='active' AND (p.role='super_admin' OR EXISTS(
   SELECT 1 FROM public.role_permissions rp WHERE rp.role=p.role AND rp.resource IN('settings','*') AND rp.action IN('read','*')))
 LOOP
  PERFORM public.notify_user(a.id,'system','درخواست هوش مصنوعی در صف انتظار است',
   'درخواست جدید به دلیل نبود API فعال در صف قرار گرفت.','/admin/ai?queue='||NEW.id::text,NEW.id);
 END LOOP;
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.trg_ai_queue_notify_admin() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS trg_ai_queue_notify_admin ON public.ai_request_queue;
CREATE TRIGGER trg_ai_queue_notify_admin AFTER INSERT ON public.ai_request_queue FOR EACH ROW EXECUTE FUNCTION public.trg_ai_queue_notify_admin();
