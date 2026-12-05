-- Candidate: extend session gate to personal status, activity and administration.
BEGIN;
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
COMMIT;
