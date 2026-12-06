-- Candidate: enforce session authorization on privileged financial persistence.
BEGIN;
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
COMMIT;
