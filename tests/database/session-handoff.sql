DO $$ BEGIN
 IF current_database()<>'mf_handoff_qa' THEN
  RAISE EXCEPTION 'Isolated service required';
 END IF;
END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA mf_next;
GRANT USAGE ON SCHEMA mf_next TO authenticated;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claims',true)::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz,updated_at timestamptz DEFAULT now());
CREATE TABLE mf_next.private_access(owner_id uuid PRIMARY KEY);
CREATE TABLE mf_next.revoked_session(owner_id uuid,session_id uuid,PRIMARY KEY(owner_id,session_id));
CREATE FUNCTION mf_next.private_access_active(p_owner uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (SELECT 1 FROM mf_next.private_access WHERE owner_id=p_owner)
$$;
CREATE FUNCTION mf_next.current_access_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.private_access_active(auth.uid()) AND EXISTS(
 SELECT 1 FROM auth.sessions s WHERE s.user_id=auth.uid() AND s.id::text=auth.jwt()->>'session_id'
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id))
$$;
\ir ../../sql/056_candidate_single_active_session.sql
BEGIN;
DO $qa$
DECLARE owner_a uuid:=gen_random_uuid(); owner_b uuid:=gen_random_uuid();
 first_a uuid:=gen_random_uuid(); second_a uuid:=gen_random_uuid(); first_b uuid:=gen_random_uuid();
BEGIN
 INSERT INTO mf_next.private_access VALUES(owner_a),(owner_b);
 INSERT INTO auth.sessions(id,user_id) VALUES(first_a,owner_a),(first_b,owner_b);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_a,'session_id',first_a)::text,true);
 SET LOCAL ROLE authenticated;
 IF mf_next.claim_application_session()->>'status'<>'active' THEN RAISE EXCEPTION 'First session failed'; END IF;
 RESET ROLE;
 INSERT INTO auth.sessions(id,user_id) VALUES(second_a,owner_a);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_a,'session_id',second_a)::text,true);
 SET LOCAL ROLE authenticated;
 IF mf_next.claim_application_session()->>'previous' IS DISTINCT FROM first_a::text
 OR mf_next.current_access_active() THEN RAISE EXCEPTION 'Unconfirmed handoff allowed'; END IF;
 IF mf_next.claim_application_session(first_a)->>'status'<>'active' THEN
  RAISE EXCEPTION 'Explicit handoff failed';
 END IF;
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'New session denied'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_a,'session_id',first_a)::text,true);
 IF mf_next.current_access_active() THEN RAISE EXCEPTION 'Previous session retained access'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_b,'session_id',first_b)::text,true);
 IF mf_next.claim_application_session()->>'status'<>'active' THEN
  RAISE EXCEPTION 'Independent identity lost access';
 END IF;
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Independent session denied'; END IF;
END $qa$;
ROLLBACK;
