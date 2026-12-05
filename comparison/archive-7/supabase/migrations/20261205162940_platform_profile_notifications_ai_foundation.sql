-- Additive platform foundation migration.
-- Applied to the connected Supabase project on 2026-12-05.
-- Secrets are stored in Supabase Vault; plaintext keys are never stored in public tables.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text,
  ADD COLUMN IF NOT EXISTS birth_date date,
  ADD COLUMN IF NOT EXISTS gender text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{"in_app":true,"session":true,"message":true,"plan":true,"marketing":false}'::jsonb,
  ADD COLUMN IF NOT EXISTS privacy jsonb NOT NULL DEFAULT '{"show_avatar":true,"show_city":false}'::jsonb;

DO $x$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT profiles_first_name_len CHECK(first_name IS NULL OR char_length(first_name) BETWEEN 1 AND 80); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT profiles_last_name_len CHECK(last_name IS NULL OR char_length(last_name) BETWEEN 1 AND 80); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT profiles_gender_allowed CHECK(gender IS NULL OR gender IN ('female','male','other','prefer_not_to_say')); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT profiles_city_len CHECK(city IS NULL OR char_length(city) BETWEEN 1 AND 80); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.profiles ADD CONSTRAINT profiles_bio_len CHECK(bio IS NULL OR char_length(bio)<=600); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;

-- Users may edit profile fields, but never role, account kind/status or verification timestamps.
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE(full_name,avatar_url,username,phone,first_name,last_name,birth_date,gender,city,bio,notification_prefs,privacy)
ON public.profiles TO authenticated;

CREATE TABLE IF NOT EXISTS public.notifications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN('message','session_request','session_confirmed','session_rejected','session_cancelled','session_alternative','session_reminder','plan_assigned','plan_changed','test_assigned','test_completed','review_ready','ai_ready','system')),
 title text NOT NULL CHECK(char_length(title) BETWEEN 2 AND 160),
 body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 600),
 link text CHECK(link IS NULL OR char_length(link)<=300),
 related_id uuid,
 is_read boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON public.notifications(user_id,is_read) WHERE is_read=false;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notifications_owner_select ON public.notifications;
CREATE POLICY notifications_owner_select ON public.notifications FOR SELECT TO authenticated USING((SELECT auth.uid())=user_id);
DROP POLICY IF EXISTS notifications_owner_update ON public.notifications;
CREATE POLICY notifications_owner_update ON public.notifications FOR UPDATE TO authenticated USING((SELECT auth.uid())=user_id) WITH CHECK((SELECT auth.uid())=user_id);
DROP POLICY IF EXISTS notifications_owner_delete ON public.notifications;
CREATE POLICY notifications_owner_delete ON public.notifications FOR DELETE TO authenticated USING((SELECT auth.uid())=user_id);
REVOKE ALL ON public.notifications FROM anon,authenticated;
GRANT SELECT,DELETE ON public.notifications TO authenticated;
GRANT UPDATE(is_read) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;

CREATE OR REPLACE FUNCTION public.notify_user(p_user uuid,p_kind text,p_title text,p_body text,p_link text DEFAULT NULL,p_related uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_id uuid;
BEGIN
 IF p_user IS NULL THEN RETURN NULL; END IF;
 IF p_kind<>'message' THEN
  SELECT id INTO v_id FROM public.notifications
  WHERE user_id=p_user AND kind=p_kind AND COALESCE(link,'')=COALESCE(p_link,'')
   AND created_at>now()-interval '5 minutes'
  ORDER BY created_at DESC LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
 END IF;
 INSERT INTO public.notifications(user_id,kind,title,body,link,related_id)
 VALUES(p_user,p_kind,p_title,p_body,p_link,p_related) RETURNING id INTO v_id;
 RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.notify_user(uuid,text,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.notify_user(uuid,text,text,text,text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.my_notifications(p_limit int DEFAULT 30)
RETURNS SETOF public.notifications LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT * FROM public.notifications WHERE user_id=auth.uid() ORDER BY created_at DESC LIMIT GREATEST(1,LEAST(100,COALESCE(p_limit,30))); $fn$;
REVOKE ALL ON FUNCTION public.my_notifications(int) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_notifications(int) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_notification_read(p_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=''
AS $fn$ UPDATE public.notifications SET is_read=true WHERE id=p_id AND user_id=auth.uid(); $fn$;
REVOKE ALL ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=''
AS $fn$ UPDATE public.notifications SET is_read=true WHERE user_id=auth.uid() AND is_read=false; $fn$;
REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_unread_count()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object(
  'notifications',(SELECT count(*) FROM public.notifications WHERE user_id=auth.uid() AND is_read=false),
  'messages',(SELECT count(*) FROM public.counselor_messages m JOIN public.psychologist_clients r ON r.id=m.relationship_id WHERE m.read_at IS NULL AND m.sender_user_id<>auth.uid() AND (m.client_user_id=auth.uid() OR m.psychologist_user_id=auth.uid()) AND r.status='active'),
  'sessions_pending',(SELECT count(*) FROM public.counselor_sessions s WHERE s.status IN ('requested','alternative_proposed') AND (s.client_user_id=auth.uid() OR s.psychologist_user_id=auth.uid()))
 );
$fn$;
REVOKE ALL ON FUNCTION public.my_unread_count() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.my_unread_count() TO authenticated;

CREATE TABLE IF NOT EXISTS public.session_ratings(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 session_id uuid NOT NULL UNIQUE REFERENCES public.counselor_sessions(id) ON DELETE CASCADE,
 rater_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 psychologist_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 comment text CHECK(comment IS NULL OR char_length(comment)<=1000),
 is_visible boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_ratings_psy_idx ON public.session_ratings(psychologist_user_id,created_at DESC);
ALTER TABLE public.session_ratings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS session_ratings_rater ON public.session_ratings;
CREATE POLICY session_ratings_rater ON public.session_ratings FOR SELECT TO authenticated USING((SELECT auth.uid())=rater_user_id OR (SELECT auth.uid())=psychologist_user_id OR public.has_permission('psychologists','read'));
DROP POLICY IF EXISTS session_ratings_staff_update ON public.session_ratings;
CREATE POLICY session_ratings_staff_update ON public.session_ratings FOR UPDATE TO authenticated USING(public.has_permission('psychologists','write')) WITH CHECK(public.has_permission('psychologists','write'));
REVOKE ALL ON public.session_ratings FROM anon,authenticated;
GRANT SELECT ON public.session_ratings TO authenticated;
GRANT UPDATE(is_visible) ON public.session_ratings TO authenticated;
GRANT ALL ON public.session_ratings TO service_role;

CREATE OR REPLACE FUNCTION public.rate_session(p_session_id uuid,p_rating int,p_comment text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_session public.counselor_sessions%ROWTYPE; v_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 IF p_rating IS NULL OR p_rating<1 OR p_rating>5 THEN RAISE EXCEPTION 'rating_out_of_range'; END IF;
 SELECT * INTO v_session FROM public.counselor_sessions WHERE id=p_session_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'session_not_found'; END IF;
 IF v_session.client_user_id<>auth.uid() THEN RAISE EXCEPTION 'client_only' USING ERRCODE='42501'; END IF;
 IF v_session.status<>'completed' THEN RAISE EXCEPTION 'completed_session_required'; END IF;
 INSERT INTO public.session_ratings(session_id,rater_user_id,psychologist_user_id,rating,comment)
 VALUES(p_session_id,auth.uid(),v_session.psychologist_user_id,p_rating,NULLIF(trim(COALESCE(p_comment,'')),''))
 ON CONFLICT(session_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment,created_at=now(),is_visible=false
 RETURNING id INTO v_id;
 RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rate_session(uuid,int,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.rate_session(uuid,int,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.psychologist_public_rating(p_psychologist_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('avg',COALESCE(round(avg(r.rating)::numeric,2),0),'count',count(*),'dist',
 jsonb_build_object('5',count(*) FILTER(WHERE r.rating=5),'4',count(*) FILTER(WHERE r.rating=4),'3',count(*) FILTER(WHERE r.rating=3),'2',count(*) FILTER(WHERE r.rating=2),'1',count(*) FILTER(WHERE r.rating=1)))
 FROM public.session_ratings r JOIN public.psychologists p ON p.user_id=r.psychologist_user_id
 WHERE p.id=p_psychologist_id AND p.is_active=true AND p.verification_status='verified' AND r.is_visible=true;
$fn$;
REVOKE ALL ON FUNCTION public.psychologist_public_rating(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.psychologist_public_rating(uuid) TO anon,authenticated;

ALTER TABLE public.counselor_messages ADD COLUMN IF NOT EXISTS attachment_url text, ADD COLUMN IF NOT EXISTS attachment_kind text, ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
DO $x$ BEGIN ALTER TABLE public.counselor_messages ADD CONSTRAINT counselor_messages_attachment_url_check CHECK(attachment_url IS NULL OR attachment_url ~* '^https://'); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.counselor_messages ADD CONSTRAINT counselor_messages_attachment_kind_check CHECK(attachment_kind IS NULL OR attachment_kind IN ('image','file')); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;

ALTER TABLE public.counselor_sessions ADD COLUMN IF NOT EXISTS proposed_alternative_at timestamptz, ADD COLUMN IF NOT EXISTS proposed_alternative_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, ADD COLUMN IF NOT EXISTS proposed_alternative_note text, ADD COLUMN IF NOT EXISTS join_info text, ADD COLUMN IF NOT EXISTS contact_info text;
DO $x$ BEGIN ALTER TABLE public.counselor_sessions ADD CONSTRAINT counselor_sessions_proposed_note_check CHECK(proposed_alternative_note IS NULL OR char_length(proposed_alternative_note)<=600); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.counselor_sessions ADD CONSTRAINT counselor_sessions_join_info_check CHECK(join_info IS NULL OR char_length(join_info)<=600); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER TABLE public.counselor_sessions ADD CONSTRAINT counselor_sessions_contact_info_check CHECK(contact_info IS NULL OR char_length(contact_info)<=300); EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
ALTER TABLE public.counselor_sessions DROP CONSTRAINT IF EXISTS counselor_sessions_status_check;
ALTER TABLE public.counselor_sessions ADD CONSTRAINT counselor_sessions_status_check CHECK(status IN ('requested','confirmed','completed','cancelled','no_show','rejected','alternative_proposed'));

CREATE OR REPLACE FUNCTION public.prevent_session_overlap()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $fn$
DECLARE v_end timestamptz; v_conflict uuid;
BEGIN
 IF NEW.status NOT IN ('requested','confirmed','alternative_proposed') THEN RETURN NEW; END IF;
 v_end:=NEW.scheduled_at+(NEW.duration_minutes*interval '1 minute');
 PERFORM pg_advisory_xact_lock(1,hashtext(NEW.psychologist_user_id::text));
 PERFORM pg_advisory_xact_lock(2,hashtext(NEW.client_user_id::text));
 SELECT s.id INTO v_conflict FROM public.counselor_sessions s
 WHERE s.id<>COALESCE(NEW.id,'00000000-0000-0000-0000-000000000000'::uuid)
 AND s.status IN ('requested','confirmed','alternative_proposed')
 AND (s.psychologist_user_id=NEW.psychologist_user_id OR s.client_user_id=NEW.client_user_id)
 AND (
  tstzrange(s.scheduled_at,s.scheduled_at+(s.duration_minutes*interval '1 minute'),'[)') && tstzrange(NEW.scheduled_at,v_end,'[)')
  OR (s.proposed_alternative_at IS NOT NULL AND tstzrange(s.proposed_alternative_at,s.proposed_alternative_at+(s.duration_minutes*interval '1 minute'),'[)') && tstzrange(NEW.scheduled_at,v_end,'[)'))
  OR (NEW.proposed_alternative_at IS NOT NULL AND tstzrange(s.scheduled_at,s.scheduled_at+(s.duration_minutes*interval '1 minute'),'[)') && tstzrange(NEW.proposed_alternative_at,NEW.proposed_alternative_at+(NEW.duration_minutes*interval '1 minute'),'[)'))
  OR (NEW.proposed_alternative_at IS NOT NULL AND s.proposed_alternative_at IS NOT NULL AND tstzrange(s.proposed_alternative_at,s.proposed_alternative_at+(s.duration_minutes*interval '1 minute'),'[)') && tstzrange(NEW.proposed_alternative_at,NEW.proposed_alternative_at+(NEW.duration_minutes*interval '1 minute'),'[)'))
 ) LIMIT 1;
 IF v_conflict IS NOT NULL THEN RAISE EXCEPTION 'session_time_conflict' USING ERRCODE='23P01'; END IF;
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.prevent_session_overlap() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS trg_session_no_overlap ON public.counselor_sessions;
CREATE TRIGGER trg_session_no_overlap BEFORE INSERT OR UPDATE OF scheduled_at,duration_minutes,status,proposed_alternative_at,psychologist_user_id,client_user_id ON public.counselor_sessions FOR EACH ROW EXECUTE FUNCTION public.prevent_session_overlap();

CREATE OR REPLACE FUNCTION public.pro_propose_alternative(p_session_id uuid,p_new_at timestamptz,p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_uid uuid:=auth.uid(); s public.counselor_sessions%ROWTYPE;
BEGIN
 IF NOT public.is_verified_psychologist() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.counselor_sessions WHERE id=p_session_id AND psychologist_user_id=v_uid FOR UPDATE;
 IF s.id IS NULL THEN RAISE EXCEPTION 'session_not_found'; END IF;
 IF s.status NOT IN ('requested','confirmed') THEN RAISE EXCEPTION 'invalid_session_state'; END IF;
 IF p_new_at IS NULL OR p_new_at<=now()+interval '1 hour' THEN RAISE EXCEPTION 'alternative_must_be_future'; END IF;
 UPDATE public.counselor_sessions SET status='alternative_proposed',proposed_alternative_at=p_new_at,proposed_alternative_by=v_uid,proposed_alternative_note=NULLIF(btrim(COALESCE(p_note,'')),''),updated_at=now() WHERE id=s.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.pro_propose_alternative(uuid,timestamptz,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.pro_propose_alternative(uuid,timestamptz,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.client_respond_alternative(p_session_id uuid,p_accept boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_uid uuid:=auth.uid(); s public.counselor_sessions%ROWTYPE;
BEGIN
 SELECT * INTO s FROM public.counselor_sessions WHERE id=p_session_id AND client_user_id=v_uid FOR UPDATE;
 IF s.id IS NULL THEN RAISE EXCEPTION 'session_not_found'; END IF;
 IF s.status<>'alternative_proposed' OR s.proposed_alternative_at IS NULL THEN RAISE EXCEPTION 'no_active_alternative'; END IF;
 IF p_accept THEN
  UPDATE public.counselor_sessions SET scheduled_at=s.proposed_alternative_at,status='confirmed',proposed_alternative_at=NULL,proposed_alternative_by=NULL,proposed_alternative_note=NULL,updated_at=now() WHERE id=s.id;
 ELSE
  UPDATE public.counselor_sessions SET status='requested',proposed_alternative_at=NULL,proposed_alternative_by=NULL,proposed_alternative_note=NULL,updated_at=now() WHERE id=s.id;
 END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.client_respond_alternative(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.client_respond_alternative(uuid,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_counselor_message_notify()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_peer uuid; v_name text;
BEGIN
 IF NEW.sender_kind='system' THEN RETURN NEW; END IF;
 IF NEW.sender_user_id=NEW.psychologist_user_id THEN v_peer:=NEW.client_user_id; ELSE v_peer:=NEW.psychologist_user_id; END IF;
 SELECT COALESCE(full_name,'مشاور شما') INTO v_name FROM public.profiles WHERE id=NEW.sender_user_id;
 PERFORM public.notify_user(v_peer,'message','پیام جدید از '||COALESCE(v_name,'همراه شما'),left(NEW.body,120),'/account/messages?rel='||NEW.relationship_id::text,NEW.relationship_id);
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.trg_counselor_message_notify() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS trg_msg_notify ON public.counselor_messages;
CREATE TRIGGER trg_msg_notify AFTER INSERT ON public.counselor_messages FOR EACH ROW EXECUTE FUNCTION public.trg_counselor_message_notify();

CREATE OR REPLACE FUNCTION public.trg_session_notify()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
  PERFORM public.notify_user(NEW.psychologist_user_id,'session_request','درخواست جلسه‌ی جدید','درخواست جلسه برای '||to_char(NEW.scheduled_at,'YYYY-MM-DD HH24:MI'),'/pro/schedule',NEW.id);
  PERFORM public.notify_user(NEW.client_user_id,'session_request','درخواست جلسه ثبت شد','درخواست شما برای مشاور ارسال شد.','/account/sessions',NEW.id);
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  IF NEW.status='confirmed' THEN
   PERFORM public.notify_user(NEW.client_user_id,'session_confirmed','جلسه تأیید شد','جلسه‌ی شما تأیید شد: '||to_char(NEW.scheduled_at,'YYYY-MM-DD HH24:MI'),'/account/sessions',NEW.id);
  ELSIF NEW.status='rejected' THEN
   PERFORM public.notify_user(NEW.client_user_id,'session_rejected','درخواست جلسه رد شد',COALESCE(NEW.cancel_reason,'درخواست شما رد شد.'),'/account/sessions',NEW.id);
  ELSIF NEW.status='cancelled' THEN
   PERFORM public.notify_user(NEW.client_user_id,'session_cancelled','جلسه لغو شد',COALESCE(NEW.cancel_reason,'جلسه لغو شد.'),'/account/sessions',NEW.id);
   PERFORM public.notify_user(NEW.psychologist_user_id,'session_cancelled','جلسه لغو شد',COALESCE(NEW.cancel_reason,'جلسه لغو شد.'),'/pro/schedule',NEW.id);
  ELSIF NEW.status='alternative_proposed' THEN
   PERFORM public.notify_user(NEW.client_user_id,'session_alternative','زمان جایگزین پیشنهاد شد',COALESCE(NEW.proposed_alternative_note,'مشاور زمان جایگزینی پیشنهاد داده است.'),'/account/sessions',NEW.id);
  ELSIF NEW.status='completed' THEN
   PERFORM public.notify_user(NEW.client_user_id,'system','جلسه برگزار شد','می‌توانید نظر و امتیاز خود را ثبت کنید.','/account/sessions',NEW.id);
  END IF;
 END IF;
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.trg_session_notify() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS trg_session_notify ON public.counselor_sessions;
CREATE TRIGGER trg_session_notify AFTER INSERT OR UPDATE ON public.counselor_sessions FOR EACH ROW EXECUTE FUNCTION public.trg_session_notify();

CREATE OR REPLACE FUNCTION public.trg_reminder_notify()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM public.notify_user(NEW.client_user_id,'session_reminder','یادآوری جلسه',NEW.message,'/account/sessions',NEW.session_id);
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.trg_reminder_notify() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS trg_reminder_notify ON public.counselor_session_reminders;
CREATE TRIGGER trg_reminder_notify AFTER INSERT ON public.counselor_session_reminders FOR EACH ROW EXECUTE FUNCTION public.trg_reminder_notify();

INSERT INTO storage.buckets(id,name,public,file_size_limit)
VALUES('chat-attachments','chat-attachments',false,10485760)
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=10485760;
DROP POLICY IF EXISTS chat_attachments_participant_read ON storage.objects;
CREATE POLICY chat_attachments_participant_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='chat-attachments' AND EXISTS(
 SELECT 1 FROM public.psychologist_clients r JOIN public.client_consents c ON c.relationship_id=r.id
 WHERE r.id::text=(storage.foldername(name))[1] AND auth.uid() IN(r.client_user_id,r.psychologist_user_id) AND r.status='active' AND c.status='granted' AND c.scope_messaging=true));
DROP POLICY IF EXISTS chat_attachments_owner_insert ON storage.objects;
CREATE POLICY chat_attachments_owner_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='chat-attachments' AND (storage.foldername(name))[2]=auth.uid()::text AND EXISTS(
 SELECT 1 FROM public.psychologist_clients r JOIN public.client_consents c ON c.relationship_id=r.id
 WHERE r.id::text=(storage.foldername(name))[1] AND auth.uid() IN(r.client_user_id,r.psychologist_user_id) AND r.status='active' AND c.status='granted' AND c.scope_messaging=true));
DROP POLICY IF EXISTS chat_attachments_owner_update ON storage.objects;
CREATE POLICY chat_attachments_owner_update ON storage.objects FOR UPDATE TO authenticated USING(bucket_id='chat-attachments' AND (storage.foldername(name))[2]=auth.uid()::text AND EXISTS(
 SELECT 1 FROM public.psychologist_clients r JOIN public.client_consents c ON c.relationship_id=r.id WHERE r.id::text=(storage.foldername(name))[1] AND auth.uid() IN(r.client_user_id,r.psychologist_user_id) AND r.status='active' AND c.status='granted' AND c.scope_messaging=true))
WITH CHECK(bucket_id='chat-attachments' AND (storage.foldername(name))[2]=auth.uid()::text AND EXISTS(
 SELECT 1 FROM public.psychologist_clients r JOIN public.client_consents c ON c.relationship_id=r.id WHERE r.id::text=(storage.foldername(name))[1] AND auth.uid() IN(r.client_user_id,r.psychologist_user_id) AND r.status='active' AND c.status='granted' AND c.scope_messaging=true));
DROP POLICY IF EXISTS chat_attachments_owner_delete ON storage.objects;
CREATE POLICY chat_attachments_owner_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='chat-attachments' AND (storage.foldername(name))[2]=auth.uid()::text AND EXISTS(
 SELECT 1 FROM public.psychologist_clients r JOIN public.client_consents c ON c.relationship_id=r.id WHERE r.id::text=(storage.foldername(name))[1] AND auth.uid() IN(r.client_user_id,r.psychologist_user_id) AND r.status='active' AND c.status='granted' AND c.scope_messaging=true));

DO $x$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications; EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.counselor_messages; EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.counselor_sessions; EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.counselor_session_reminders; EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.counselor_paths; EXCEPTION WHEN duplicate_object THEN NULL; END $x$;
DO $x$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.counselor_path_events; EXCEPTION WHEN duplicate_object THEN NULL; END $x$;

-- AI subsystem registry and dynamic provider credentials. A credential is provider-level,
-- while models and independent rotation cursors belong to pools.
CREATE TABLE IF NOT EXISTS public.ai_subsystems(
 key text PRIMARY KEY CHECK(key IN('assistant','test_interpret','ai_counsel')),
 display_name text NOT NULL,
 is_enabled boolean NOT NULL DEFAULT true,
 execution_order jsonb NOT NULL DEFAULT '[]'::jsonb,
 cooldown_hours integer NOT NULL DEFAULT 12 CHECK(cooldown_hours BETWEEN 1 AND 72),
 max_retries smallint NOT NULL DEFAULT 1 CHECK(max_retries BETWEEN 0 AND 5),
 system_prompt text,
 prompt_version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.ai_credentials(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(char_length(name) BETWEEN 2 AND 120),
 provider text NOT NULL CHECK(provider IN('google','groq')),
 secret_id uuid,
 masked_preview text NOT NULL DEFAULT 'کلید ثبت نشده',
 is_active boolean NOT NULL DEFAULT false,
 health text NOT NULL DEFAULT 'disabled' CHECK(health IN('ok','error','cooldown','disabled','unknown')),
 consec_errors integer NOT NULL DEFAULT 0,
 rate_limited_until timestamptz,
 last_used_at timestamptz,
 last_error_at timestamptz,
 last_error text,
 total_requests bigint NOT NULL DEFAULT 0,
 total_ok bigint NOT NULL DEFAULT 0,
 total_errors bigint NOT NULL DEFAULT 0,
 total_rate_limits bigint NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider,name),
 CHECK(is_active=false OR secret_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ai_credentials_provider_active_idx ON public.ai_credentials(provider,is_active);
CREATE TABLE IF NOT EXISTS public.ai_pools(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 subsystem_key text NOT NULL REFERENCES public.ai_subsystems(key) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN('google','groq')),
 model text NOT NULL CHECK(model IN('gemini-live','flash-lite','gpt-oss-120b','gpt-oss-20b')),
 display_name text NOT NULL,
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(subsystem_key,provider,model)
);
CREATE TABLE IF NOT EXISTS public.ai_pool_members(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 pool_id uuid NOT NULL REFERENCES public.ai_pools(id) ON DELETE CASCADE,
 credential_id uuid NOT NULL REFERENCES public.ai_credentials(id) ON DELETE CASCADE,
 sort_order integer NOT NULL DEFAULT 0,
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(pool_id,credential_id)
);
CREATE INDEX IF NOT EXISTS ai_pool_members_order_idx ON public.ai_pool_members(pool_id,sort_order,created_at);
CREATE TABLE IF NOT EXISTS public.ai_rotation_state(
 pool_id uuid PRIMARY KEY REFERENCES public.ai_pools(id) ON DELETE CASCADE,
 last_position integer NOT NULL DEFAULT -1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.ai_request_logs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 subsystem_key text NOT NULL,
 pool_id uuid REFERENCES public.ai_pools(id) ON DELETE SET NULL,
 credential_id uuid REFERENCES public.ai_credentials(id) ON DELETE SET NULL,
 model text,
 status text NOT NULL CHECK(status IN('ok','error','rate_limited','queued','auth_error')),
 latency_ms integer,
 prompt_chars integer,
 error_code text,
 user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_logs_subsystem_idx ON public.ai_request_logs(subsystem_key,created_at DESC);
CREATE INDEX IF NOT EXISTS ai_logs_credential_idx ON public.ai_request_logs(credential_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.ai_request_queue(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 subsystem_key text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN('queued','processing','done','expired','failed')),
 attempts integer NOT NULL DEFAULT 0,
 next_run_at timestamptz NOT NULL DEFAULT now(),
 last_error text,
 user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_queue_ready_idx ON public.ai_request_queue(subsystem_key,status,next_run_at,created_at);
CREATE TABLE IF NOT EXISTS public.ai_prompts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 subsystem_key text NOT NULL REFERENCES public.ai_subsystems(key) ON DELETE CASCADE,
 name text NOT NULL,
 content text NOT NULL,
 version integer NOT NULL DEFAULT 1,
 is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ai_subsystems ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_pool_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_rotation_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_request_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_request_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_prompts ENABLE ROW LEVEL SECURITY;
DO $x$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['ai_subsystems','ai_credentials','ai_pools','ai_pool_members','ai_rotation_state','ai_request_logs','ai_request_queue','ai_prompts'] LOOP
  EXECUTE format('DROP POLICY IF EXISTS ai_admin_read ON public.%I',t);
  EXECUTE format('CREATE POLICY ai_admin_read ON public.%I FOR SELECT TO authenticated USING (public.has_permission(''settings'',''read''))',t);
 END LOOP;
END $x$;
DO $x$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['ai_subsystems','ai_pools','ai_pool_members','ai_prompts'] LOOP
  EXECUTE format('DROP POLICY IF EXISTS ai_admin_write ON public.%I',t);
  EXECUTE format('CREATE POLICY ai_admin_write ON public.%I FOR ALL TO authenticated USING (public.has_permission(''settings'',''write'')) WITH CHECK (public.has_permission(''settings'',''write''))',t);
 END LOOP;
END $x$;
DROP POLICY IF EXISTS ai_credentials_admin_update ON public.ai_credentials;
CREATE POLICY ai_credentials_admin_update ON public.ai_credentials FOR UPDATE TO authenticated USING(public.has_permission('settings','write')) WITH CHECK(public.has_permission('settings','write'));
DROP POLICY IF EXISTS ai_queue_admin_update ON public.ai_request_queue;
CREATE POLICY ai_queue_admin_update ON public.ai_request_queue FOR UPDATE TO authenticated USING(public.has_permission('settings','write')) WITH CHECK(public.has_permission('settings','write'));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.ai_subsystems,public.ai_pools,public.ai_pool_members,public.ai_prompts TO authenticated;
GRANT SELECT ON public.ai_rotation_state,public.ai_request_logs TO authenticated;
GRANT SELECT(id,name,provider,masked_preview,is_active,health,consec_errors,rate_limited_until,last_used_at,last_error_at,last_error,total_requests,total_ok,total_errors,total_rate_limits,created_at,updated_at) ON public.ai_credentials TO authenticated;
GRANT UPDATE(name,is_active) ON public.ai_credentials TO authenticated;
GRANT SELECT(id,subsystem_key,status,attempts,next_run_at,last_error,user_id,created_at) ON public.ai_request_queue TO authenticated;
GRANT UPDATE(status,attempts,next_run_at) ON public.ai_request_queue TO authenticated;
GRANT ALL ON public.ai_subsystems,public.ai_credentials,public.ai_pools,public.ai_pool_members,public.ai_rotation_state,public.ai_request_logs,public.ai_request_queue,public.ai_prompts TO service_role;

INSERT INTO public.ai_subsystems(key,display_name,is_enabled,execution_order,cooldown_hours,max_retries) VALUES
 ('assistant','دستیار هوشمند (Gemini Live انحصاری)',true,'["gemini-live"]'::jsonb,12,1),
 ('test_interpret','تفسیر آزمون‌ها',true,'["flash-lite","gpt-oss-120b","gpt-oss-20b"]'::jsonb,12,1),
 ('ai_counsel','مشاوره هوش مصنوعی',true,'["flash-lite","gpt-oss-120b","gpt-oss-20b"]'::jsonb,12,1)
ON CONFLICT(key) DO UPDATE SET display_name=EXCLUDED.display_name;
INSERT INTO public.ai_pools(subsystem_key,provider,model,display_name,is_active) VALUES
 ('assistant','google','gemini-live','دستیار · Gemini Live',true),
 ('test_interpret','google','flash-lite','تفسیر · Flash-Lite',true),
 ('test_interpret','groq','gpt-oss-120b','تفسیر · GPT-OSS-120B',true),
 ('test_interpret','groq','gpt-oss-20b','تفسیر · GPT-OSS-20B',true),
 ('ai_counsel','google','flash-lite','مشاوره · Flash-Lite',true),
 ('ai_counsel','groq','gpt-oss-120b','مشاوره · GPT-OSS-120B',true),
 ('ai_counsel','groq','gpt-oss-20b','مشاوره · GPT-OSS-20B',true)
ON CONFLICT(subsystem_key,provider,model) DO NOTHING;
INSERT INTO public.ai_credentials(name,provider,secret_id,masked_preview,is_active,health)
SELECT 'Google AI Studio '||lpad(g::text,2,'0'),'google',NULL,'کلید ثبت نشده',false,'disabled' FROM generate_series(1,7) g
ON CONFLICT(provider,name) DO NOTHING;
INSERT INTO public.ai_credentials(name,provider,secret_id,masked_preview,is_active,health)
SELECT 'Groq Organization '||lpad(g::text,2,'0'),'groq',NULL,'کلید ثبت نشده',false,'disabled' FROM generate_series(1,8) g
ON CONFLICT(provider,name) DO NOTHING;
INSERT INTO public.ai_pool_members(pool_id,credential_id,sort_order,is_active)
SELECT p.id,c.id,substring(c.name from '[0-9]+$')::int,true FROM public.ai_pools p JOIN public.ai_credentials c ON c.provider='google'
WHERE p.provider='google' ON CONFLICT(pool_id,credential_id) DO NOTHING;
INSERT INTO public.ai_pool_members(pool_id,credential_id,sort_order,is_active)
SELECT p.id,c.id,substring(c.name from '[0-9]+$')::int,true FROM public.ai_pools p JOIN public.ai_credentials c ON c.provider='groq'
WHERE p.provider='groq' ON CONFLICT(pool_id,credential_id) DO NOTHING;
INSERT INTO public.ai_rotation_state(pool_id,last_position)
SELECT id,-1 FROM public.ai_pools ON CONFLICT(pool_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.ai_admin_create_credential(p_name text,p_provider text,p_api_key text,p_pool_ids uuid[] DEFAULT ARRAY[]::uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_id uuid:=gen_random_uuid(); v_secret_id uuid; v_pool uuid; v_order int;
BEGIN
 IF NOT public.has_permission('settings','write') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF p_provider NOT IN('google','groq') OR char_length(trim(COALESCE(p_name,''))) NOT BETWEEN 2 AND 120 OR char_length(trim(COALESCE(p_api_key,''))) NOT BETWEEN 12 AND 4096 THEN RAISE EXCEPTION 'invalid_credential_input'; END IF;
 IF cardinality(COALESCE(p_pool_ids,ARRAY[]::uuid[]))>0 AND (SELECT count(*) FROM public.ai_pools WHERE id=ANY(p_pool_ids) AND provider=p_provider)<>cardinality(p_pool_ids) THEN RAISE EXCEPTION 'pool_provider_mismatch'; END IF;
 v_secret_id:=vault.create_secret(trim(p_api_key),'ai-credential-'||v_id::text,'AI provider credential: '||trim(p_name),NULL);
 INSERT INTO public.ai_credentials(id,name,provider,secret_id,masked_preview,is_active,health)
 VALUES(v_id,trim(p_name),p_provider,v_secret_id,CASE WHEN char_length(p_api_key)>8 THEN left(p_api_key,4)||'••••'||right(p_api_key,3) ELSE '••••' END,true,'unknown');
 FOREACH v_pool IN ARRAY COALESCE(p_pool_ids,ARRAY[]::uuid[]) LOOP
  SELECT COALESCE(max(sort_order),0)+10 INTO v_order FROM public.ai_pool_members WHERE pool_id=v_pool;
  INSERT INTO public.ai_pool_members(pool_id,credential_id,sort_order,is_active) VALUES(v_pool,v_id,v_order,true) ON CONFLICT(pool_id,credential_id) DO NOTHING;
 END LOOP;
 RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_admin_create_credential(text,text,text,uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_admin_create_credential(text,text,text,uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_admin_rotate_credential_secret(p_credential_id uuid,p_api_key text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_secret_id uuid; v_name text;
BEGIN
 IF NOT public.has_permission('settings','write') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF char_length(trim(COALESCE(p_api_key,''))) NOT BETWEEN 12 AND 4096 THEN RAISE EXCEPTION 'invalid_api_key'; END IF;
 SELECT secret_id,name INTO v_secret_id,v_name FROM public.ai_credentials WHERE id=p_credential_id FOR UPDATE;
 IF NOT FOUND OR v_secret_id IS NULL THEN RAISE EXCEPTION 'credential_not_found'; END IF;
 PERFORM vault.update_secret(v_secret_id,trim(p_api_key),'ai-credential-'||p_credential_id::text,'Rotated AI provider credential: '||v_name,NULL);
 UPDATE public.ai_credentials SET masked_preview=left(p_api_key,4)||'••••'||right(p_api_key,3),is_active=true,health='unknown',consec_errors=0,rate_limited_until=NULL,last_error=NULL,updated_at=now() WHERE id=p_credential_id;
 RETURN left(p_api_key,4)||'••••'||right(p_api_key,3);
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_admin_rotate_credential_secret(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_admin_rotate_credential_secret(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_get_secret(p_secret_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_secret text;
BEGIN
 IF COALESCE(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE id=p_secret_id;
 RETURN v_secret;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_get_secret(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_get_secret(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_validate_pool_member()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $fn$
DECLARE v_provider text; v_pool_provider text;
BEGIN
 SELECT provider INTO v_provider FROM public.ai_credentials WHERE id=NEW.credential_id;
 SELECT provider INTO v_pool_provider FROM public.ai_pools WHERE id=NEW.pool_id;
 IF v_provider IS NULL OR v_pool_provider IS NULL OR v_provider<>v_pool_provider THEN RAISE EXCEPTION 'pool_provider_mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_validate_pool_member() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS trg_ai_validate_pool_member ON public.ai_pool_members;
CREATE TRIGGER trg_ai_validate_pool_member BEFORE INSERT OR UPDATE OF pool_id,credential_id ON public.ai_pool_members FOR EACH ROW EXECUTE FUNCTION public.ai_validate_pool_member();

CREATE OR REPLACE FUNCTION public.ai_acquire_slot(p_pool_id uuid)
RETURNS TABLE(credential_id uuid,secret_id uuid,provider text,model text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_pos int; v_total int; v_step int; v_idx int; v_c record; v_pool_active boolean;
BEGIN
 IF COALESCE(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT is_active INTO v_pool_active FROM public.ai_pools WHERE id=p_pool_id;
 IF NOT COALESCE(v_pool_active,false) THEN RETURN; END IF;
 INSERT INTO public.ai_rotation_state(pool_id,last_position) VALUES(p_pool_id,-1) ON CONFLICT(pool_id) DO NOTHING;
 SELECT last_position INTO v_pos FROM public.ai_rotation_state WHERE pool_id=p_pool_id FOR UPDATE;
 SELECT count(*) INTO v_total FROM public.ai_pool_members WHERE pool_id=p_pool_id;
 IF COALESCE(v_total,0)=0 THEN RETURN; END IF;
 FOR v_step IN 1..v_total LOOP
  v_idx:=(COALESCE(v_pos,-1)+v_step)%v_total;
  SELECT m.is_active AS member_active,c.id,c.secret_id,c.provider,c.is_active AS credential_active,c.rate_limited_until,p.model INTO v_c
  FROM public.ai_pool_members m JOIN public.ai_credentials c ON c.id=m.credential_id JOIN public.ai_pools p ON p.id=m.pool_id
  WHERE m.pool_id=p_pool_id ORDER BY m.sort_order,m.created_at,c.created_at,c.id OFFSET v_idx LIMIT 1;
  IF v_c.id IS NOT NULL AND v_c.member_active AND v_c.credential_active AND v_c.secret_id IS NOT NULL AND (v_c.rate_limited_until IS NULL OR v_c.rate_limited_until<=now()) THEN
   UPDATE public.ai_rotation_state SET last_position=v_idx,updated_at=now() WHERE pool_id=p_pool_id;
   UPDATE public.ai_credentials SET last_used_at=now(),total_requests=total_requests+1,updated_at=now() WHERE id=v_c.id;
   credential_id:=v_c.id; secret_id:=v_c.secret_id; provider:=v_c.provider; model:=v_c.model; RETURN NEXT; RETURN;
  END IF;
 END LOOP;
 RETURN;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_acquire_slot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_acquire_slot(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_report_result(p_credential_id uuid,p_pool_id uuid,p_status text,p_error text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_cooldown int:=12;
BEGIN
 IF COALESCE(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT s.cooldown_hours INTO v_cooldown FROM public.ai_pools p JOIN public.ai_subsystems s ON s.key=p.subsystem_key WHERE p.id=p_pool_id;
 IF p_status='ok' THEN
  UPDATE public.ai_credentials SET total_ok=total_ok+1,consec_errors=0,health='ok',last_error=NULL,updated_at=now() WHERE id=p_credential_id;
 ELSIF p_status='rate_limited' THEN
  UPDATE public.ai_credentials SET total_rate_limits=total_rate_limits+1,total_errors=total_errors+1,rate_limited_until=now()+(COALESCE(v_cooldown,12)*interval '1 hour'),health='cooldown',last_error_at=now(),last_error=left(COALESCE(p_error,'rate_limited'),500),updated_at=now() WHERE id=p_credential_id;
 ELSIF p_status='auth_error' THEN
  UPDATE public.ai_credentials SET is_active=false,health='error',total_errors=total_errors+1,consec_errors=consec_errors+1,last_error_at=now(),last_error=left(COALESCE(p_error,'auth_error'),500),updated_at=now() WHERE id=p_credential_id;
 ELSE
  UPDATE public.ai_credentials SET total_errors=total_errors+1,consec_errors=consec_errors+1,health=CASE WHEN consec_errors+1>=5 THEN 'error' ELSE health END,last_error_at=now(),last_error=left(COALESCE(p_error,'upstream_error'),500),updated_at=now() WHERE id=p_credential_id;
 END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_report_result(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_report_result(uuid,uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_claim_queue_item()
RETURNS TABLE(id uuid,subsystem_key text,payload jsonb,attempts integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_id uuid;
BEGIN
 IF COALESCE(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT q.id INTO v_id FROM public.ai_request_queue q WHERE q.status='queued' AND q.next_run_at<=now()
 ORDER BY q.next_run_at,q.created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF v_id IS NULL THEN RETURN; END IF;
 UPDATE public.ai_request_queue q SET status='processing',attempts=q.attempts+1 WHERE q.id=v_id;
 RETURN QUERY SELECT q.id,q.subsystem_key,q.payload,q.attempts FROM public.ai_request_queue q WHERE q.id=v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_claim_queue_item() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_claim_queue_item() TO service_role;

CREATE OR REPLACE FUNCTION public.ai_finish_queue_item(p_id uuid,p_status text,p_error text DEFAULT NULL,p_next_run_at timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF COALESCE(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF p_status NOT IN('done','queued','expired','failed') THEN RAISE EXCEPTION 'invalid_queue_status'; END IF;
 UPDATE public.ai_request_queue SET status=p_status,last_error=left(p_error,500),next_run_at=COALESCE(p_next_run_at,next_run_at) WHERE id=p_id AND status='processing';
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_finish_queue_item(uuid,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ai_finish_queue_item(uuid,text,text,timestamptz) TO service_role;
