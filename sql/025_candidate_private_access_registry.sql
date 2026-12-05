-- Candidate private access registry. Not a complete authorization gate.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.private_access (
 owner_id uuid PRIMARY KEY REFERENCES auth.users(id),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
 last_activity timestamptz NOT NULL DEFAULT now(),
 suspended_at timestamptz,
 suspension_reason text,
 CHECK ((status='active' AND suspended_at IS NULL) OR (status='suspended' AND suspended_at IS NOT NULL))
);
ALTER TABLE mf_next.private_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.private_access FROM PUBLIC,anon,authenticated;
-- Preserve existing authorized identities; never auto-enroll new Auth accounts.
INSERT INTO mf_next.private_access(owner_id)
 SELECT owner_id FROM mf_next.app_owner ON CONFLICT(owner_id) DO NOTHING;
CREATE OR REPLACE FUNCTION mf_next.private_access_active(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM mf_next.private_access a WHERE a.owner_id=p_owner AND a.status='active')
$$;
REVOKE ALL ON FUNCTION mf_next.private_access_active(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.record_personal_activity()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE mf_next.private_access SET last_activity=now()
 WHERE owner_id=auth.uid() AND status='active';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.record_personal_activity() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.record_personal_activity() TO authenticated;
-- No enrollment or administrative RPC exposed until authorization and concurrency QA.
COMMIT;
