-- Explicit privileged registration of an invited synthetic identity.
-- Replace the placeholder with the confirmed synthetic email before execution.
-- Never use a real financial identity. Run only after administrator bootstrap.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE mf_next.test_identity,mf_next.private_access,mf_next.app_owner,mf_next.access_invitation,mf_next.platform_admin,mf_next.accounts,mf_next.movements,mf_next.module_state IN SHARE ROW EXCLUSIVE MODE;
DO $register$
DECLARE target_email text := 'REPLACE_WITH_CONFIRMED_SYNTHETIC_EMAIL';
 target uuid; original uuid;
BEGIN
 IF target_email='REPLACE_WITH_CONFIRMED_SYNTHETIC_EMAIL' THEN RAISE EXCEPTION 'Explicit synthetic email required'; END IF;
 SELECT owner_id INTO STRICT original FROM mf_next.technical_backup_owner WHERE singleton;
 SELECT id INTO STRICT target FROM auth.users WHERE lower(email)=lower(btrim(target_email)) AND email_confirmed_at IS NOT NULL;
 IF target=original OR NOT EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=original)
 OR EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=target)
 OR NOT EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=target AND status='active')
 OR NOT EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=target)
 OR NOT EXISTS(SELECT 1 FROM mf_next.access_invitation WHERE accepted_owner=target AND created_by=original AND state='accepted' AND email=lower(btrim(target_email)))
 OR EXISTS(SELECT 1 FROM mf_next.test_identity WHERE owner_id<>target)
 THEN RAISE EXCEPTION 'Synthetic identity preconditions failed'; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.test_identity WHERE owner_id=target) THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.accounts WHERE owner_id=target)
 OR EXISTS(SELECT 1 FROM mf_next.movements WHERE owner_id=target)
 OR EXISTS(SELECT 1 FROM mf_next.module_state WHERE owner_id=target)
 THEN RAISE EXCEPTION 'Register before creating any financial or module data'; END IF;
 INSERT INTO mf_next.test_identity(owner_id) VALUES(target);
END
$register$;
SELECT 'permanent_test_identity_registered' AS control;
COMMIT;
