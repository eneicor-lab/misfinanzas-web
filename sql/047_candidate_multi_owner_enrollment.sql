-- Candidate only: apply after 046 in isolated QA; never execute historical sole-owner bind scripts afterward.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE mf_next.app_owner IN ACCESS EXCLUSIVE MODE;
-- Preserve the identity that configured the technical backup before enabling invitations.
CREATE TABLE IF NOT EXISTS mf_next.technical_backup_owner (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 owner_id uuid NOT NULL REFERENCES auth.users(id)
);
ALTER TABLE mf_next.technical_backup_owner ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.technical_backup_owner FROM PUBLIC,anon,authenticated;
INSERT INTO mf_next.technical_backup_owner(owner_id)
 SELECT owner_id FROM mf_next.app_owner
 WHERE (SELECT count(*) FROM mf_next.app_owner)=1
 ON CONFLICT(singleton) DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM mf_next.technical_backup_owner) THEN
  RAISE EXCEPTION 'Cannot establish original technical backup owner';
 END IF;
END $$;
CREATE OR REPLACE FUNCTION mf_next.technical_backup_schedule()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT m.payload->'backupSettings' FROM mf_next.technical_backup_owner a
 JOIN mf_next.module_state m USING(owner_id) WHERE m.module='preferences'),'{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION mf_next.technical_backup_schedule() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mf_next.technical_backup_schedule() TO mf_backup;
ALTER TABLE mf_next.app_owner DROP CONSTRAINT IF EXISTS app_owner_pkey;
ALTER TABLE mf_next.app_owner DROP COLUMN IF EXISTS slot;
ALTER TABLE mf_next.app_owner ADD PRIMARY KEY(owner_id);
ALTER TABLE mf_next.app_owner ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.app_owner FROM PUBLIC,anon,authenticated;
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
 IF v_inv.state='accepted' AND v_inv.accepted_owner=v_owner THEN
  RETURN EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner AND status='active') AND EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=v_owner);
 END IF;
 IF v_inv.state<>'pending' OR v_inv.expires_at<=now() THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 IF cfg.max_users IS NULL OR (SELECT count(*) FROM mf_next.private_access)>=cfg.max_users THEN RAISE EXCEPTION 'Capacity reached'; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner) THEN RAISE EXCEPTION 'Identity already enrolled'; END IF;
 INSERT INTO mf_next.private_access(owner_id) VALUES(v_owner);
 INSERT INTO mf_next.app_owner(owner_id) VALUES(v_owner);
 UPDATE mf_next.access_invitation SET state='accepted',accepted_owner=v_owner,accepted_at=now() WHERE id=p_invitation;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.accept_private_invitation(uuid) FROM PUBLIC,anon,authenticated;
-- Keep RPC private until trusted invitation delivery and negative integration QA.
COMMIT;
