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
node tests/biometric-session-real.cjs
