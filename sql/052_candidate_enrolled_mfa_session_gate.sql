-- Candidate only. Deploy together with the client password-plus-TOTP entry flow.
BEGIN;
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
COMMIT;
