-- Apply only with the matching web and Android clients after isolated QA.
BEGIN;
CREATE TABLE mf_next.active_application_session (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id),
 session_id uuid NOT NULL
);
ALTER TABLE mf_next.active_application_session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.active_application_session FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION mf_next.application_session_matches()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT EXISTS (
  SELECT 1 FROM mf_next.active_application_session active
  JOIN auth.sessions s ON s.id=active.session_id AND s.user_id=active.owner_id
  WHERE active.owner_id=auth.uid() AND s.id::text IS DISTINCT FROM auth.jwt()->>'session_id'
  AND (s.not_after IS NULL OR s.not_after>now())
  AND NOT EXISTS (SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=active.owner_id AND r.session_id=s.id)
 )
$$;
REVOKE ALL ON FUNCTION mf_next.application_session_matches() FROM PUBLIC,anon,authenticated,service_role;

DO $gate$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('mf_next.current_access_active()'::regprocedure) INTO STRICT definition;
 EXECUTE replace(definition,'FUNCTION mf_next.current_access_active()', 'FUNCTION mf_next.validated_auth_session()');
 REVOKE ALL ON FUNCTION mf_next.validated_auth_session() FROM PUBLIC,anon,authenticated,service_role;
 IF position('mf_next.private_access_active(auth.uid())' IN definition)=0 THEN
  RAISE EXCEPTION 'Unexpected access gate';
 END IF;
 EXECUTE replace(definition,'mf_next.private_access_active(auth.uid())',
  'mf_next.private_access_active(auth.uid()) AND mf_next.application_session_matches()');
END $gate$;
CREATE FUNCTION mf_next.claim_application_session(p_expected uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); sid uuid; previous uuid;
BEGIN
 IF NOT coalesce(mf_next.validated_auth_session(),false) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text||':application-session',0));
 IF NOT coalesce(mf_next.validated_auth_session(),false) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 SELECT s.id INTO previous FROM auth.sessions s
 LEFT JOIN mf_next.active_application_session active ON active.owner_id=uid AND active.session_id=s.id
 WHERE s.user_id=uid AND s.id<>sid
 AND (s.not_after IS NULL OR s.not_after>now())
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=uid AND r.session_id=s.id)
 AND NOT EXISTS(SELECT 1 FROM mf_next.active_application_session a WHERE a.owner_id=uid AND a.session_id=sid)
 ORDER BY (active.session_id IS NOT NULL) DESC,s.updated_at DESC NULLS LAST,s.id
 LIMIT 1;
 IF previous IS NOT NULL AND previous IS DISTINCT FROM p_expected THEN
  RETURN jsonb_build_object('status','occupied','previous',previous);
 END IF;
 IF p_expected IS NOT NULL AND previous IS DISTINCT FROM p_expected THEN
  RETURN jsonb_build_object('status','changed');
 END IF;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT uid,s.id FROM auth.sessions s WHERE s.user_id=uid AND s.id<>sid
 ON CONFLICT DO NOTHING;
 INSERT INTO mf_next.active_application_session(owner_id,session_id) VALUES(uid,sid)
 ON CONFLICT(owner_id) DO UPDATE SET session_id=excluded.session_id;
 RETURN jsonb_build_object('status','active');
END $$;
REVOKE ALL ON FUNCTION mf_next.claim_application_session(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION mf_next.claim_application_session(uuid) TO authenticated;
COMMIT;
