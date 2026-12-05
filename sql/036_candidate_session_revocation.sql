-- Candidate session-level revocation, not yet device enrollment or MFA.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.revoked_session (
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 session_id uuid NOT NULL,
 revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,session_id)
);
ALTER TABLE mf_next.revoked_session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.revoked_session FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.current_access_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.private_access_active(auth.uid()) AND EXISTS(
 SELECT 1 FROM auth.sessions s WHERE s.user_id=auth.uid()
 AND s.id::text=auth.jwt()->>'session_id'
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id))
$$;
CREATE OR REPLACE FUNCTION mf_next.revoke_other_sessions()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT s.user_id,s.id FROM auth.sessions s WHERE s.user_id=auth.uid()
 AND s.id::text<>auth.jwt()->>'session_id' ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
-- Keep revocation operation internal until step-up authentication and all RPC gates are verified.
REVOKE ALL ON FUNCTION mf_next.revoke_other_sessions() FROM PUBLIC,anon,authenticated;
COMMIT;
