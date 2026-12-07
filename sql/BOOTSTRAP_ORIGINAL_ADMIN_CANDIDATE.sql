-- Explicit operator bootstrap; candidate only. Run after 023–055 and before enrolling a second owner.
-- No client RPC, no automatic privilege assignment, no financial mutation.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE mf_next.app_owner, mf_next.private_access, mf_next.platform_admin IN SHARE ROW EXCLUSIVE MODE;
DO $bootstrap$
DECLARE original uuid;
BEGIN
 SELECT owner_id INTO STRICT original FROM mf_next.technical_backup_owner WHERE singleton;
 IF (SELECT count(*) FROM mf_next.app_owner) <> 1
 OR NOT EXISTS (SELECT 1 FROM mf_next.app_owner WHERE owner_id=original)
 OR NOT EXISTS (SELECT 1 FROM mf_next.private_access WHERE owner_id=original AND status='active')
 OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id=original AND email_confirmed_at IS NOT NULL)
 OR EXISTS (SELECT 1 FROM mf_next.platform_admin WHERE owner_id<>original)
 OR EXISTS (SELECT 1 FROM mf_next.test_identity WHERE owner_id=original)
 THEN RAISE EXCEPTION 'Bootstrap preconditions failed'; END IF;
 INSERT INTO mf_next.platform_admin(owner_id) VALUES(original) ON CONFLICT DO NOTHING;
END
$bootstrap$;
SELECT 'original_owner_admin_bootstrap_complete' AS control;
COMMIT;
