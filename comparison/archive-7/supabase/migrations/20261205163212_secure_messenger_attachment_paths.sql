-- Store private message attachments as Storage object paths, not long-lived signed URLs.
ALTER TABLE public.counselor_messages ADD COLUMN IF NOT EXISTS attachment_path text;
DO $x$ BEGIN
 ALTER TABLE public.counselor_messages ADD CONSTRAINT counselor_messages_attachment_path_check
 CHECK(attachment_path IS NULL OR (char_length(attachment_path)<=500 AND attachment_path !~ '(^/|(^|/)\.\.(\/|$))'));
EXCEPTION WHEN duplicate_object THEN NULL; END $x$;

CREATE OR REPLACE FUNCTION public.send_counselor_attachment(
 p_relationship_id uuid,p_attachment_path text,p_attachment_kind text,p_caption text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_uid uuid:=auth.uid(); rel public.psychologist_clients%ROWTYPE; c public.client_consents%ROWTYPE; v_kind text; v_body text; v_id uuid;
BEGIN
 IF v_uid IS NULL OR NOT public.pro_account_ok() THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 IF p_attachment_kind NOT IN('image','file') THEN RAISE EXCEPTION 'invalid_attachment_kind' USING ERRCODE='22023'; END IF;
 IF p_attachment_path IS NULL OR char_length(p_attachment_path)>500 OR p_attachment_path NOT LIKE p_relationship_id::text||'/'||v_uid::text||'/%' THEN RAISE EXCEPTION 'invalid_attachment_path' USING ERRCODE='42501'; END IF;
 SELECT * INTO rel FROM public.psychologist_clients WHERE id=p_relationship_id;
 IF rel.id IS NULL OR rel.status<>'active' THEN RAISE EXCEPTION 'relationship_not_active' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.client_consents WHERE relationship_id=rel.id AND status='granted' AND revoked_at IS NULL;
 IF c.id IS NULL OR NOT c.scope_messaging THEN RAISE EXCEPTION 'messaging_consent_required' USING ERRCODE='42501'; END IF;
 IF rel.psychologist_user_id=v_uid AND public.is_verified_psychologist() THEN v_kind:='psychologist';
 ELSIF rel.client_user_id=v_uid AND public.is_active_client_user() THEN v_kind:='client';
 ELSE RAISE EXCEPTION 'conversation_access_denied' USING ERRCODE='42501'; END IF;
 v_body:=CASE WHEN p_attachment_kind='image' THEN 'تصویر پیوست شد' ELSE 'فایل پیوست شد' END;
 IF NULLIF(btrim(COALESCE(p_caption,'')),'') IS NOT NULL THEN v_body:=v_body||' — '||left(btrim(p_caption),300); END IF;
 INSERT INTO public.counselor_messages(relationship_id,psychologist_user_id,client_user_id,sender_user_id,sender_kind,body,attachment_path,attachment_kind)
 VALUES(rel.id,rel.psychologist_user_id,rel.client_user_id,v_uid,v_kind,v_body,p_attachment_path,p_attachment_kind)
 RETURNING id INTO v_id;
 UPDATE public.psychologist_clients SET last_interaction_at=now() WHERE id=rel.id;
 RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.send_counselor_attachment(uuid,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.send_counselor_attachment(uuid,text,text,text) TO authenticated;

UPDATE storage.buckets SET public=false,file_size_limit=10485760,allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp','application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'] WHERE id='chat-attachments';
