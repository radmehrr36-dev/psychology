-- Let the admin safely populate the pre-seeded credential placeholders as well as rotate existing Vault secrets.
CREATE OR REPLACE FUNCTION public.ai_admin_rotate_credential_secret(p_credential_id uuid,p_api_key text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_secret_id uuid; v_name text; v_provider text; v_mask text;
BEGIN
 IF NOT public.has_permission('settings','write') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF char_length(trim(COALESCE(p_api_key,''))) NOT BETWEEN 12 AND 4096 THEN RAISE EXCEPTION 'invalid_api_key'; END IF;
 SELECT secret_id,name,provider INTO v_secret_id,v_name,v_provider FROM public.ai_credentials WHERE id=p_credential_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'credential_not_found'; END IF;
 IF v_secret_id IS NULL THEN
  v_secret_id:=vault.create_secret(trim(p_api_key),'ai-credential-'||p_credential_id::text,'AI provider credential: '||v_name,NULL);
 ELSE
  PERFORM vault.update_secret(v_secret_id,trim(p_api_key),'ai-credential-'||p_credential_id::text,'Rotated AI provider credential: '||v_name,NULL);
 END IF;
 v_mask:=CASE WHEN char_length(p_api_key)>8 THEN left(p_api_key,4)||'••••'||right(p_api_key,3) ELSE '••••' END;
 UPDATE public.ai_credentials SET secret_id=v_secret_id,masked_preview=v_mask,is_active=true,health='unknown',
  consec_errors=0,rate_limited_until=NULL,last_error=NULL,updated_at=now() WHERE id=p_credential_id;
 RETURN v_mask;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ai_admin_rotate_credential_secret(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ai_admin_rotate_credential_secret(uuid,text) TO authenticated;
