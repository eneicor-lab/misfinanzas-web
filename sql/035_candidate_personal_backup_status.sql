-- Candidate owner-only status; no Drive identifiers or credentials exposed.
BEGIN;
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
COMMIT;
