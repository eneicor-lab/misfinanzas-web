-- Candidate. Apply with the personal Drive Edge service and its secret configuration.
BEGIN;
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
COMMIT;
