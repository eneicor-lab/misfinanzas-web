-- Permanent test identity registry. No destructive operation or client grants.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.test_identity(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 owner_id uuid NOT NULL UNIQUE REFERENCES mf_next.private_access(owner_id),
 registered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE mf_next.test_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.test_identity FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.is_test_identity()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.current_access_active() AND EXISTS(
 SELECT 1 FROM mf_next.test_identity WHERE owner_id=auth.uid())
$$;
REVOKE ALL ON FUNCTION mf_next.is_test_identity() FROM PUBLIC,anon,authenticated;
COMMIT;
