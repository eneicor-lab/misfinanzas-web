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

node -e "const fs=require('fs');const v=fs.readFileSync('tests/catalog-restored-274.json','utf8');fs.writeFileSync(process.env.RUNNER_TEMP+'/catalog-fixture.sql',"INSERT INTO mf_next.module_state(owner_id,module,revision,payload) SELECT owner_id,'catalogs',2,'"+v.replaceAll("'","''")+"'::jsonb FROM mf_next.app_owner;");"
docker cp "$RUNNER_TEMP/catalog-fixture.sql" "$MF_QA_CONTAINER:/catalog-fixture.sql"
pg -d postgres -f /catalog-fixture.sql
npx playwright test --config=playwright.integrated.config.cjs --project=desktop-1366 --workers=1 --grep 'focused274'
pg -d postgres <<'SQL'
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM mf_next.module_state WHERE module='catalogs' AND revision=2 AND jsonb_array_length(payload->'categories')=112) THEN RAISE EXCEPTION 'Read-only catalog recovery changed the restored source';END IF;END $$;
SQL
