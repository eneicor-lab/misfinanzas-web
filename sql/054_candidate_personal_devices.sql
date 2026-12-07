-- Candidate: long-lived installation credential, linked only from an MFA session.
BEGIN;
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
COMMIT;
