#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGDATABASE:-}" == mf_identity_qa ]]
psql -X -v ON_ERROR_STOP=1 <<'SQL'
CREATE SCHEMA auth;
CREATE SCHEMA mf_next;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz);
CREATE TABLE mf_next.app_owner(owner_id uuid PRIMARY KEY REFERENCES auth.users);
CREATE TABLE mf_next.private_access(owner_id uuid PRIMARY KEY REFERENCES auth.users,status text DEFAULT 'active');
CREATE TABLE mf_next.platform_admin(owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access);
CREATE TABLE mf_next.test_identity(singleton boolean PRIMARY KEY DEFAULT true,owner_id uuid REFERENCES mf_next.private_access);
CREATE TABLE mf_next.technical_backup_owner(singleton boolean PRIMARY KEY DEFAULT true,owner_id uuid REFERENCES auth.users);
CREATE TABLE mf_next.accounts(owner_id uuid REFERENCES mf_next.app_owner, balance int);
INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now());
INSERT INTO mf_next.app_owner VALUES ('00000000-0000-0000-0000-000000000001');
INSERT INTO mf_next.private_access(owner_id) SELECT owner_id FROM mf_next.app_owner;
INSERT INTO mf_next.technical_backup_owner(owner_id) SELECT owner_id FROM mf_next.app_owner;
INSERT INTO mf_next.accounts SELECT owner_id,1234 FROM mf_next.app_owner;
SQL
candidate=sql/BOOTSTRAP_SEPARATE_OFFICIAL_AND_LAB_CANDIDATE.sql
if { echo 'BEGIN;'; cat "$candidate"; echo 'COMMIT;'; } | psql -X -v ON_ERROR_STOP=1; then
  echo 'Missing UUIDs must abort'
  exit 1
fi
{
  echo 'BEGIN;'
  sed -e "s/official uuid := NULL/official uuid := '00000000-0000-0000-0000-000000000002'/" \
      -e "s/lab uuid := NULL/lab uuid := '00000000-0000-0000-0000-000000000001'/" "$candidate"
  cat <<'SQL'
DO $qa$
BEGIN
 IF (SELECT count(*) FROM mf_next.app_owner)<>2
 OR (SELECT owner_id FROM mf_next.platform_admin) IS DISTINCT FROM '00000000-0000-0000-0000-000000000002'::uuid
 OR (SELECT owner_id FROM mf_next.test_identity) IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid
 OR (SELECT owner_id FROM mf_next.technical_backup_owner) IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid
 OR NOT EXISTS(SELECT FROM mf_next.accounts WHERE owner_id='00000000-0000-0000-0000-000000000001' AND balance=1234)
 OR EXISTS(SELECT FROM mf_next.accounts WHERE owner_id='00000000-0000-0000-0000-000000000002')
 THEN RAISE EXCEPTION 'Identity or data preservation invariant failed'; END IF;
END $qa$;
COMMIT;
SQL
} | psql -X -v ON_ERROR_STOP=1
