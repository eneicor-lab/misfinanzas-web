-- REVIEW ONLY. Source 57c4603e7c4807f5dafa05351a53d9fae0834232
-- Incomplete until all 33 sources included. Do not execute in production.
BEGIN;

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


ROLLBACK;
