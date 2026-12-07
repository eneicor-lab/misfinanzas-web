#!/usr/bin/env bash
set -euo pipefail
[[ "$PGHOST" == localhost && "$DATABASE_URL" == postgres://postgres:synthetic-auth-db-only@localhost:5432/postgres ]]
umask 077
tmp=$(mktemp -d)
trap 'kill "${pid:-0}" 2>/dev/null || true; rm -rf "$tmp"' EXIT
psql -X -v ON_ERROR_STOP=1 -c 'CREATE SCHEMA auth; ALTER ROLE postgres SET search_path=auth,public;'
start_auth() {
 DATABASE_URL="postgres://postgres:synthetic-auth-db-only@localhost:5432/$1" "$AUTH_BIN" >"$tmp/auth.log" 2>&1 &
 pid=$!
 for i in $(seq 1 45); do curl -fsS http://127.0.0.1:9999/health >/dev/null 2>&1 && return; sleep 1; done
 echo 'Isolated Auth startup failed'; exit 1
}
start_auth postgres
node <<'JS'
const crypto=require('node:crypto');
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const body=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role:'service_role',exp:Math.floor(Date.now()/1000)+300});
const token=body+'.'+crypto.createHmac('sha256',process.env.GOTRUE_JWT_SECRET).update(body).digest('base64url');
(async()=>{const r=await fetch('http://127.0.0.1:9999/admin/users',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({email:'recovery@example.invalid',password:'Synthetic+Recovery!12345',email_confirm:true})});if(!r.ok)throw Error('Synthetic creation '+r.status);})().catch(e=>{console.error(e.message);process.exitCode=1});
JS
psql -X -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE mf_backup NOLOGIN;
CREATE SCHEMA mf_next;
CREATE TABLE mf_next.app_owner(owner_id uuid PRIMARY KEY REFERENCES auth.users(id));
INSERT INTO mf_next.app_owner SELECT id FROM auth.users;
SQL
psql -X -v ON_ERROR_STOP=1 -f sql/013_auth_backup_candidate.sql
psql -X -qAt -v ON_ERROR_STOP=1 -c 'SET ROLE mf_backup; SELECT mf_next.backup_auth_snapshot();' > "$tmp/source.json"
kill "$pid"; wait "$pid" || true
createdb mf_auth_restore
psql -X -v ON_ERROR_STOP=1 -d mf_auth_restore -c 'CREATE SCHEMA auth;'
start_auth mf_auth_restore
psql -X -v ON_ERROR_STOP=1 -d mf_auth_restore -v auth_snapshot="$(cat "$tmp/source.json")" -f tools/restore-auth-snapshot.sql
node <<'JS'
const assert=require('node:assert/strict');
(async()=>{const r=await fetch('http://127.0.0.1:9999/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'recovery@example.invalid',password:'Synthetic+Recovery!12345'})});assert(r.ok,'Recovered login HTTP '+r.status);const j=await r.json();assert(j.access_token&&j.user.email==='recovery@example.invalid');console.log('PASS recovered synthetic GoTrue password login');})().catch(e=>{console.error(e.message);process.exitCode=1});
JS
