-- Append within the consolidated 023–055 transaction, replacing its original-owner
-- administrator bootstrap. Set both UUIDs from verified Auth rows before execution.
-- Leave technical_backup_owner untouched to preserve the established backup schedule.
SET LOCAL lock_timeout='5s';
LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE mf_next.app_owner, mf_next.private_access, mf_next.platform_admin,
 mf_next.test_identity, mf_next.technical_backup_owner IN SHARE ROW EXCLUSIVE MODE;
DO $bootstrap$
DECLARE
 official uuid := NULL;
 lab uuid := NULL;
BEGIN
 IF official IS NULL OR lab IS NULL OR official=lab THEN
  RAISE EXCEPTION 'Two distinct verified Auth identities are required';
 END IF;
 IF (SELECT count(*) FROM auth.users WHERE id IN (official,lab) AND email_confirmed_at IS NOT NULL)<>2
 OR (SELECT count(*) FROM mf_next.app_owner)<>1
 OR NOT EXISTS (SELECT 1 FROM mf_next.app_owner WHERE owner_id=lab)
 OR NOT EXISTS (SELECT 1 FROM mf_next.private_access WHERE owner_id=lab AND status='active')
 OR NOT EXISTS (SELECT 1 FROM mf_next.technical_backup_owner WHERE singleton AND owner_id=lab)
 OR EXISTS (SELECT 1 FROM mf_next.private_access WHERE owner_id=official)
 OR EXISTS (SELECT 1 FROM mf_next.platform_admin)
 OR EXISTS (SELECT 1 FROM mf_next.test_identity)
 THEN RAISE EXCEPTION 'Existing identities or roles do not match the approved cutover'; END IF;

 INSERT INTO mf_next.private_access(owner_id) VALUES(official);
 INSERT INTO mf_next.app_owner(owner_id) VALUES(official);
 INSERT INTO mf_next.platform_admin(owner_id) VALUES(official);
 INSERT INTO mf_next.test_identity(owner_id) VALUES(lab);
END
$bootstrap$;
SELECT 'separate_official_admin_and_existing_lab_registered' AS control;
