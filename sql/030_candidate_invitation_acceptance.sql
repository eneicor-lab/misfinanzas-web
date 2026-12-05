-- Candidate invitation acceptance. Requires 025, 028, 029.
-- Enrollment into app_owner requires separate review of its actual constraints.
BEGIN;
ALTER TABLE mf_next.access_invitation ADD COLUMN IF NOT EXISTS accepted_owner uuid REFERENCES auth.users(id);
ALTER TABLE mf_next.access_invitation ADD COLUMN IF NOT EXISTS accepted_at timestamptz;
CREATE OR REPLACE FUNCTION mf_next.accept_private_invitation(p_invitation uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid:=auth.uid(); v_email text; v_inv mf_next.access_invitation%ROWTYPE; cfg mf_next.access_capacity%ROWTYPE;
BEGIN
 IF v_owner IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT lower(email) INTO v_email FROM auth.users WHERE id=v_owner AND email_confirmed_at IS NOT NULL;
 IF v_email IS NULL THEN RAISE EXCEPTION 'Verified email required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT cfg FROM mf_next.access_capacity WHERE singleton FOR UPDATE;
 SELECT * INTO v_inv FROM mf_next.access_invitation WHERE id=p_invitation FOR UPDATE;
 IF NOT FOUND OR v_inv.email IS DISTINCT FROM v_email THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 IF v_inv.state='accepted' AND v_inv.accepted_owner=v_owner THEN RETURN true; END IF;
 IF v_inv.state<>'pending' OR v_inv.expires_at<=now() THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 IF cfg.max_users IS NULL OR (SELECT count(*) FROM mf_next.private_access)>=cfg.max_users THEN RAISE EXCEPTION 'Capacity reached'; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner) THEN RAISE EXCEPTION 'Identity already enrolled'; END IF;
 INSERT INTO mf_next.private_access(owner_id) VALUES(v_owner);
 UPDATE mf_next.access_invitation SET state='accepted',accepted_owner=v_owner,accepted_at=now() WHERE id=p_invitation;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.accept_private_invitation(uuid) FROM PUBLIC,anon,authenticated;
-- Intentionally unavailable to clients until app_owner enrollment, Auth delivery and full gates are integrated.
COMMIT;
