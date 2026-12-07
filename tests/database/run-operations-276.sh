#!/usr/bin/env bash
set -euo pipefail
: "${MF_QA_CONTAINER:?isolated container required}"
mkdir -p evidence /tmp/mf-auth /tmp/mf-postgrest
pg() { docker exec -i "$MF_QA_CONTAINER" psql -X -q -v ON_ERROR_STOP=1 -U postgres "$@"; }
pg -d postgres <<'SQL'
CREATE SCHEMA auth;
ALTER ROLE postgres SET search_path=auth,public;
SQL
auth_bin=$(find /tmp/mf-auth -type f -name auth -print -quit)
test -n "$auth_bin"
chmod +x "$auth_bin"
"$auth_bin" > /tmp/mf-ui-auth.log 2>&1 &
auth_pid=$!
trap 'kill "${auth_pid:-}" "${rest_pid:-}" "${private_pid:-}" 2>/dev/null || true' EXIT
node tests/seed-ui-auth.cjs
pg -d postgres <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;
SQL
docker cp sql "$MF_QA_CONTAINER:/sql"
for f in 001_ledger_isolated.sql 004_module_state.sql 006_book_state.sql 006b_book_replay.sql 009b_bind_sole_verified_owner_sql_editor.sql 008_enable_book_sync_after_qa.sql; do
 pg -d postgres -f "/sql/$f"
done
# This test covers real Auth and financial persistence, not the private transition.
pg -d postgres <<'SQL'
CREATE FUNCTION mf_next.release_status() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('phase','unavailable','test_mode',false,'can_launch',false) $$;
REVOKE ALL ON FUNCTION mf_next.release_status() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.release_status() TO authenticated;
SQL
export PGRST_DB_URI=postgres://postgres:synthetic-auth-db-only@127.0.0.1:5432/postgres PGRST_DB_SCHEMAS=mf_next PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$GOTRUE_JWT_SECRET" PGRST_SERVER_PORT=3001 PGRST_SERVER_HOST=127.0.0.1
/tmp/mf-postgrest/postgrest > /tmp/mf-ui-postgrest.log 2>&1 & rest_pid=$!
for i in $(seq 1 40); do if curl --fail --silent http://127.0.0.1:3001/ >/dev/null; then break; fi; sleep 1; done


pg -d postgres <<'SQL'
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
GRANT EXECUTE ON FUNCTION auth.jwt() TO anon,authenticated;
SQL
pg -d postgres -f /sql/020_operations_contract.sql
pg -d postgres -f /sql/020_operations_contract.sql
pg -d postgres -f /sql/021_notification_state_sync.sql
pg -d postgres -f /sql/021_notification_state_sync.sql
pg -d postgres -f /sql/024_card_actual_principal.sql
pg -d postgres -f /sql/024_card_actual_principal.sql
install_candidate_access() {
 for f in 023_candidate_notification_owner_resolution.sql 025_candidate_private_access_registry.sql 026_candidate_access_gates.sql; do
  pg -d postgres -f "/sql/$f"
 done
}
if [[ "${MF_COMMIT_MESSAGE:-}" == *"[migration-qa]"* ]]; then
 # Create a second confirmed identity through isolated Auth admin API, then obtain a real session.
 node <<'JS'
 const assert=require('node:assert/strict');
 const crypto=require('node:crypto');
 (async()=>{
 const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const body=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role:'service_role',exp:Math.floor(Date.now()/1000)+300});
 const token=body+'.'+crypto.createHmac('sha256',process.env.GOTRUE_JWT_SECRET).update(body).digest('base64url');
 const base='http://127.0.0.1:9999';
 const credentials={email:'synthetic-second@example.invalid',password:'Synthetic+Second!123456'};
 const created=await fetch(base+'/admin/users',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({...credentials,email_confirm:true})});
 assert(created.ok,'Second isolated Auth identity creation failed: '+created.status);
 const login=await fetch(base+'/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials)});
 assert(login.ok,'Second isolated Auth login failed: '+login.status);
 const extra=await fetch(base+'/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(credentials)});
 assert(extra.ok,'Additional isolated Auth session creation failed: '+extra.status);
 console.log('PASS second verified isolated identity and session created');
 })().catch(e=>{console.error(e.message);process.exitCode=1});
JS
 # Isolated legacy RPC fixture: exercise retirement without invoking historical cleanup.
 pg -d postgres <<'SQL'
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE FUNCTION mf_next.release_admin(p_owner uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
GRANT EXECUTE ON FUNCTION mf_next.release_admin(uuid,text,jsonb) TO authenticated,service_role;
SQL
 pg -d postgres -c 'CREATE ROLE mf_backup NOLOGIN'
 pg -d postgres -f /sql/023_backup_notification_result.sql
 # Run the exact coordinated installer, including original-owner bootstrap.
 # The runner injects the disposable service ID and this connection uses its local socket.
 pg -d postgres <<'SQL'
DO $qa$ BEGIN
 IF inet_server_addr() IS NOT NULL OR current_database() <> 'postgres' OR session_user <> 'postgres'
 THEN RAISE EXCEPTION 'Unexpected migration QA destination'; END IF;
END $qa$;
SQL
 if [[ "$MF_COMMIT_MESSAGE" == *"[dual-identity-qa]"* ]]; then
  lab=$(pg -At -d postgres -c 'SELECT owner_id FROM mf_next.app_owner')
  official=$(pg -At -d postgres -c "SELECT id FROM auth.users WHERE email='synthetic-second@example.invalid'")
  pg -d postgres <<'SQL'
INSERT INTO mf_next.accounts(owner_id,name,kind,opening_balance)
SELECT owner_id,'Synthetic historical lab balance','cash',1234 FROM mf_next.app_owner;
SQL
  python3 tools/assemble-dual-identity-cutover.py --official "$official" --lab "$lab" | pg -d postgres
  pg -d postgres <<'SQL'
DO $qa$ BEGIN
 IF (SELECT count(*) FROM mf_next.app_owner)<>2
 OR NOT EXISTS (SELECT 1 FROM mf_next.platform_admin p JOIN auth.users u ON u.id=p.owner_id WHERE u.email='synthetic-second@example.invalid')
 OR NOT EXISTS (SELECT 1 FROM mf_next.test_identity t JOIN mf_next.accounts a USING(owner_id) WHERE a.name='Synthetic historical lab balance' AND a.opening_balance=1234)
 OR EXISTS (SELECT 1 FROM mf_next.platform_admin p JOIN mf_next.accounts a USING(owner_id))
 THEN RAISE EXCEPTION 'Combined cutover failed to preserve identity or data isolation'; END IF;
END $qa$;
SQL
  echo 'PASS combined installer with distinct official and laboratory identities'
  exit 0
 fi
 pg -d postgres -f /sql/CONSOLIDATED_023_055_WITH_ADMIN_CANDIDATE.sql
 if [[ "$MF_COMMIT_MESSAGE" == *"[handoff-qa]"* ]]; then
  pg -d postgres -f /sql/056_candidate_single_active_session.sql
  pg -d postgres -c 'INSERT INTO mf_next.revoked_session(owner_id,session_id) SELECT s.user_id,s.id FROM auth.sessions s JOIN mf_next.app_owner a ON a.owner_id=s.user_id ON CONFLICT DO NOTHING'
  node tests/seed-catalog-fixture-274.cjs
  docker cp "$RUNNER_TEMP/catalog-fixture.sql" "$MF_QA_CONTAINER:/catalog-fixture.sql"
  pg -d postgres -f /catalog-fixture.sql
  pg -d postgres -c "NOTIFY pgrst, 'reload schema'"
  npx playwright test --config=playwright.config.cjs --project=desktop tests/browser/session-handoff-real.spec.cjs
  exit 0
 fi
 pg -d postgres <<'SQL'
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='mf_next' AND table_name='app_owner' AND column_name='slot') THEN RAISE EXCEPTION 'Single owner restriction remains'; END IF;
 IF has_function_privilege('authenticated','mf_next.accept_private_invitation(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Premature invitation grant'; END IF;
 IF NOT EXISTS(SELECT 1 FROM mf_next.app_owner) THEN RAISE EXCEPTION 'Existing owner lost'; END IF;
 IF (SELECT count(*) FROM mf_next.platform_admin) <> 1
 OR NOT EXISTS(SELECT 1 FROM mf_next.platform_admin a JOIN mf_next.technical_backup_owner o USING(owner_id) WHERE o.singleton)
 THEN RAISE EXCEPTION 'Installer did not bootstrap only the original owner'; END IF;
END $$;
SQL
 pg -d postgres <<'SQL'
BEGIN;
DO $qa$
DECLARE a uuid; b uuid; sid uuid; inv uuid; mail text; device uuid; sid_other uuid; device_other uuid;
BEGIN
 SELECT owner_id INTO STRICT a FROM mf_next.app_owner;
 SELECT id,email INTO b,mail FROM auth.users WHERE id<>a AND email_confirmed_at IS NOT NULL LIMIT 1;
 IF b IS NULL THEN RAISE EXCEPTION 'Second verified QA identity missing'; END IF;
 SELECT id INTO sid FROM auth.sessions WHERE user_id=b LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'Second QA session missing'; END IF;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid)::text,true);
 IF mf_next.current_access_active() THEN RAISE EXCEPTION 'Uninvited identity authorized'; END IF;
 IF (mf_next.operations_contract()->>'authorized')::boolean THEN RAISE EXCEPTION 'Uninvited financial contract authorized'; END IF;
 SET LOCAL ROLE authenticated;
 BEGIN
  PERFORM mf_next.accept_my_private_invitation();
  RAISE EXCEPTION 'Enrollment without an invitation accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 RESET ROLE;
 BEGIN
  PERFORM mf_next.put_module_state('preferences',0,'{}'::jsonb);
  RAISE EXCEPTION 'Uninvited write accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 UPDATE mf_next.access_capacity SET max_users=2,invitation_minutes=30 WHERE singleton;
 INSERT INTO mf_next.access_invitation(email,created_by,expires_at) VALUES(lower(mail),a,now()+interval '30 minutes') RETURNING id INTO inv;
 SET LOCAL ROLE authenticated;
 IF NOT mf_next.accept_my_private_invitation() THEN RAISE EXCEPTION 'Enrollment failed'; END IF;
 RESET ROLE;
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Enrolled identity denied'; END IF;
 IF NOT mf_next.accept_private_invitation(inv) THEN RAISE EXCEPTION 'Enrollment retry failed'; END IF;
 SET LOCAL ROLE authenticated;
 BEGIN
  PERFORM mf_next.bind_personal_device(repeat('a',64),'Synthetic Android','android');
  RAISE EXCEPTION 'AAL1 device authorization accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid,'aal','aal2')::text,true);
 device:=mf_next.bind_personal_device(repeat('a',64),'Synthetic Android','android');
 IF device IS NULL OR mf_next.bind_personal_device(repeat('a',64),NULL,NULL) IS DISTINCT FROM device
 OR jsonb_array_length(mf_next.list_personal_devices())<>1 THEN RAISE EXCEPTION 'Persistent device binding differs'; END IF;
 IF (SELECT count(*) FROM mf_next.get_module_state('notifications') n
 CROSS JOIN LATERAL jsonb_array_elements(n.payload) row WHERE row->>'id'='security:device:'||device)<>1 THEN
  RAISE EXCEPTION 'Device authorization did not emit exactly one scoped notice';
 END IF;
 RESET ROLE;
 SELECT id INTO sid_other FROM auth.sessions WHERE user_id=b AND id<>sid LIMIT 1;
 IF sid_other IS NULL THEN RAISE EXCEPTION 'Additional QA session missing'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid_other,'aal','aal2')::text,true);
 SET LOCAL ROLE authenticated;
 device_other:=mf_next.bind_personal_device(repeat('b',64),'Synthetic web','web');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid,'aal','aal2')::text,true);
 IF device_other IS NULL OR NOT mf_next.revoke_personal_device(device_other) THEN
  RAISE EXCEPTION 'Device revocation failed';
 END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid_other,'aal','aal2')::text,true);
 IF mf_next.current_access_active() THEN RAISE EXCEPTION 'Revoked device session retained access'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid,'aal','aal2')::text,true);
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Revocation affected controlling device'; END IF;
 RESET ROLE;

 PERFORM mf_next.put_module_state('preferences',0,'{"qa":"second"}'::jsonb);
 IF NOT EXISTS(SELECT 1 FROM mf_next.module_state WHERE owner_id=b AND module='preferences' AND payload->>'qa'='second') THEN RAISE EXCEPTION 'Second owner write missing'; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.module_state WHERE owner_id=a AND payload->>'qa'='second') THEN RAISE EXCEPTION 'Cross-owner write'; END IF;
 INSERT INTO mf_next.module_state(owner_id,module,revision,payload)
 VALUES(a,'preferences',1,'{"qa":"first","backupSettings":{"hour":4}}'::jsonb);
 SET LOCAL ROLE mf_backup;
 IF mf_next.technical_backup_schedule()->>'hour' IS DISTINCT FROM '4' THEN
  RAISE EXCEPTION 'Technical schedule did not preserve original owner';
 END IF;
 RESET ROLE;
 IF has_function_privilege('authenticated','mf_next.technical_backup_schedule()','execute') THEN
  RAISE EXCEPTION 'Technical backup schedule exposed to client roles';
 END IF;
 SET LOCAL ROLE authenticated;
 IF NOT EXISTS(SELECT 1 FROM mf_next.get_module_state('preferences') WHERE payload->>'qa'='second') THEN
  RAISE EXCEPTION 'Authenticated owner cannot read own preferences';
 END IF;
 IF EXISTS(SELECT 1 FROM mf_next.module_state WHERE owner_id=a) THEN
  RAISE EXCEPTION 'Authenticated owner could read cross-owner data';
 END IF;
 RESET ROLE;
 UPDATE mf_next.private_access SET status='suspended',suspended_at=now() WHERE owner_id=b;
 SET LOCAL ROLE authenticated;
 IF mf_next.current_access_active() OR EXISTS(SELECT 1 FROM mf_next.get_module_state('preferences')) THEN
  RAISE EXCEPTION 'Suspended owner retained access';
 END IF;
 RESET ROLE;
 UPDATE mf_next.private_access SET status='active',suspended_at=NULL WHERE owner_id=b;
 INSERT INTO mf_next.revoked_session(owner_id,session_id) VALUES(b,sid);
 SET LOCAL ROLE authenticated;
 IF mf_next.current_access_active() OR EXISTS(SELECT 1 FROM mf_next.get_module_state('preferences')) THEN
  RAISE EXCEPTION 'Revoked session retained access';
 END IF;
 BEGIN
  PERFORM mf_next.put_module_state('preferences',1,'{}'::jsonb);
  RAISE EXCEPTION 'Revoked write accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 RESET ROLE;
 DELETE FROM mf_next.revoked_session WHERE owner_id=b AND session_id=sid;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid,'aal','aal2')::text,true);
 IF NOT mf_next.issue_emergency_recovery(repeat('d',64)) THEN RAISE EXCEPTION 'Could not issue recovery code'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sid,'aal','aal1')::text,true);
 BEGIN
  PERFORM mf_next.begin_emergency_recovery(repeat('e',64));
  RAISE EXCEPTION 'Incorrect recovery code accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF mf_next.begin_emergency_recovery(repeat('d',64))->>'owner' IS DISTINCT FROM b::text THEN
  RAISE EXCEPTION 'Recovery began for the wrong identity';
 END IF;
 IF NOT mf_next.emergency_recovery_pending() OR mf_next.current_access_active() THEN
  RAISE EXCEPTION 'Recovery session was granted access without a replacement factor';
 END IF;
 RESET ROLE;
END $qa$;
ROLLBACK;
SQL
 echo 'PASS candidate migration installation and basic invariants'
 if [[ "$MF_COMMIT_MESSAGE" == *"[invite-mail-qa]"* ]]; then
  pg -d postgres <<'SQL'
INSERT INTO mf_next.platform_admin(owner_id) SELECT owner_id FROM mf_next.app_owner ON CONFLICT DO NOTHING;
UPDATE mf_next.access_capacity SET max_users=2,invitation_minutes=30 WHERE singleton;
SQL
  node --experimental-strip-types tests/invitation-delivery-real.cjs
 fi
 if [[ "$MF_COMMIT_MESSAGE" == *"[device-qa]"* ]]; then
  MF_DEVICE_RELOGIN=1 node tests/session-totp-real.cjs
 fi
 if [[ "$MF_COMMIT_MESSAGE" == *"[emergency-qa]"* ]]; then
  node --experimental-strip-types tests/emergency-recovery-real.cjs
 fi
 exit
fi
if [[ "${MF_COMMIT_MESSAGE:-}" == *"[access-qa]"* ]]; then
 install_candidate_access
 node tests/session-totp.test.cjs
 node tests/session-totp-real.cjs
 exit
fi
export OPS_SNAPSHOT="$RUNNER_TEMP/operations-book.json"
node tests/operations-276.test.cjs
node tests/receivable-versions-276.test.cjs
node tests/export-fin01-276.test.cjs
node tests/notification-state.test.cjs
node tests/shared-notification-real-276.cjs
pg -d postgres <<'SQL'
CREATE ROLE mf_backup NOLOGIN;
SQL
pg -d postgres -f /sql/023_backup_notification_result.sql
pg -d postgres <<'SQL'
SET SESSION AUTHORIZATION mf_backup;
SELECT mf_next.report_backup_result(276,1,'failure');
SELECT mf_next.report_backup_result(276,1,'failure');
SELECT mf_next.report_backup_result(276,2,'success');
RESET SESSION AUTHORIZATION;
DO $$ BEGIN
IF has_table_privilege('mf_backup','mf_next.module_state','INSERT') OR has_table_privilege('mf_backup','mf_next.module_state','UPDATE') OR has_table_privilege('mf_backup','mf_next.module_state','DELETE') THEN RAISE EXCEPTION 'Reporting must not grant table writes';END IF;
IF has_function_privilege('authenticated','mf_next.report_backup_result(bigint,integer,text)','EXECUTE') OR has_function_privilege('anon','mf_next.report_backup_result(bigint,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'Reporting capability must remain limited to the existing backup role';END IF;
IF (SELECT count(*) FROM mf_next.module_state m,LATERAL jsonb_array_elements(m.payload) n WHERE module='notifications' AND n->>'id'='backup:active-failure')<>1 OR NOT EXISTS(SELECT 1 FROM mf_next.module_state m,LATERAL jsonb_array_elements(m.payload) n WHERE module='notifications' AND n->>'id'='backup:active-failure' AND n->'sourceInactive'='true'::jsonb) THEN RAISE EXCEPTION 'Failure consolidation or source recovery differs';END IF;
END $$;
SQL
echo 'PASS backup inbox reporting is idempotent, closes prior failure, and grants no financial/table writes'


if [[ "${MF_COMMIT_MESSAGE:-}" == *"[focused-ui]"* ]]; then
 install_candidate_access
 node tests/notification-reconcile-276.test.cjs
 node tests/help-export-276.test.cjs
 node tests/seed-catalog-fixture-274.cjs
 docker cp "$RUNNER_TEMP/catalog-fixture.sql" "$MF_QA_CONTAINER:/catalog-fixture.sql"
 pg -d postgres -f /catalog-fixture.sql
 if [[ "$MF_COMMIT_MESSAGE" == *"[ui-from-movements]"* ]]; then export MF_UI_FROM=movements;fi
 npx playwright test --config=playwright.operations-276.config.cjs
 npx playwright test --config=playwright.config.cjs --project=desktop --project=mobile tests/browser/access-controls-276.spec.cjs
fi

if [[ "${MF_NATIVE_PROOF:-}" == 1 ]]; then
 touch "$RUNNER_TEMP/native-backend-ready"
 for i in $(seq 1 900); do test -f "$RUNNER_TEMP/native-backend-stop" && break;sleep 1;done
fi
