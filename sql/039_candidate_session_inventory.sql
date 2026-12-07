-- Candidate owner-scoped session inventory and targeted revocation.
-- Requires 036. No client grants until MFA and complete server gates are validated.
BEGIN;
CREATE OR REPLACE FUNCTION mf_next.personal_session_inventory()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
 'sessionId',s.id,'current',s.id::text=auth.jwt()->>'session_id',
 'createdAt',s.created_at,'revoked',r.session_id IS NOT NULL)
 ORDER BY s.created_at DESC)
 FROM auth.sessions s LEFT JOIN mf_next.revoked_session r
 ON r.owner_id=s.user_id AND r.session_id=s.id WHERE s.user_id=auth.uid()),'[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION mf_next.revoke_personal_session(p_session uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
 RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501'; END IF;
 IF p_session IS NULL OR p_session::text=auth.jwt()->>'session_id' THEN RETURN false; END IF;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT s.user_id,s.id FROM auth.sessions s WHERE s.user_id=auth.uid() AND s.id=p_session
 ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM mf_next.revoked_session WHERE owner_id=auth.uid() AND session_id=p_session);
END $$;
REVOKE ALL ON FUNCTION mf_next.personal_session_inventory(),mf_next.revoke_personal_session(uuid) FROM PUBLIC,anon,authenticated;
COMMIT;
