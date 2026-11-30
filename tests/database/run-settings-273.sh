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
# Exercise the actual additive catalog query twice and validate idempotency.
pg -d postgres -f /sql/018_restore_original_catalogs.sql
pg -d postgres -f /sql/018_restore_original_catalogs.sql
pg -d postgres <<'SQL'
DO $$ DECLARE v jsonb;r integer;BEGIN
 SELECT payload,revision INTO STRICT v,r FROM mf_next.module_state WHERE module='catalogs';
 IF jsonb_array_length(v->'categories')<>112 OR r<>1 OR NOT v?'original_catalog_restore_backup' THEN RAISE EXCEPTION 'Original catalog restoration or idempotency failed';END IF;
END $$;
SQL
npx playwright test --config=playwright.integrated.config.cjs --project=desktop-1366 --workers=1 --grep 'settings 273'
npx playwright test --config=playwright.integrated.config.cjs --project=desktop-1366 --workers=1 --grep 'FIN01 Coomeva'
# Reapplying after a user's rename must preserve it and add nothing.
pg -d postgres -f /sql/018_restore_original_catalogs.sql
if [[ -z "${MF_PRIVATE_RELEASE_QA:-}" ]]; then
 echo 'BLOCKED: configure the masked MF_PRIVATE_RELEASE_QA repository secret to validate the complete private transition.'
 exit 1
fi
pg -d postgres -c 'CREATE ROLE service_role NOLOGIN BYPASSRLS;'
docker cp tests/database/legacy-contract.sql "$MF_QA_CONTAINER:/legacy-contract.sql"
pg -d postgres -f /legacy-contract.sql
pg -d postgres -f /sql/011_legacy_migration_candidate.sql
pg -d postgres -c "ALTER SYSTEM SET log_min_error_statement='panic';"
pg -d postgres -c "ALTER SYSTEM SET log_error_verbosity='terse';"
pg -d postgres -c 'SELECT pg_reload_conf();'
node tests/private-release-service-i.cjs prepare
docker cp "$RUNNER_TEMP/mf-release-private.sql" "$MF_QA_CONTAINER:/mf-release-private.sql"
if ! pg -d postgres -f /mf-release-private.sql > "$RUNNER_TEMP/private-install.log" 2>&1; then
 echo 'Private isolated installation failed; sensitive implementation details were not published.'
 exit 1
fi
pg -d postgres -f /sql/019_preserve_release_preferences.sql
pg -d postgres -f /sql/019_preserve_release_preferences.sql
pg -d postgres <<'SQL'
UPDATE mf_next.module_state SET payload=jsonb_set(payload,'{bills}','[{"id":"base-concept","name":"Concepto base"},{"id":"legacy-financial-test","name":"Obligacion de prueba","versions":[{"from":"2026-01-01","total":900000,"parts":[]}]}]'::jsonb) WHERE module='catalogs';
SQL
pg -d postgres -c "GRANT USAGE ON SCHEMA mf_next TO service_role; NOTIFY pgrst, 'reload schema';"
node tests/private-release-service-i.cjs > "$RUNNER_TEMP/private-service.log" 2>&1 & private_pid=$!
for i in $(seq 1 20); do if curl --silent http://127.0.0.1:3002/ >/dev/null; then break; fi; sleep 1; done
npx playwright test --config=playwright.integrated.config.cjs --project=desktop-1366 --grep 'real isolated private transition'

pg -d postgres <<'SQL'
DO $$ DECLARE v jsonb;BEGIN
 SELECT payload INTO STRICT v FROM mf_next.module_state WHERE module='catalogs';
 IF jsonb_array_length(v->'categories')<>112 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v->'categories')c WHERE c->>'name'='Arriendo QA') THEN RAISE EXCEPTION 'Catalog was not preserved by definitive transition';END IF;
END $$;
DO $$ DECLARE p jsonb;BEGIN SELECT payload INTO STRICT p FROM mf_next.module_state WHERE module='preferences';IF p#>>'{backupSettings,frequency}'<>'weekly' OR p#>>'{backupSettings,hour}'<>'3' THEN RAISE EXCEPTION 'Backup settings were not preserved';END IF;END $$;
DO $$ DECLARE p jsonb;BEGIN SELECT payload INTO STRICT p FROM mf_next.module_state WHERE module='catalogs';IF jsonb_array_length(p->'bills')<>1 OR p#>>'{bills,0,id}'<>'base-concept' OR p?'original_catalog_restore_backup' OR p?'previous_catalog' THEN RAISE EXCEPTION 'Financial templates or test snapshots survived the transition';END IF;END $$;
SELECT 'PASS original restored categories survive definitive transition with their edits and backup';
SQL
