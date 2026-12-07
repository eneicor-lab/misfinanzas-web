BEGIN;
CREATE TABLE mf_next.emergency_recovery (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id),
 code_digest bytea NOT NULL CHECK(octet_length(code_digest)=32),
 session_id uuid,
 old_factors uuid[]
);
ALTER TABLE mf_next.emergency_recovery ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.emergency_recovery FROM PUBLIC,anon,authenticated;

CREATE FUNCTION mf_next.issue_emergency_recovery(p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501';
 END IF;
 IF p_code IS NULL OR p_code !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid recovery code'; END IF;
 INSERT INTO mf_next.emergency_recovery(owner_id,code_digest)
 VALUES(auth.uid(),sha256(convert_to(p_code,'UTF8')))
 ON CONFLICT(owner_id) DO UPDATE SET code_digest=excluded.code_digest
 WHERE mf_next.emergency_recovery.session_id IS NULL;
 RETURN FOUND;
END $$;

CREATE FUNCTION mf_next.emergency_recovery_pending()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM mf_next.emergency_recovery r WHERE owner_id=auth.uid() AND r.session_id IS NOT NULL)
$$;

CREATE FUNCTION mf_next.begin_emergency_recovery(p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); sid uuid; existing mf_next.emergency_recovery%ROWTYPE;
BEGIN
 SELECT s.id INTO sid FROM auth.sessions s WHERE s.user_id=uid AND s.id::text=auth.jwt()->>'session_id'
 AND (s.not_after IS NULL OR s.not_after>now())
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=uid AND r.session_id=s.id);
 IF sid IS NULL OR NOT mf_next.private_access_active(uid) OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal1'
 OR p_code IS NULL OR p_code !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid recovery proof' USING ERRCODE='42501';
 END IF;
 SELECT * INTO existing FROM mf_next.emergency_recovery WHERE owner_id=uid FOR UPDATE;
 IF NOT FOUND OR existing.code_digest<>sha256(convert_to(p_code,'UTF8')) THEN
  RAISE EXCEPTION 'Invalid recovery proof' USING ERRCODE='42501';
 END IF;
 IF existing.session_id IS NULL THEN
  SELECT coalesce(array_agg(id),'{}'::uuid[]) INTO existing.old_factors FROM auth.mfa_factors WHERE user_id=uid;
 END IF;
 UPDATE mf_next.emergency_recovery SET session_id=sid,old_factors=existing.old_factors WHERE owner_id=uid;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT user_id,id FROM auth.sessions WHERE user_id=uid AND id<>sid ON CONFLICT DO NOTHING;
 RETURN jsonb_build_object('owner',uid,'factors',existing.old_factors);
END $$;

CREATE FUNCTION mf_next.emergency_recovery_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT EXISTS(SELECT 1 FROM mf_next.emergency_recovery r WHERE owner_id=auth.uid() AND session_id IS NOT NULL)
 OR EXISTS(SELECT 1 FROM mf_next.emergency_recovery r WHERE r.owner_id=auth.uid()
  AND r.session_id::text=auth.jwt()->>'session_id' AND auth.jwt()->>'aal'='aal2'
  AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=r.owner_id AND f.id=ANY(r.old_factors)))
$$;
REVOKE ALL ON FUNCTION mf_next.emergency_recovery_access() FROM PUBLIC,anon,authenticated;

DO $gate$
DECLARE definition text; anchor text; 
BEGIN
 SELECT pg_get_functiondef('mf_next.current_access_active()'::regprocedure) INTO STRICT definition;
 anchor:='mf_next.private_access_active(auth.uid())';
 IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'Unexpected session gate'; END IF;
 EXECUTE replace(definition,anchor,anchor||
 ' AND mf_next.emergency_recovery_access()');
END $gate$;

CREATE FUNCTION mf_next.finish_emergency_recovery()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified replacement factor required' USING ERRCODE='42501';
 END IF;
 DELETE FROM mf_next.emergency_recovery r WHERE r.owner_id=auth.uid()
 AND r.session_id::text=auth.jwt()->>'session_id'
 AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=r.owner_id AND f.status='verified' AND NOT f.id=ANY(r.old_factors))
 AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=r.owner_id AND f.id=ANY(r.old_factors));
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.issue_emergency_recovery(text),mf_next.emergency_recovery_pending(),
 mf_next.begin_emergency_recovery(text),mf_next.finish_emergency_recovery() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mf_next.issue_emergency_recovery(text),mf_next.emergency_recovery_pending(),
 mf_next.begin_emergency_recovery(text),mf_next.finish_emergency_recovery() TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
