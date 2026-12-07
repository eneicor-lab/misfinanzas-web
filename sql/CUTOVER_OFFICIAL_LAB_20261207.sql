-- INSTALLATION CANDIDATE. Requires coordinated release authorization. Source 57c4603e7c4807f5dafa05351a53d9fae0834232
-- Execute only after compatible web and signed Android are ready and recovery is approved.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
CREATE TEMP TABLE mf_rehearsal_identity ON COMMIT DROP AS
SELECT id FROM auth.users;
CREATE TEMP TABLE mf_rehearsal_identity_links ON COMMIT DROP AS
SELECT id,user_id FROM auth.identities;
CREATE TEMP TABLE mf_rehearsal_owners ON COMMIT DROP AS
SELECT owner_id FROM mf_next.app_owner;


-- SOURCE 023_candidate_notification_owner_resolution.sql
-- Candidate migration: device capability owner resolution; isolated QA required.

SET LOCAL lock_timeout='5s';
DO $migration$
DECLARE d text;
BEGIN
 SELECT pg_get_functiondef('mf_next.native_notification_poll(uuid,text,integer,jsonb)'::regprocedure) INTO d;
 IF position($old$SELECT owner_id INTO owner FROM mf_next.app_owner LIMIT 1;IF owner IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;$old$ IN d)>0 THEN
 EXECUTE replace(d,$old$SELECT owner_id INTO owner FROM mf_next.app_owner LIMIT 1;IF owner IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;$old$,$new$-- Resolve only a unique owner with the matching device capability.
 SELECT CASE WHEN count(*)=1 THEN min(m.owner_id::text)::uuid ELSE NULL END INTO owner
 FROM mf_next.module_state m JOIN mf_next.app_owner a ON a.owner_id=m.owner_id
 WHERE m.module='notifications' AND EXISTS (
 SELECT 1 FROM jsonb_array_elements(m.payload) r
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN r->>'id'='__mf_notification_devices__' THEN coalesce(r->'devices','[]'::jsonb) ELSE '[]'::jsonb END) d
 WHERE d->>'id'=p_device::text AND d->>'tokenHash'=encode(sha256(convert_to(p_token,'UTF8')),'hex')
 AND d->'revoked' IS DISTINCT FROM 'true'::jsonb);
 IF owner IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;$new$);
 ELSIF position('Resolve only a unique owner' IN d)=0 THEN
 RAISE EXCEPTION 'Unexpected notification contract; no changes applied';
 END IF;
END $migration$;
NOTIFY pgrst,'reload schema';



-- SOURCE 024_candidate_personal_backup_notice.sql
-- Candidate: explicit owner for personal backup notices. Do not install before access-policy QA.

CREATE OR REPLACE FUNCTION mf_next.report_personal_backup_result(p_owner uuid,p_run bigint,p_attempt integer,p_result text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid;v_revision integer;v_payload jsonb;v_notice jsonb;v_id text;v_next jsonb;v_pref jsonb;
BEGIN
 IF session_user<>'mf_backup' OR p_run<=0 OR p_attempt NOT BETWEEN 1 AND 100 OR p_result NOT IN ('success','failure') THEN RAISE EXCEPTION 'Backup reporting not permitted' USING ERRCODE='42501';END IF;
 SELECT owner_id INTO v_owner FROM mf_next.app_owner WHERE owner_id=p_owner;IF v_owner IS NULL THEN RETURN false;END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text||':notifications',0));
 SELECT m.revision,m.payload INTO v_revision,v_payload FROM mf_next.module_state m WHERE m.owner_id=v_owner AND m.module='notifications' FOR UPDATE;v_payload:=coalesce(v_payload,'[]'::jsonb);
 IF p_result='success' THEN
  SELECT coalesce(jsonb_agg(CASE WHEN value->>'id'='backup:active-failure' THEN value||jsonb_build_object('sourceInactive',true,'active',false,'attentionPending',false) ELSE value END),'[]'::jsonb) INTO v_payload FROM jsonb_array_elements(v_payload);
 END IF;
 v_id:=CASE WHEN p_result='failure' THEN 'backup:active-failure' ELSE 'backup:'||p_run||':'||p_attempt END;
 SELECT value INTO v_notice FROM jsonb_array_elements(v_payload) WHERE value->>'id'=v_id;
 IF v_notice->>'runId'=p_run::text AND v_notice->>'attempt'=p_attempt::text AND v_notice->>'result'=p_result THEN RETURN true;END IF;
 v_next:=jsonb_build_object('id',v_id,'title',CASE WHEN p_result='success' THEN 'Respaldo automático verificado y recuperable en Google Drive' ELSE 'El respaldo automático falló; revisa su estado antes de confiar en una copia nueva' END,'createdAt',now(),'read',false,'readAt',null,'sourceInactive',false,'active',p_result='failure','attentionPending',p_result='failure','kind',CASE WHEN p_result='failure' THEN 'critical' ELSE 'info' END,'nativeType',CASE WHEN p_result='failure' THEN 'backupFailure' ELSE 'backupSuccess' END,'module','backups','runId',p_run::text,'attempt',p_attempt,'result',p_result,'verifiedBy','personal-backup-workflow');
 IF v_notice IS NOT NULL AND NOT coalesce((v_notice->>'sourceInactive')::boolean,false) THEN v_next:=v_next||jsonb_build_object('read',coalesce(v_notice->'read','false'::jsonb),'readAt',v_notice->'readAt');END IF;
 SELECT coalesce(jsonb_agg(value),'[]'::jsonb) INTO v_payload FROM jsonb_array_elements(v_payload) WHERE value->>'id'<>v_id;v_payload:=v_payload||jsonb_build_array(v_next);
 IF octet_length(v_payload::text)>1048576 THEN RAISE EXCEPTION 'Notification state capacity reached';END IF;
 INSERT INTO mf_next.module_state(owner_id,module,revision,payload) VALUES(v_owner,'notifications',coalesce(v_revision,0)+1,v_payload) ON CONFLICT(owner_id,module) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=now();
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.report_personal_backup_result(uuid,bigint,integer,text) FROM PUBLIC,anon,authenticated;
-- No execution grant until the personal backup worker is authenticated and scoped.



-- SOURCE 025_candidate_private_access_registry.sql
-- Candidate private access registry. Not a complete authorization gate.

CREATE TABLE IF NOT EXISTS mf_next.private_access (
 owner_id uuid PRIMARY KEY REFERENCES auth.users(id),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
 last_activity timestamptz NOT NULL DEFAULT now(),
 suspended_at timestamptz,
 suspension_reason text,
 CHECK ((status='active' AND suspended_at IS NULL) OR (status='suspended' AND suspended_at IS NOT NULL))
);
ALTER TABLE mf_next.private_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.private_access FROM PUBLIC,anon,authenticated;
-- Preserve existing authorized identities; never auto-enroll new Auth accounts.
INSERT INTO mf_next.private_access(owner_id)
 SELECT owner_id FROM mf_next.app_owner ON CONFLICT(owner_id) DO NOTHING;
CREATE OR REPLACE FUNCTION mf_next.private_access_active(p_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM mf_next.private_access a WHERE a.owner_id=p_owner AND a.status='active')
$$;
REVOKE ALL ON FUNCTION mf_next.private_access_active(uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.record_personal_activity()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE mf_next.private_access SET last_activity=now()
 WHERE owner_id=auth.uid() AND status='active';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.record_personal_activity() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.record_personal_activity() TO authenticated;
-- No enrollment or administrative RPC exposed until authorization and concurrency QA.



-- SOURCE 026_candidate_access_gates.sql
-- Candidate: restrictive owner policies and explicit RPC gates.
-- Requires 023 and 025. Review all SECURITY DEFINER functions before deployment.

CREATE OR REPLACE FUNCTION mf_next.current_access_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.private_access_active(auth.uid())
$$;
REVOKE ALL ON FUNCTION mf_next.current_access_active() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.current_access_active() TO authenticated;
DO $policies$
DECLARE t record;
BEGIN
 FOR t IN SELECT c.relname FROM pg_catalog.pg_class c
 JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
 WHERE n.nspname='mf_next' AND c.relkind IN ('r','p') AND c.relrowsecurity
 AND a.attname='owner_id' AND NOT a.attisdropped AND c.relname<>'private_access'
 LOOP
 EXECUTE format('DROP POLICY IF EXISTS private_access_gate ON mf_next.%I',t.relname);
 EXECUTE format('CREATE POLICY private_access_gate ON mf_next.%I AS RESTRICTIVE FOR ALL TO authenticated USING (owner_id=auth.uid() AND mf_next.current_access_active()) WITH CHECK (owner_id=auth.uid() AND mf_next.current_access_active())',t.relname);
 END LOOP;
END $policies$;
DO $rpc$
DECLARE d text; signature text; anchor text;
BEGIN
 FOREACH signature IN ARRAY ARRAY['mf_next.native_notification_register(uuid,text,boolean)','mf_next.native_notification_poll(uuid,text,integer,jsonb)'] LOOP
 SELECT pg_get_functiondef(signature::regprocedure) INTO d;
 anchor:=CASE WHEN signature LIKE '%register%' THEN 'IF owner IS NULL OR NOT EXISTS' ELSE 'IF owner IS NULL THEN RETURN jsonb_build_object(''authorized'',false);END IF;' END;
 IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected RPC definition: %',signature; END IF;
 IF signature LIKE '%register%' THEN
 d:=replace(d,anchor,'IF owner IS NULL OR NOT mf_next.private_access_active(owner) OR NOT EXISTS');
 ELSE
 d:=replace(d,anchor,'IF owner IS NULL OR NOT mf_next.private_access_active(owner) THEN RETURN jsonb_build_object(''authorized'',false);END IF;');
 END IF;
 EXECUTE d;
 END LOOP;
END $rpc$;
NOTIFY pgrst,'reload schema';



-- SOURCE 027_candidate_inactivity_policy.sql
-- Candidate inactivity policy and idempotent suspension sweep.
-- Requires 025. No scheduler or client execution grant is installed here.

CREATE TABLE IF NOT EXISTS mf_next.inactivity_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 first_warning_days integer NOT NULL DEFAULT 60,
 second_warning_days integer NOT NULL DEFAULT 80,
 suspension_days integer NOT NULL DEFAULT 90,
 CHECK(first_warning_days>0 AND first_warning_days<second_warning_days AND second_warning_days<suspension_days)
);
ALTER TABLE mf_next.inactivity_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.inactivity_policy FROM PUBLIC,anon,authenticated;
INSERT INTO mf_next.inactivity_policy(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS mf_next.inactivity_events (
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 activity_epoch timestamptz NOT NULL,
 stage text NOT NULL CHECK(stage IN ('warning1','warning2','suspended')),
 created_at timestamptz NOT NULL DEFAULT now(),
 delivered_at timestamptz,
 PRIMARY KEY(owner_id,activity_epoch,stage)
);
ALTER TABLE mf_next.inactivity_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.inactivity_events FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.sweep_inactivity()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p mf_next.inactivity_policy%ROWTYPE; a mf_next.private_access%ROWTYPE; stage_name text; suspended_count integer:=0;
BEGIN
 SELECT * INTO STRICT p FROM mf_next.inactivity_policy WHERE singleton;
 FOR a IN SELECT * FROM mf_next.private_access WHERE status='active' AND last_activity<=now()-make_interval(days=>p.first_warning_days) FOR UPDATE LOOP
 stage_name:=CASE WHEN a.last_activity<=now()-make_interval(days=>p.suspension_days) THEN 'suspended' WHEN a.last_activity<=now()-make_interval(days=>p.second_warning_days) THEN 'warning2' ELSE 'warning1' END;
 INSERT INTO mf_next.inactivity_events(owner_id,activity_epoch,stage) VALUES(a.owner_id,a.last_activity,stage_name) ON CONFLICT DO NOTHING;
 IF stage_name='suspended' THEN
 UPDATE mf_next.private_access SET status='suspended',suspended_at=now(),suspension_reason='inactivity' WHERE owner_id=a.owner_id AND status='active';
 IF FOUND THEN suspended_count:=suspended_count+1; END IF;
 END IF;
 END LOOP;
 RETURN suspended_count;
END $$;
REVOKE ALL ON FUNCTION mf_next.sweep_inactivity() FROM PUBLIC,anon,authenticated;



-- SOURCE 028_candidate_platform_admin.sql
-- Candidate administrative control. No automatic administrator assignment.

CREATE TABLE IF NOT EXISTS mf_next.platform_admin (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id)
);
ALTER TABLE mf_next.platform_admin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.platform_admin FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.private_access_active(auth.uid()) AND EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=auth.uid())
$$;
REVOKE ALL ON FUNCTION mf_next.is_platform_admin() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.is_platform_admin() TO authenticated;
CREATE OR REPLACE FUNCTION mf_next.admin_access_status(p_owner uuid,p_active boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.is_platform_admin() OR p_owner IS NULL OR p_active IS NULL OR p_owner=auth.uid() OR EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=p_owner) THEN
 RAISE EXCEPTION 'Operation not permitted' USING ERRCODE='42501';
 END IF;
 UPDATE mf_next.private_access SET status=CASE WHEN p_active THEN 'active' ELSE 'suspended' END,
 suspended_at=CASE WHEN p_active THEN NULL ELSE now() END,
 suspension_reason=CASE WHEN p_active THEN NULL ELSE 'administrative' END,
 last_activity=CASE WHEN p_active AND status='suspended' THEN now() ELSE last_activity END
 WHERE owner_id=p_owner AND status<>CASE WHEN p_active THEN 'active' ELSE 'suspended' END;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.admin_access_status(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.admin_access_status(uuid,boolean) TO authenticated;
-- Bootstrap administrator explicitly after verifying titular identity. Session revocation and audit required before release.



-- SOURCE 029_candidate_invitation_capacity.sql
-- Candidate invitation capacity reservation. Delivery and Auth acceptance are separate.

CREATE TABLE IF NOT EXISTS mf_next.access_capacity (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 max_users integer CHECK(max_users>0),
 invitation_minutes integer CHECK(invitation_minutes>0)
);
INSERT INTO mf_next.access_capacity(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS mf_next.access_invitation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text NOT NULL CHECK(email=lower(btrim(email))),
 created_by uuid NOT NULL REFERENCES mf_next.platform_admin(owner_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','revoked','expired')),
 CHECK(expires_at>created_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS access_invitation_pending_email ON mf_next.access_invitation(email) WHERE state='pending';
ALTER TABLE mf_next.access_capacity ENABLE ROW LEVEL SECURITY;
ALTER TABLE mf_next.access_invitation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.access_capacity,mf_next.access_invitation FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.reserve_invitation(p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg mf_next.access_capacity%ROWTYPE; invitation_id uuid; normalized text:=lower(btrim(p_email));
BEGIN
 IF NOT mf_next.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF normalized IS NULL OR length(normalized)>254 OR normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid email'; END IF;
 SELECT * INTO STRICT cfg FROM mf_next.access_capacity WHERE singleton FOR UPDATE;
 IF cfg.max_users IS NULL OR cfg.invitation_minutes IS NULL THEN RAISE EXCEPTION 'Capacity and invitation duration must be configured'; END IF;
 UPDATE mf_next.access_invitation SET state='expired' WHERE state='pending' AND expires_at<=now();
 IF EXISTS(SELECT 1 FROM auth.users u JOIN mf_next.private_access a ON a.owner_id=u.id WHERE lower(u.email)=normalized) THEN RAISE EXCEPTION 'Identity already authorized'; END IF;
 IF (SELECT count(*) FROM mf_next.private_access)+(SELECT count(*) FROM mf_next.access_invitation WHERE state='pending')>=cfg.max_users THEN RAISE EXCEPTION 'Authorized capacity reached'; END IF;
 INSERT INTO mf_next.access_invitation(email,created_by,expires_at) VALUES(normalized,auth.uid(),now()+make_interval(mins=>cfg.invitation_minutes)) RETURNING id INTO invitation_id;
 RETURN invitation_id;
END $$;
REVOKE ALL ON FUNCTION mf_next.reserve_invitation(text) FROM PUBLIC,anon,authenticated;
-- Do not expose reservation until trusted delivery, acceptance and cancellation share the capacity lock.



-- SOURCE 030_candidate_invitation_acceptance.sql
-- Candidate invitation acceptance. Requires 025, 028, 029.
-- Enrollment into app_owner requires separate review of its actual constraints.

ALTER TABLE mf_next.access_invitation ADD COLUMN IF NOT EXISTS accepted_owner uuid REFERENCES auth.users(id);
ALTER TABLE mf_next.access_invitation ADD COLUMN IF NOT EXISTS accepted_at timestamptz;
CREATE OR REPLACE FUNCTION mf_next.accept_private_invitation(p_invitation uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid:=auth.uid(); v_email text; v_inv mf_next.access_invitation%ROWTYPE; cfg mf_next.access_capacity%ROWTYPE;
BEGIN
 IF v_owner IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT lower(email) INTO v_email FROM auth.users WHERE id=v_owner AND email_confirmed_at IS NOT NULL;
 IF v_email IS NULL THEN RAISE EXCEPTION 'Verified email required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT cfg FROM mf_next.access_capacity WHERE singleton FOR UPDATE;
 SELECT * INTO v_inv FROM mf_next.access_invitation WHERE id=p_invitation FOR UPDATE;
 IF NOT FOUND OR v_inv.email IS DISTINCT FROM v_email THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 IF v_inv.state='accepted' AND v_inv.accepted_owner=v_owner THEN RETURN true; END IF;
 IF v_inv.state<>'pending' OR v_inv.expires_at<=now() THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 IF cfg.max_users IS NULL OR (SELECT count(*) FROM mf_next.private_access)>=cfg.max_users THEN RAISE EXCEPTION 'Capacity reached'; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner) THEN RAISE EXCEPTION 'Identity already enrolled'; END IF;
 INSERT INTO mf_next.private_access(owner_id) VALUES(v_owner);
 UPDATE mf_next.access_invitation SET state='accepted',accepted_owner=v_owner,accepted_at=now() WHERE id=p_invitation;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.accept_private_invitation(uuid) FROM PUBLIC,anon,authenticated;
-- Intentionally unavailable to clients until app_owner enrollment, Auth delivery and full gates are integrated.



-- SOURCE 031_candidate_personal_onboarding.sql
-- Candidate resumable onboarding state; financial writes remain in existing modules.

CREATE TABLE IF NOT EXISTS mf_next.personal_onboarding (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id),
 revision integer NOT NULL DEFAULT 0,
 completed_steps text[] NOT NULL DEFAULT '{}',
 finished_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE mf_next.personal_onboarding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_onboarding FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.get_personal_onboarding()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r mf_next.personal_onboarding%ROWTYPE;
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM mf_next.personal_onboarding WHERE owner_id=auth.uid();
 RETURN jsonb_build_object('revision',coalesce(r.revision,0),'completedSteps',coalesce(r.completed_steps,'{}'::text[]),'finishedAt',r.finished_at);
END $$;
CREATE OR REPLACE FUNCTION mf_next.save_personal_onboarding(p_revision integer,p_steps text[],p_finish boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r mf_next.personal_onboarding%ROWTYPE;
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_steps IS NULL OR p_finish IS NULL OR array_position(p_steps,NULL) IS NOT NULL OR cardinality(p_steps)>9 OR NOT p_steps <@ ARRAY['profile','accounts','debts','catalogs','obligations','goals','notifications','backup','security']::text[] THEN RAISE EXCEPTION 'Invalid onboarding state'; END IF;
 INSERT INTO mf_next.personal_onboarding(owner_id) VALUES(auth.uid()) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT r FROM mf_next.personal_onboarding WHERE owner_id=auth.uid() FOR UPDATE;
 IF r.revision<>p_revision THEN RAISE EXCEPTION 'Revision conflict' USING ERRCODE='40001'; END IF;
 UPDATE mf_next.personal_onboarding SET revision=revision+1,completed_steps=ARRAY(SELECT DISTINCT unnest(p_steps) ORDER BY 1),finished_at=CASE WHEN p_finish THEN coalesce(finished_at,now()) ELSE finished_at END,updated_at=now() WHERE owner_id=auth.uid();
 RETURN mf_next.get_personal_onboarding();
END $$;
REVOKE ALL ON FUNCTION mf_next.get_personal_onboarding(),mf_next.save_personal_onboarding(integer,text[],boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.get_personal_onboarding(),mf_next.save_personal_onboarding(integer,text[],boolean) TO authenticated;



-- SOURCE 032_candidate_backup_change_tracking.sql
-- Candidate DEC-MF-007: transactional tracking of recoverable module changes.
-- Requires 025. Worker snapshot/verification and other recoverable stores require separate QA.

CREATE TABLE IF NOT EXISTS mf_next.personal_backup_revision (
 owner_id uuid PRIMARY KEY REFERENCES auth.users(id),
 data_revision bigint NOT NULL DEFAULT 1 CHECK(data_revision>0),
 backed_revision bigint NOT NULL DEFAULT 0 CHECK(backed_revision>=0 AND backed_revision<=data_revision),
 last_change_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_verified_backup_at timestamptz
);
ALTER TABLE mf_next.personal_backup_revision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_backup_revision FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.track_recoverable_module_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid; v_module text;
BEGIN
 IF TG_OP='DELETE' THEN v_owner:=OLD.owner_id; v_module:=OLD.module;
 ELSE v_owner:=NEW.owner_id; v_module:=NEW.module; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.module IS DISTINCT FROM OLD.module THEN
   RAISE EXCEPTION 'Module identity is immutable';
  END IF;
  IF NEW.payload IS NOT DISTINCT FROM OLD.payload THEN RETURN NEW; END IF;
  IF v_module='preferences' AND jsonb_typeof(NEW.payload)='object' AND jsonb_typeof(OLD.payload)='object' AND (NEW.payload-'lastBackupAt') IS NOT DISTINCT FROM (OLD.payload-'lastBackupAt') THEN RETURN NEW; END IF;
 END IF;
 IF v_module IN ('book','catalogs','planning','reminders','preferences') THEN
  INSERT INTO mf_next.personal_backup_revision(owner_id) VALUES(v_owner)
  ON CONFLICT(owner_id) DO UPDATE SET data_revision=mf_next.personal_backup_revision.data_revision+1,last_change_at=clock_timestamp();
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION mf_next.track_recoverable_module_change() FROM PUBLIC,anon,authenticated;
LOCK TABLE mf_next.module_state IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO mf_next.personal_backup_revision(owner_id)
 SELECT DISTINCT owner_id FROM mf_next.module_state WHERE module IN ('book','catalogs','planning','reminders','preferences')
 ON CONFLICT(owner_id) DO NOTHING;
DROP TRIGGER IF EXISTS track_recoverable_module_change ON mf_next.module_state;
CREATE TRIGGER track_recoverable_module_change AFTER INSERT OR UPDATE OR DELETE ON mf_next.module_state
 FOR EACH ROW EXECUTE FUNCTION mf_next.track_recoverable_module_change();



-- SOURCE 033_candidate_backup_snapshot.sql
-- Candidate internal snapshot contract. Requires 032.
-- No client or worker grants until scoped worker authentication and Drive verification exist.

CREATE OR REPLACE FUNCTION mf_next.personal_backup_snapshot(p_owner uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('owner',r.owner_id,'revision',r.data_revision,
 'modules',coalesce((SELECT jsonb_object_agg(m.module,CASE WHEN m.module='preferences' AND jsonb_typeof(m.payload)='object' THEN m.payload-'lastBackupAt' ELSE m.payload END) FROM mf_next.module_state m
 WHERE m.owner_id=r.owner_id AND m.module IN ('book','catalogs','planning','reminders','preferences')),'{}'::jsonb))
 FROM mf_next.personal_backup_revision r
 WHERE r.owner_id=p_owner AND r.data_revision>r.backed_revision
 AND mf_next.private_access_active(r.owner_id)
$$;
REVOKE ALL ON FUNCTION mf_next.personal_backup_snapshot(uuid) FROM PUBLIC,anon,authenticated;
-- Internal acknowledgement only: caller must verify durable encrypted object and its digest.
CREATE OR REPLACE FUNCTION mf_next.ack_personal_backup_revision(p_owner uuid,p_revision bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE mf_next.personal_backup_revision
 SET backed_revision=p_revision,last_verified_backup_at=clock_timestamp()
 WHERE owner_id=p_owner AND p_revision>backed_revision AND p_revision<=data_revision;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.ack_personal_backup_revision(uuid,bigint) FROM PUBLIC,anon,authenticated;



-- SOURCE 034_candidate_backup_receipts.sql
-- Candidate receipt ledger. Requires 033; trusted worker integration still required.

CREATE TABLE IF NOT EXISTS mf_next.personal_backup_receipt (
 owner_id uuid NOT NULL REFERENCES mf_next.personal_backup_revision(owner_id),
 revision bigint NOT NULL CHECK(revision>0),
 object_id text NOT NULL CHECK(length(object_id) BETWEEN 1 AND 512),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,revision),
 UNIQUE(owner_id,object_id)
);
ALTER TABLE mf_next.personal_backup_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_backup_receipt FROM PUBLIC,anon,authenticated;
DROP FUNCTION mf_next.ack_personal_backup_revision(uuid,bigint);
CREATE OR REPLACE FUNCTION mf_next.ack_personal_backup_revision(p_owner uuid,p_revision bigint,p_object_id text,p_sha256 text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r mf_next.personal_backup_revision%ROWTYPE;
BEGIN
 SELECT * INTO r FROM mf_next.personal_backup_revision WHERE owner_id=p_owner FOR UPDATE;
 IF NOT FOUND OR p_revision IS NULL OR p_revision<1 OR p_revision>r.data_revision THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.personal_backup_receipt WHERE owner_id=p_owner AND revision=p_revision) THEN
  RETURN EXISTS(SELECT 1 FROM mf_next.personal_backup_receipt WHERE owner_id=p_owner AND revision=p_revision AND object_id=p_object_id AND sha256=p_sha256);
 END IF;
 IF p_revision<=r.backed_revision THEN RETURN false; END IF;
 INSERT INTO mf_next.personal_backup_receipt(owner_id,revision,object_id,sha256) VALUES(p_owner,p_revision,p_object_id,p_sha256);
 UPDATE mf_next.personal_backup_revision SET backed_revision=p_revision,last_verified_backup_at=clock_timestamp() WHERE owner_id=p_owner;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.ack_personal_backup_revision(uuid,bigint,text,text) FROM PUBLIC,anon,authenticated;



-- SOURCE 035_candidate_personal_backup_status.sql
-- Candidate owner-only status; no Drive identifiers or credentials exposed.

CREATE OR REPLACE FUNCTION mf_next.personal_backup_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT mf_next.private_access_active(auth.uid()) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 SELECT jsonb_build_object('lastActivity',a.last_activity,'lastChange',r.last_change_at,
 'lastVerifiedBackup',r.last_verified_backup_at,'dataRevision',r.data_revision,
 'backedRevision',r.backed_revision,'status',CASE WHEN r.owner_id IS NULL THEN 'untracked'
 WHEN r.data_revision>r.backed_revision THEN 'pending' ELSE 'current' END)
 INTO result FROM mf_next.private_access a
 LEFT JOIN mf_next.personal_backup_revision r ON r.owner_id=a.owner_id
 WHERE a.owner_id=auth.uid();
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION mf_next.personal_backup_status() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mf_next.personal_backup_status() TO authenticated;



-- SOURCE 036_candidate_session_revocation.sql
-- Candidate session-level revocation, not yet device enrollment or MFA.

CREATE TABLE IF NOT EXISTS mf_next.revoked_session (
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 session_id uuid NOT NULL,
 revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,session_id)
);
ALTER TABLE mf_next.revoked_session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.revoked_session FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.current_access_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.private_access_active(auth.uid()) AND EXISTS(
 SELECT 1 FROM auth.sessions s WHERE s.user_id=auth.uid()
 AND s.id::text=auth.jwt()->>'session_id'
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id))
$$;
CREATE OR REPLACE FUNCTION mf_next.revoke_other_sessions()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT s.user_id,s.id FROM auth.sessions s WHERE s.user_id=auth.uid()
 AND s.id::text<>auth.jwt()->>'session_id' ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;
-- Keep revocation operation internal until step-up authentication and all RPC gates are verified.
REVOKE ALL ON FUNCTION mf_next.revoke_other_sessions() FROM PUBLIC,anon,authenticated;



-- SOURCE 037_candidate_notification_session_gate.sql
-- Candidate: reject revoked sessions in native notification capability paths.
-- Requires 023, 026 and 036. Fail closed if expected definitions differ.

DO $patch$
DECLARE d text; anchor text;
BEGIN
 SELECT pg_get_functiondef('mf_next.native_notification_register(uuid,text,boolean)'::regprocedure) INTO d;
 anchor:='IF owner IS NULL OR NOT mf_next.private_access_active(owner) OR NOT EXISTS';
 IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected registration definition'; END IF;
 EXECUTE replace(d,anchor,'IF owner IS NULL OR NOT mf_next.current_access_active() OR NOT EXISTS');
 SELECT pg_get_functiondef('mf_next.native_notification_poll(uuid,text,integer,jsonb)'::regprocedure) INTO d;
 anchor:='IF NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id WHERE s.id=(device->>''session'')::uuid AND s.user_id=owner';
 IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected poll definition'; END IF;
 EXECUTE replace(d,anchor,anchor||' AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id)');
END $patch$;



-- SOURCE 038_candidate_session_rpc_gates.sql
-- Candidate: extend session gate to personal status, activity and administration.

DO $patch$
DECLARE sig text; d text; anchor text;
BEGIN
 FOREACH sig IN ARRAY ARRAY['mf_next.personal_backup_status()','mf_next.is_platform_admin()'] LOOP
 SELECT pg_get_functiondef(sig::regprocedure) INTO d;
 anchor:='mf_next.private_access_active(auth.uid())';
 IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected definition: %',sig; END IF;
 EXECUTE replace(d,anchor,'mf_next.current_access_active()');
 END LOOP;
END $patch$;
CREATE OR REPLACE FUNCTION mf_next.record_personal_activity()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RETURN false; END IF;
 UPDATE mf_next.private_access SET last_activity=greatest(last_activity,clock_timestamp())
 WHERE owner_id=auth.uid() AND status='active';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.record_personal_activity() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.record_personal_activity() TO authenticated;



-- SOURCE 039_candidate_session_inventory.sql
-- Candidate owner-scoped session inventory and targeted revocation.
-- Requires 036. No client grants until MFA and complete server gates are validated.

CREATE OR REPLACE FUNCTION mf_next.personal_session_inventory()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
 'sessionId',s.id,'current',s.id::text=auth.jwt()->>'session_id',
 'createdAt',s.created_at,'revoked',r.session_id IS NOT NULL)
 ORDER BY s.created_at DESC)
 FROM auth.sessions s LEFT JOIN mf_next.revoked_session r
 ON r.owner_id=s.user_id AND r.session_id=s.id WHERE s.user_id=auth.uid()),'[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION mf_next.revoke_personal_session(p_session uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
 RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501'; END IF;
 IF p_session IS NULL OR p_session::text=auth.jwt()->>'session_id' THEN RETURN false; END IF;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT s.user_id,s.id FROM auth.sessions s WHERE s.user_id=auth.uid() AND s.id=p_session
 ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM mf_next.revoked_session WHERE owner_id=auth.uid() AND session_id=p_session);
END $$;
REVOKE ALL ON FUNCTION mf_next.personal_session_inventory(),mf_next.revoke_personal_session(uuid) FROM PUBLIC,anon,authenticated;



-- SOURCE 040_candidate_session_labels.sql
-- Candidate session labels, not proof of physical device identity.

CREATE TABLE IF NOT EXISTS mf_next.personal_session_label(
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 session_id uuid NOT NULL,
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 platform text NOT NULL CHECK(platform IN ('web','android')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,session_id)
);
ALTER TABLE mf_next.personal_session_label ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_session_label FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.label_current_session(p_label text,p_platform text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 INSERT INTO mf_next.personal_session_label(owner_id,session_id,label,platform)
 VALUES(auth.uid(),(auth.jwt()->>'session_id')::uuid,btrim(p_label),p_platform)
 ON CONFLICT(owner_id,session_id) DO UPDATE SET label=excluded.label,platform=excluded.platform,updated_at=clock_timestamp();
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.label_current_session(text,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.personal_session_inventory()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('sessionId',s.id,'current',s.id::text=auth.jwt()->>'session_id','createdAt',s.created_at,'revoked',r.session_id IS NOT NULL,'label',l.label,'platform',l.platform) ORDER BY s.created_at DESC)
 FROM auth.sessions s LEFT JOIN mf_next.revoked_session r ON r.owner_id=s.user_id AND r.session_id=s.id
 LEFT JOIN mf_next.personal_session_label l ON l.owner_id=s.user_id AND l.session_id=s.id
 WHERE s.user_id=auth.uid()),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION mf_next.personal_session_inventory() FROM PUBLIC,anon,authenticated;



-- SOURCE 041_candidate_test_identity.sql
-- Permanent test identity registry. No destructive operation or client grants.

CREATE TABLE IF NOT EXISTS mf_next.test_identity(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 owner_id uuid NOT NULL UNIQUE REFERENCES mf_next.private_access(owner_id),
 registered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE mf_next.test_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.test_identity FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.is_test_identity()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.current_access_active() AND EXISTS(
 SELECT 1 FROM mf_next.test_identity WHERE owner_id=auth.uid())
$$;
REVOKE ALL ON FUNCTION mf_next.is_test_identity() FROM PUBLIC,anon,authenticated;



-- SOURCE 042_candidate_test_administration.sql
-- Operate only on the pre-provisioned permanent test identity.
-- No client grants until isolated SQL QA and MFA validation.

CREATE OR REPLACE FUNCTION mf_next.admin_test_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.is_platform_admin() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
 RAISE EXCEPTION 'Operation not permitted' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_build_object('configured',true,'status',a.status,'lastActivity',a.last_activity)
 FROM mf_next.test_identity t JOIN mf_next.private_access a ON a.owner_id=t.owner_id),'{"configured":false}'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION mf_next.admin_set_test_active(p_active boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid;
BEGIN
 IF NOT mf_next.is_platform_admin() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR p_active IS NULL THEN
 RAISE EXCEPTION 'Operation not permitted' USING ERRCODE='42501'; END IF;
 SELECT owner_id INTO v_owner FROM mf_next.test_identity WHERE singleton FOR UPDATE;
 IF v_owner IS NULL OR v_owner=auth.uid() OR EXISTS(SELECT 1 FROM mf_next.platform_admin WHERE owner_id=v_owner) THEN
 RAISE EXCEPTION 'Test identity not safely configured' USING ERRCODE='42501'; END IF;
 PERFORM mf_next.admin_access_status(v_owner,p_active);
 IF NOT p_active THEN
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT user_id,id FROM auth.sessions WHERE user_id=v_owner ON CONFLICT DO NOTHING;
 END IF;
 RETURN EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner AND status=CASE WHEN p_active THEN 'active' ELSE 'suspended' END);
END $$;
REVOKE ALL ON FUNCTION mf_next.admin_test_status(),mf_next.admin_set_test_active(boolean) FROM PUBLIC,anon,authenticated;



-- SOURCE 043_candidate_disable_legacy_release.sql
-- Retire the legacy privileged entry point without touching data or receipts.

DO $disable$
DECLARE
  target regprocedure := to_regprocedure('mf_next.release_admin(uuid,text,jsonb)');
BEGIN
  IF target IS NULL THEN
    RAISE EXCEPTION 'Legacy release contract missing; verify the environment before applying';
  END IF;

  EXECUTE format(
    'CREATE OR REPLACE FUNCTION mf_next.release_admin(%s) RETURNS %s
     LANGUAGE plpgsql SECURITY INVOKER SET search_path = %L AS %L',
    pg_get_function_arguments(target),
    pg_get_function_result(target),
    '',
    'BEGIN RAISE EXCEPTION USING ERRCODE = ''42501'', MESSAGE = ''Legacy release is disabled''; END'
  );

  REVOKE ALL ON FUNCTION mf_next.release_admin(uuid,text,jsonb)
    FROM PUBLIC, anon, authenticated, service_role;
END $disable$;



-- SOURCE 044_candidate_test_admin_api.sql
-- Expose only the scoped, MFA-gated test identity operations.

GRANT EXECUTE ON FUNCTION mf_next.admin_test_status(),
  mf_next.admin_set_test_active(boolean) TO authenticated;



-- SOURCE 045_candidate_test_reset_snapshot.sql
-- Internal snapshot for the permanent test-account reset workflow.
-- Off-device encryption, storage and a restore rehearsal remain separate controls.

CREATE OR REPLACE FUNCTION mf_next.test_reset_snapshot()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT pg_catalog.jsonb_build_object(
   'format','mf-test-module-snapshot-v1',
   'owner',t.owner_id,
   'dataRevision',r.data_revision,
   'modules',coalesce((
     SELECT pg_catalog.jsonb_agg(
       pg_catalog.jsonb_build_object(
         'module',m.module,'revision',m.revision,'payload',m.payload,'updatedAt',m.updated_at
       ) ORDER BY m.module
     )
     FROM mf_next.module_state m WHERE m.owner_id=t.owner_id
   ),'[]'::jsonb)
 )
 FROM mf_next.test_identity t
 JOIN mf_next.private_access a ON a.owner_id=t.owner_id
 JOIN mf_next.personal_backup_revision r ON r.owner_id=t.owner_id
 WHERE t.singleton AND a.status='suspended'
 AND NOT EXISTS(SELECT 1 FROM mf_next.platform_admin p WHERE p.owner_id=t.owner_id)
$$;
REVOKE ALL ON FUNCTION mf_next.test_reset_snapshot() FROM PUBLIC,anon,authenticated,service_role;



-- SOURCE 046_candidate_scoped_test_reset.sql
-- Internal use only. The worker must verify an isolated restore before recording a receipt.

CREATE TABLE IF NOT EXISTS mf_next.test_reset_receipt (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[0-9a-f]{64}$'),
 cipher_sha256 text NOT NULL CHECK(cipher_sha256 ~ '^[0-9a-f]{64}$'),
 object_id text NOT NULL UNIQUE CHECK(length(object_id) BETWEEN 1 AND 512),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 consumed_at timestamptz
);
ALTER TABLE mf_next.test_reset_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.test_reset_receipt FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION mf_next.reset_test_modules(p_receipt bigint,p_confirmation text)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 v_owner uuid;
 v_receipt mf_next.test_reset_receipt%ROWTYPE;
 v_snapshot jsonb;
 v_rows integer;
BEGIN
 IF p_confirmation IS DISTINCT FROM 'REINICIAR DATOS DE PRUEBAS' THEN
  RAISE EXCEPTION 'Confirmation required' USING ERRCODE='42501';
 END IF;
 SELECT owner_id INTO v_owner FROM mf_next.test_identity WHERE singleton FOR UPDATE;
 SELECT * INTO v_receipt FROM mf_next.test_reset_receipt WHERE id=p_receipt FOR UPDATE;
 IF v_owner IS NULL OR v_receipt.owner_id IS DISTINCT FROM v_owner
    OR v_receipt.consumed_at IS NOT NULL THEN
  RAISE EXCEPTION 'Current verified test receipt required' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM mf_next.private_access WHERE owner_id=v_owner AND status='suspended' FOR UPDATE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'Test identity must remain suspended' USING ERRCODE='42501';
 END IF;
 -- Serialize the repair with any pending module write before comparing the snapshot.
 LOCK TABLE mf_next.module_state IN SHARE ROW EXCLUSIVE MODE;
 v_snapshot:=mf_next.test_reset_snapshot();
 IF v_snapshot IS NULL OR jsonb_array_length(v_snapshot->'modules')=0
    OR encode(sha256(convert_to(v_snapshot::text,'UTF8')),'hex') IS DISTINCT FROM v_receipt.snapshot_sha256 THEN
  RAISE EXCEPTION 'Test snapshot changed or is no longer eligible' USING ERRCODE='PT409';
 END IF;
 DELETE FROM mf_next.module_state WHERE owner_id=v_owner;
 GET DIAGNOSTICS v_rows=ROW_COUNT;
 UPDATE mf_next.test_reset_receipt SET consumed_at=clock_timestamp() WHERE id=p_receipt;
 RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION mf_next.reset_test_modules(bigint,text) FROM PUBLIC,anon,authenticated,service_role;



-- SOURCE 047_candidate_multi_owner_enrollment.sql
-- Candidate only: apply after 046 in isolated QA; never execute historical sole-owner bind scripts afterward.

SET LOCAL lock_timeout='5s';
LOCK TABLE mf_next.app_owner IN ACCESS EXCLUSIVE MODE;
-- Preserve the identity that configured the technical backup before enabling invitations.
CREATE TABLE IF NOT EXISTS mf_next.technical_backup_owner (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 owner_id uuid NOT NULL REFERENCES auth.users(id)
);
ALTER TABLE mf_next.technical_backup_owner ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.technical_backup_owner FROM PUBLIC,anon,authenticated;
INSERT INTO mf_next.technical_backup_owner(owner_id)
 SELECT owner_id FROM mf_next.app_owner
 WHERE (SELECT count(*) FROM mf_next.app_owner)=1
 ON CONFLICT(singleton) DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM mf_next.technical_backup_owner) THEN
  RAISE EXCEPTION 'Cannot establish original technical backup owner';
 END IF;
END $$;
CREATE OR REPLACE FUNCTION mf_next.technical_backup_schedule()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT m.payload->'backupSettings' FROM mf_next.technical_backup_owner a
 JOIN mf_next.module_state m USING(owner_id) WHERE m.module='preferences'),'{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION mf_next.technical_backup_schedule() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mf_next.technical_backup_schedule() TO mf_backup;
ALTER TABLE mf_next.app_owner DROP CONSTRAINT IF EXISTS app_owner_pkey;
ALTER TABLE mf_next.app_owner DROP COLUMN IF EXISTS slot;
ALTER TABLE mf_next.app_owner ADD PRIMARY KEY(owner_id);
ALTER TABLE mf_next.app_owner ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.app_owner FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.accept_private_invitation(p_invitation uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid:=auth.uid(); v_email text; v_inv mf_next.access_invitation%ROWTYPE; cfg mf_next.access_capacity%ROWTYPE;
BEGIN
 IF v_owner IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT lower(email) INTO v_email FROM auth.users WHERE id=v_owner AND email_confirmed_at IS NOT NULL;
 IF v_email IS NULL THEN RAISE EXCEPTION 'Verified email required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT cfg FROM mf_next.access_capacity WHERE singleton FOR UPDATE;
 SELECT * INTO v_inv FROM mf_next.access_invitation WHERE id=p_invitation FOR UPDATE;
 IF NOT FOUND OR v_inv.email IS DISTINCT FROM v_email THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 IF v_inv.state='accepted' AND v_inv.accepted_owner=v_owner THEN
  RETURN EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner AND status='active') AND EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=v_owner);
 END IF;
 IF v_inv.state<>'pending' OR v_inv.expires_at<=now() THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 IF cfg.max_users IS NULL OR (SELECT count(*) FROM mf_next.private_access)>=cfg.max_users THEN RAISE EXCEPTION 'Capacity reached'; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.private_access WHERE owner_id=v_owner) THEN RAISE EXCEPTION 'Identity already enrolled'; END IF;
 INSERT INTO mf_next.private_access(owner_id) VALUES(v_owner);
 INSERT INTO mf_next.app_owner(owner_id) VALUES(v_owner);
 UPDATE mf_next.access_invitation SET state='accepted',accepted_owner=v_owner,accepted_at=now() WHERE id=p_invitation;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.accept_private_invitation(uuid) FROM PUBLIC,anon,authenticated;
-- Keep RPC private until trusted invitation delivery and negative integration QA.



-- SOURCE 048_candidate_financial_session_gate.sql
-- Candidate: enforce session authorization on privileged financial persistence.

DO $gate$
DECLARE d text; anchor text := 'IF v_owner IS NULL THEN'; 
BEGIN
 SELECT pg_get_functiondef('mf_next.put_module_state(text,integer,jsonb)'::regprocedure) INTO STRICT d;
 IF position('IF NOT mf_next.current_access_active() THEN' IN d)=0 THEN
  IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected persistence definition'; END IF;
  EXECUTE replace(d,anchor,'IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION ''Access denied'' USING ERRCODE=''42501''; END IF; '||anchor);
 END IF;
END $gate$;
CREATE OR REPLACE FUNCTION mf_next.operations_contract() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('version',1,'authorized',mf_next.current_access_active() AND EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=auth.uid()),'loan_agreements',true)
$$;
REVOKE ALL ON FUNCTION mf_next.operations_contract() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.operations_contract() TO authenticated;
NOTIFY pgrst,'reload schema';



-- SOURCE 049_candidate_retire_ownerless_backup_notice.sql
-- Candidate: coordinate with technical backup workflow before deployment.
-- Preserve backup execution and existing notifications; retire only ownerless reporting.

CREATE OR REPLACE FUNCTION mf_next.report_backup_result(p_run bigint,p_attempt integer,p_result text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF session_user<>'mf_backup' THEN RAISE EXCEPTION 'Backup reporting not permitted' USING ERRCODE='42501'; END IF;
 -- No personal notification may be inferred from a central technical backup.
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION mf_next.report_backup_result(bigint,integer,text) FROM PUBLIC,anon,authenticated;



-- SOURCE 050_candidate_invitation_session_boundary.sql
-- Candidate: enrollment boundary precedes ordinary private-access gate.

DO $patch$
DECLARE d text; anchor text := 'IF v_owner IS NULL THEN';
BEGIN
 SELECT pg_get_functiondef('mf_next.accept_private_invitation(uuid)'::regprocedure) INTO STRICT d;
 IF position('FROM auth.sessions s' IN d)=0 THEN
  IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected enrollment definition'; END IF;
  EXECUTE replace(d,anchor,$gate$IF NOT EXISTS(
   SELECT 1 FROM auth.sessions s WHERE s.user_id=v_owner
   AND s.id::text=auth.jwt()->>'session_id'
   AND (s.not_after IS NULL OR s.not_after>now())
   AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id)
  ) THEN RAISE EXCEPTION 'Invalid enrollment session' USING ERRCODE='42501'; END IF;
 IF v_owner IS NULL THEN$gate$);
 END IF;
END $patch$;
-- Client execution remains disabled until delivery and isolated negative tests pass.
REVOKE ALL ON FUNCTION mf_next.accept_private_invitation(uuid) FROM PUBLIC,anon,authenticated;



-- SOURCE 051_candidate_private_invitation_api.sql
-- Candidate only. Install with the private invitation sender after isolated QA.

DO $gate$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('mf_next.reserve_invitation(text)'::regprocedure) INTO STRICT definition;
 IF position('IF NOT mf_next.is_platform_admin() THEN' IN definition)>0 THEN
  EXECUTE replace(definition,'IF NOT mf_next.is_platform_admin() THEN',
    'IF NOT mf_next.is_platform_admin() OR auth.jwt()->>''aal'' IS DISTINCT FROM ''aal2'' THEN');
 ELSIF position('aal2' IN definition)=0 THEN
  RAISE EXCEPTION 'Unexpected invitation reservation definition';
 END IF;
END $gate$;
GRANT EXECUTE ON FUNCTION mf_next.reserve_invitation(text) TO authenticated;

CREATE OR REPLACE FUNCTION mf_next.accept_my_private_invitation()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid:=auth.uid(); invitation uuid;
BEGIN
 SELECT i.id INTO invitation
 FROM mf_next.access_invitation i
 JOIN auth.users u ON lower(u.email)=i.email
 WHERE u.id=v_owner AND u.email_confirmed_at IS NOT NULL
   AND (i.state='pending' AND i.expires_at>now() OR i.state='accepted' AND i.accepted_owner=v_owner)
 ORDER BY (i.state='accepted') DESC,i.created_at DESC
 LIMIT 1;
 IF invitation IS NULL THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='42501'; END IF;
 RETURN mf_next.accept_private_invitation(invitation);
END $$;
REVOKE ALL ON FUNCTION mf_next.accept_my_private_invitation() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.accept_my_private_invitation() TO authenticated;
NOTIFY pgrst,'reload schema';



-- SOURCE 052_candidate_enrolled_mfa_session_gate.sql
-- Candidate only. Deploy together with the client password-plus-TOTP entry flow.

DO $gate$
DECLARE definition text; anchor text:='mf_next.private_access_active(auth.uid()) AND EXISTS(';
BEGIN
 SELECT pg_get_functiondef('mf_next.current_access_active()'::regprocedure) INTO STRICT definition;
 IF position('FROM auth.mfa_factors' IN definition)=0 THEN
  IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'Unexpected session gate'; END IF;
  EXECUTE replace(definition,anchor,$policy$mf_next.private_access_active(auth.uid())
   AND (auth.jwt()->>'aal'='aal2' OR NOT EXISTS(
     SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=auth.uid() AND f.status='verified'
   )) AND EXISTS($policy$);
 END IF;
END $gate$;



-- SOURCE 053_candidate_personal_drive_connection.sql
-- Candidate. Apply with the personal Drive Edge service and its secret configuration.

CREATE TABLE mf_next.personal_drive_oauth (
 state_digest text PRIMARY KEY CHECK (state_digest ~ '^[0-9a-f]{64}$'),
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 session_id uuid NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE TABLE mf_next.personal_drive_connection (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id),
 sealed_refresh text NOT NULL,
 connected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE mf_next.personal_drive_oauth ENABLE ROW LEVEL SECURITY;
ALTER TABLE mf_next.personal_drive_connection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_drive_oauth,mf_next.personal_drive_connection FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION mf_next.begin_personal_drive(p_state_digest text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501';
 END IF;
 INSERT INTO mf_next.personal_drive_oauth(state_digest,owner_id,session_id,expires_at)
 VALUES(p_state_digest,auth.uid(),(auth.jwt()->>'session_id')::uuid,now()+interval '10 minutes');
 RETURN true;
END $$;

CREATE FUNCTION mf_next.consume_personal_drive(p_state_digest text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pending mf_next.personal_drive_oauth%ROWTYPE;
BEGIN
 DELETE FROM mf_next.personal_drive_oauth WHERE state_digest=p_state_digest RETURNING * INTO pending;
 IF NOT FOUND OR pending.expires_at<=now() OR NOT mf_next.private_access_active(pending.owner_id)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=pending.session_id AND s.user_id=pending.owner_id
 AND (s.not_after IS NULL OR s.not_after>now())
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id)) THEN
  RETURN NULL;
 END IF;
 RETURN jsonb_build_object('owner',pending.owner_id,'session',pending.session_id);
END $$;

CREATE FUNCTION mf_next.save_personal_drive(p_owner uuid,p_session uuid,p_sealed_refresh text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.private_access_active(p_owner) OR NOT EXISTS(SELECT 1 FROM auth.sessions s
 WHERE s.user_id=p_owner AND s.id=p_session AND (s.not_after IS NULL OR s.not_after>now())
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id)) THEN
  RETURN false;
 END IF;
 INSERT INTO mf_next.personal_drive_connection(owner_id,sealed_refresh) VALUES(p_owner,p_sealed_refresh)
 ON CONFLICT(owner_id) DO UPDATE SET sealed_refresh=excluded.sealed_refresh,connected_at=clock_timestamp();
 RETURN true;
END $$;

CREATE FUNCTION mf_next.personal_drive_credentials(p_owner uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT sealed_refresh FROM mf_next.personal_drive_connection
 WHERE owner_id=p_owner AND mf_next.private_access_active(p_owner)
$$;

CREATE FUNCTION mf_next.latest_personal_drive_receipt()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501';
 END IF;
 RETURN (SELECT jsonb_build_object('owner',owner_id,'revision',revision,'objectId',object_id,'sha256',sha256)
 FROM mf_next.personal_backup_receipt WHERE owner_id=auth.uid() ORDER BY revision DESC LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION mf_next.latest_personal_drive_receipt() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.latest_personal_drive_receipt() TO authenticated;

REVOKE ALL ON FUNCTION mf_next.begin_personal_drive(text),mf_next.consume_personal_drive(text),
 mf_next.save_personal_drive(uuid,uuid,text),mf_next.personal_drive_credentials(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA mf_next TO service_role;
GRANT EXECUTE ON FUNCTION mf_next.begin_personal_drive(text) TO authenticated;
GRANT EXECUTE ON FUNCTION mf_next.consume_personal_drive(text),mf_next.save_personal_drive(uuid,uuid,text),
 mf_next.personal_drive_credentials(uuid),mf_next.personal_backup_snapshot(uuid),
 mf_next.ack_personal_backup_revision(uuid,bigint,text,text) TO service_role;
CREATE FUNCTION mf_next.personal_drive_due_owners()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH candidates AS (
  SELECT d.owner_id, m.payload->'backupSettings' AS settings,
   now() AT TIME ZONE 'America/Bogota' AS local_now
  FROM mf_next.personal_drive_connection d
  JOIN mf_next.personal_backup_revision r USING(owner_id)
  LEFT JOIN mf_next.module_state m ON m.owner_id=d.owner_id AND m.module='preferences'
  WHERE r.data_revision>r.backed_revision AND mf_next.private_access_active(d.owner_id)
 )
 SELECT owner_id FROM candidates
 WHERE extract(hour FROM local_now)::text=coalesce(settings->>'hour','2')
 AND CASE coalesce(settings->>'frequency','daily')
  WHEN 'daily' THEN true
  WHEN 'weekly' THEN (extract(isodow FROM local_now)-1)::text=coalesce(settings->>'weekday','0')
  WHEN 'monthly' THEN extract(day FROM local_now)=least(
   CASE WHEN settings->>'monthday' ~ '^([1-9]|[12][0-9]|3[01])$' THEN (settings->>'monthday')::integer ELSE 1 END,
   extract(day FROM date_trunc('month',local_now)+interval '1 month - 1 day'))
  ELSE false END
$$;
REVOKE ALL ON FUNCTION mf_next.personal_drive_due_owners() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mf_next.personal_drive_due_owners() TO service_role;
NOTIFY pgrst,'reload schema';



-- SOURCE 054_candidate_personal_devices.sql
-- Candidate: long-lived installation credential, linked only from an MFA session.

CREATE TABLE mf_next.personal_device (
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 credential_digest bytea NOT NULL CHECK(octet_length(credential_digest)=32),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 platform text NOT NULL CHECK(platform IN ('web','android')),
 last_seen timestamptz NOT NULL DEFAULT clock_timestamp(),
 revoked_at timestamptz,
 PRIMARY KEY(owner_id,id),
 UNIQUE(owner_id,credential_digest)
);
CREATE TABLE mf_next.personal_device_session (
 owner_id uuid NOT NULL,
 device_id uuid NOT NULL,
 session_id uuid NOT NULL,
 PRIMARY KEY(owner_id,session_id),
 FOREIGN KEY(owner_id,device_id) REFERENCES mf_next.personal_device(owner_id,id)
);
ALTER TABLE mf_next.personal_device ENABLE ROW LEVEL SECURITY;
ALTER TABLE mf_next.personal_device_session ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_device,mf_next.personal_device_session FROM PUBLIC,anon,authenticated;

CREATE FUNCTION mf_next.bind_personal_device(p_credential text,p_label text,p_platform text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid:=auth.uid(); v_session uuid:=(auth.jwt()->>'session_id')::uuid;
 v_digest bytea; v_device uuid; v_revoked timestamptz;
 v_new boolean:=false; v_payload jsonb; v_revision integer;
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501';
 END IF;
 IF p_credential IS NULL OR p_credential !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid installation credential';
 END IF;
 v_digest:=sha256(convert_to(p_credential,'UTF8'));
 SELECT id,revoked_at INTO v_device,v_revoked FROM mf_next.personal_device
 WHERE owner_id=v_owner AND credential_digest=v_digest FOR UPDATE;
 IF v_revoked IS NOT NULL THEN RAISE EXCEPTION 'Device revoked' USING ERRCODE='42501'; END IF;
 IF v_device IS NULL THEN
  IF p_label IS NULL OR p_platform IS NULL THEN RETURN NULL; END IF;
  INSERT INTO mf_next.personal_device(owner_id,credential_digest,label,platform)
   VALUES(v_owner,v_digest,btrim(p_label),p_platform)
   ON CONFLICT(owner_id,credential_digest) DO NOTHING;
  v_new:=FOUND;
  SELECT id,revoked_at INTO STRICT v_device,v_revoked FROM mf_next.personal_device
   WHERE owner_id=v_owner AND credential_digest=v_digest FOR UPDATE;
  IF v_revoked IS NOT NULL THEN RAISE EXCEPTION 'Device revoked' USING ERRCODE='42501'; END IF;
 END IF;
 INSERT INTO mf_next.personal_device_session(owner_id,device_id,session_id) VALUES(v_owner,v_device,v_session)
 ON CONFLICT(owner_id,session_id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM mf_next.personal_device_session WHERE owner_id=v_owner AND session_id=v_session AND device_id=v_device) THEN
  RAISE EXCEPTION 'Session already assigned to another device' USING ERRCODE='42501';
 END IF;
 UPDATE mf_next.personal_device SET last_seen=clock_timestamp() WHERE owner_id=v_owner AND id=v_device;
 IF v_new THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(v_owner::text||':notifications',0));
  SELECT payload,revision INTO v_payload,v_revision FROM mf_next.module_state
   WHERE owner_id=v_owner AND module='notifications' FOR UPDATE;
  v_payload:=coalesce(v_payload,'[]'::jsonb)||jsonb_build_array(jsonb_build_object(
   'id','security:device:'||v_device,'title','Se autorizó un dispositivo nuevo',
   'createdAt',clock_timestamp(),'read',false,'readAt',NULL,'module','security','kind','critical',
   'active',true,'attentionPending',true));
  IF jsonb_array_length(v_payload)>5000 OR octet_length(v_payload::text)>1048576 THEN
   RAISE EXCEPTION 'Notification state capacity reached';
  END IF;
  INSERT INTO mf_next.module_state(owner_id,module,revision,payload)
   VALUES(v_owner,'notifications',coalesce(v_revision,0)+1,v_payload)
   ON CONFLICT(owner_id,module) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=now();
 END IF;
 RETURN v_device;
END $$;

CREATE FUNCTION mf_next.list_personal_devices()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'label',d.label,'platform',d.platform,
 'lastSeen',d.last_seen,'revoked',d.revoked_at IS NOT NULL,'current',EXISTS(
 SELECT 1 FROM mf_next.personal_device_session s WHERE s.owner_id=d.owner_id AND s.device_id=d.id
 AND s.session_id::text=auth.jwt()->>'session_id')) ORDER BY d.last_seen DESC)
 FROM mf_next.personal_device d WHERE d.owner_id=auth.uid()),'[]'::jsonb);
END $$;

CREATE FUNCTION mf_next.revoke_personal_device(p_device uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid:=auth.uid();
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM mf_next.personal_device_session WHERE owner_id=v_owner AND device_id=p_device
 AND session_id::text=auth.jwt()->>'session_id') THEN RETURN false; END IF;
 UPDATE mf_next.personal_device SET revoked_at=coalesce(revoked_at,clock_timestamp())
 WHERE owner_id=v_owner AND id=p_device;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT owner_id,session_id FROM mf_next.personal_device_session WHERE owner_id=v_owner AND device_id=p_device
 ON CONFLICT DO NOTHING;
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION mf_next.bind_personal_device(text,text,text),mf_next.list_personal_devices(),
 mf_next.revoke_personal_device(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mf_next.bind_personal_device(text,text,text),mf_next.list_personal_devices(),
 mf_next.revoke_personal_device(uuid),mf_next.personal_session_inventory(),
 mf_next.label_current_session(text,text),mf_next.revoke_personal_session(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';



-- SOURCE 055_candidate_emergency_recovery.sql

CREATE TABLE mf_next.emergency_recovery (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id),
 code_digest bytea NOT NULL CHECK(octet_length(code_digest)=32),
 session_id uuid,
 old_factors uuid[]
);
ALTER TABLE mf_next.emergency_recovery ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.emergency_recovery FROM PUBLIC,anon,authenticated;

CREATE FUNCTION mf_next.issue_emergency_recovery(p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified second factor required' USING ERRCODE='42501';
 END IF;
 IF p_code IS NULL OR p_code !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid recovery code'; END IF;
 INSERT INTO mf_next.emergency_recovery(owner_id,code_digest)
 VALUES(auth.uid(),sha256(convert_to(p_code,'UTF8')))
 ON CONFLICT(owner_id) DO UPDATE SET code_digest=excluded.code_digest
 WHERE mf_next.emergency_recovery.session_id IS NULL;
 RETURN FOUND;
END $$;

CREATE FUNCTION mf_next.emergency_recovery_pending()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM mf_next.emergency_recovery r WHERE owner_id=auth.uid() AND r.session_id IS NOT NULL)
$$;

CREATE FUNCTION mf_next.begin_emergency_recovery(p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); sid uuid; existing mf_next.emergency_recovery%ROWTYPE;
BEGIN
 SELECT s.id INTO sid FROM auth.sessions s WHERE s.user_id=uid AND s.id::text=auth.jwt()->>'session_id'
 AND (s.not_after IS NULL OR s.not_after>now())
 AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=uid AND r.session_id=s.id);
 IF sid IS NULL OR NOT mf_next.private_access_active(uid) OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal1'
 OR p_code IS NULL OR p_code !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Invalid recovery proof' USING ERRCODE='42501';
 END IF;
 SELECT * INTO existing FROM mf_next.emergency_recovery WHERE owner_id=uid FOR UPDATE;
 IF NOT FOUND OR existing.code_digest<>sha256(convert_to(p_code,'UTF8')) THEN
  RAISE EXCEPTION 'Invalid recovery proof' USING ERRCODE='42501';
 END IF;
 IF existing.session_id IS NULL THEN
  SELECT coalesce(array_agg(id),'{}'::uuid[]) INTO existing.old_factors FROM auth.mfa_factors WHERE user_id=uid;
 END IF;
 UPDATE mf_next.emergency_recovery SET session_id=sid,old_factors=existing.old_factors WHERE owner_id=uid;
 INSERT INTO mf_next.revoked_session(owner_id,session_id)
 SELECT user_id,id FROM auth.sessions WHERE user_id=uid AND id<>sid ON CONFLICT DO NOTHING;
 RETURN jsonb_build_object('owner',uid,'factors',existing.old_factors);
END $$;

CREATE FUNCTION mf_next.emergency_recovery_access()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT EXISTS(SELECT 1 FROM mf_next.emergency_recovery r WHERE owner_id=auth.uid() AND session_id IS NOT NULL)
 OR EXISTS(SELECT 1 FROM mf_next.emergency_recovery r WHERE r.owner_id=auth.uid()
  AND r.session_id::text=auth.jwt()->>'session_id' AND auth.jwt()->>'aal'='aal2'
  AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=r.owner_id AND f.id=ANY(r.old_factors)))
$$;
REVOKE ALL ON FUNCTION mf_next.emergency_recovery_access() FROM PUBLIC,anon,authenticated;

DO $gate$
DECLARE definition text; anchor text; 
BEGIN
 SELECT pg_get_functiondef('mf_next.current_access_active()'::regprocedure) INTO STRICT definition;
 anchor:='mf_next.private_access_active(auth.uid())';
 IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'Unexpected session gate'; END IF;
 EXECUTE replace(definition,anchor,anchor||
 ' AND mf_next.emergency_recovery_access()');
END $gate$;

CREATE FUNCTION mf_next.finish_emergency_recovery()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN
  RAISE EXCEPTION 'Verified replacement factor required' USING ERRCODE='42501';
 END IF;
 DELETE FROM mf_next.emergency_recovery r WHERE r.owner_id=auth.uid()
 AND r.session_id::text=auth.jwt()->>'session_id'
 AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=r.owner_id AND f.status='verified' AND NOT f.id=ANY(r.old_factors))
 AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=r.owner_id AND f.id=ANY(r.old_factors));
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION mf_next.issue_emergency_recovery(text),mf_next.emergency_recovery_pending(),
 mf_next.begin_emergency_recovery(text),mf_next.finish_emergency_recovery() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION mf_next.issue_emergency_recovery(text),mf_next.emergency_recovery_pending(),
 mf_next.begin_emergency_recovery(text),mf_next.finish_emergency_recovery() TO authenticated;
NOTIFY pgrst,'reload schema';


DO $mf_rehearsal$
BEGIN
 IF EXISTS (SELECT id FROM mf_rehearsal_identity EXCEPT SELECT id FROM auth.users)
 OR EXISTS (SELECT id FROM auth.users EXCEPT SELECT id FROM mf_rehearsal_identity)
 OR EXISTS (SELECT id,user_id FROM mf_rehearsal_identity_links EXCEPT SELECT id,user_id FROM auth.identities)
 OR EXISTS (SELECT id,user_id FROM auth.identities EXCEPT SELECT id,user_id FROM mf_rehearsal_identity_links)
 OR EXISTS (SELECT owner_id FROM mf_rehearsal_owners EXCEPT SELECT owner_id FROM mf_next.app_owner)
 THEN RAISE EXCEPTION 'Existing identity or owner changed'; END IF;
END
$mf_rehearsal$;
SELECT 'candidate_023_055_installation_reached_end' AS control;

-- Append within the consolidated 023–055 transaction, replacing its original-owner
-- administrator bootstrap. Set both UUIDs from verified Auth rows before execution.
-- Leave technical_backup_owner untouched to preserve the established backup schedule.
SET LOCAL lock_timeout='5s';
LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE mf_next.app_owner, mf_next.private_access, mf_next.platform_admin,
 mf_next.test_identity, mf_next.technical_backup_owner IN SHARE ROW EXCLUSIVE MODE;
DO $bootstrap$
DECLARE
 official uuid := 'e20cfdb7-f784-47ac-89b0-9fac5ed94ae3';
 lab uuid := '3587564c-c21f-449c-8030-b7276c23d100';
BEGIN
 IF official IS NULL OR lab IS NULL OR official=lab THEN
  RAISE EXCEPTION 'Two distinct verified Auth identities are required';
 END IF;
 IF (SELECT count(*) FROM auth.users WHERE id IN (official,lab) AND email_confirmed_at IS NOT NULL)<>2
 OR (SELECT count(*) FROM mf_next.app_owner)<>1
 OR NOT EXISTS (SELECT 1 FROM mf_next.app_owner WHERE owner_id=lab)
 OR NOT EXISTS (SELECT 1 FROM mf_next.private_access WHERE owner_id=lab AND status='active')
 OR NOT EXISTS (SELECT 1 FROM mf_next.technical_backup_owner WHERE singleton AND owner_id=lab)
 OR EXISTS (SELECT 1 FROM mf_next.private_access WHERE owner_id=official)
 OR EXISTS (SELECT 1 FROM mf_next.platform_admin)
 OR EXISTS (SELECT 1 FROM mf_next.test_identity)
 THEN RAISE EXCEPTION 'Existing identities or roles do not match the approved cutover'; END IF;

 INSERT INTO mf_next.private_access(owner_id) VALUES(official);
 INSERT INTO mf_next.app_owner(owner_id) VALUES(official);
 INSERT INTO mf_next.platform_admin(owner_id) VALUES(official);
 INSERT INTO mf_next.test_identity(owner_id) VALUES(lab);
END
$bootstrap$;
SELECT 'separate_official_admin_and_existing_lab_registered' AS control;

COMMIT;
