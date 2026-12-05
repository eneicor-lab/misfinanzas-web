-- Candidate administrative control. No automatic administrator assignment.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.platform_admin (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id)
);
ALTER TABLE mf_next.platform_admin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.platform_admin FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.private_access_active(auth.uid()) AND EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=auth.uid())
$$;
REVOKE ALL ON FUNCTION mf_next.is_platform_admin() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.is_platform_admin() TO authenticated;
CREATE OR REPLACE FUNCTION mf_next.admin_access_status(p_owner uuid,p_active boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.is_platform_admin() OR p_owner IS NULL OR p_active IS NULL OR p_owner=auth.uid() OR EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=p_owner) THEN
 RAISE EXCEPTION 'Operation not permitted' USING ERRCODE='42501';
 END IF;
 UPDATE mf_next.private_access SET status=CASE WHEN p_active THEN 'active' ELSE 'suspended' END,
 suspended_at=CASE WHEN p_active THEN NULL ELSE now() END,
 suspension_reason=CASE WHEN p_active THEN NULL ELSE 'administrative' END,
 last_activity=CASE WHEN p_active AND status='suspended' THEN now() ELSE last_activity END
 WHERE owner_id=p_owner AND status<>CASE WHEN p_active THEN 'active' ELSE 'suspended' END;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.admin_access_status(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.admin_access_status(uuid,boolean) TO authenticated;
-- Bootstrap administrator explicitly after verifying titular identity. Session revocation and audit required before release.
COMMIT;
