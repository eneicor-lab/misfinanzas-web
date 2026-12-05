-- Candidate internal snapshot contract. Requires 032.
-- No client or worker grants until scoped worker authentication and Drive verification exist.
BEGIN;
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
COMMIT;
