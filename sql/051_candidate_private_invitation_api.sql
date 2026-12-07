-- Candidate only. Install with the private invitation sender after isolated QA.
BEGIN;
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
COMMIT;
