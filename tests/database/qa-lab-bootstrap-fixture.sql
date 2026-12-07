\set ON_ERROR_STOP on
-- Isolated fixture only: verifies actual PostgreSQL execution of both candidate scripts.
CREATE SCHEMA auth;
CREATE SCHEMA mf_next;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
CREATE TABLE mf_next.app_owner(owner_id uuid PRIMARY KEY);
CREATE TABLE mf_next.private_access(owner_id uuid PRIMARY KEY,status text);
CREATE TABLE mf_next.technical_backup_owner(singleton boolean PRIMARY KEY,owner_id uuid);
CREATE TABLE mf_next.platform_admin(owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access);
CREATE TABLE mf_next.test_identity(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),owner_id uuid UNIQUE REFERENCES mf_next.private_access);
CREATE TABLE mf_next.access_invitation(accepted_owner uuid,created_by uuid,state text,email text);
CREATE TABLE mf_next.accounts(owner_id uuid);
CREATE TABLE mf_next.movements(owner_id uuid);
CREATE TABLE mf_next.module_state(owner_id uuid);
INSERT INTO auth.users VALUES('00000000-0000-0000-0000-000000000001','original@example.invalid',now()),('00000000-0000-0000-0000-000000000002','synthetic@example.invalid',now());
INSERT INTO mf_next.app_owner VALUES('00000000-0000-0000-0000-000000000001');
INSERT INTO mf_next.private_access VALUES('00000000-0000-0000-0000-000000000001','active');
INSERT INTO mf_next.technical_backup_owner VALUES(true,'00000000-0000-0000-0000-000000000001');
\ir ../../sql/BOOTSTRAP_ORIGINAL_ADMIN_CANDIDATE.sql
INSERT INTO mf_next.app_owner VALUES('00000000-0000-0000-0000-000000000002');
INSERT INTO mf_next.private_access VALUES('00000000-0000-0000-0000-000000000002','active');
INSERT INTO mf_next.access_invitation VALUES('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','accepted','synthetic@example.invalid');
INSERT INTO mf_next.accounts VALUES('00000000-0000-0000-0000-000000000001');
