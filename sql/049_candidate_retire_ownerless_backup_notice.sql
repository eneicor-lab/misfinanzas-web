-- Candidate: coordinate with technical backup workflow before deployment.
-- Preserve backup execution and existing notifications; retire only ownerless reporting.
BEGIN;
CREATE OR REPLACE FUNCTION mf_next.report_backup_result(p_run bigint,p_attempt integer,p_result text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF session_user<>'mf_backup' THEN RAISE EXCEPTION 'Backup reporting not permitted' USING ERRCODE='42501'; END IF;
 -- No personal notification may be inferred from a central technical backup.
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION mf_next.report_backup_result(bigint,integer,text) FROM PUBLIC,anon,authenticated;
COMMIT;
