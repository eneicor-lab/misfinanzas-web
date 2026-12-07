-- Operate only on the pre-provisioned permanent test identity.
-- No client grants until isolated SQL QA and MFA validation.
BEGIN;
CREATE OR REPLACE FUNCTION mf_next.admin_test_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.is_platform_admin() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
 RAISE EXCEPTION 'Operation not permitted' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_build_object('configured',true,'status',a.status,'lastActivity',a.last_activity)
 FROM mf_next.test_identity t JOIN mf_next.private_access a ON a.owner_id=t.owner_id),'{"configured":false}'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION mf_next.admin_set_test_active(p_active boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid;
BEGIN
 IF NOT mf_next.is_platform_admin() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR p_active IS NULL THEN
 RAISE EXCEPTION 'Operation not permitted' USING ERRCODE='42501'; END IF;
 SELECT owner_id INTO v_owner FROM mf_next.test_identity WHERE singleton FOR UPDATE;
 IF v_owner IS NULL OR v_owner=auth.uid() OR EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=v_owner) THEN
 RAISE EXCEPTION 'Test identity not safely configured' USING ERRCODE='42501'; END IF;
 PERFORM mf_next.admin_access_status(v_owner,p_active);
 IF NOT p_active THEN
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT user_id,id FROM auth.sessions WHERE user_id=v_owner ON CONFLICT DO NOTHING;
 END IF;
 RETURN EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner AND status=CASE WHEN p_active THEN 'active' ELSE 'suspended' END);
END $$;
REVOKE ALL ON FUNCTION mf_next.admin_test_status(),mf_next.admin_set_test_active(boolean) FROM PUBLIC,anon,authenticated;
COMMIT;
