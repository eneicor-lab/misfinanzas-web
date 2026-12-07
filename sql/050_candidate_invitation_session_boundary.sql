-- Candidate: enrollment boundary precedes ordinary private-access gate.
BEGIN;
DO $patch$
DECLARE d text; anchor text := 'IF v_owner IS NULL THEN';
BEGIN
 SELECT pg_get_functiondef('mf_next.accept_private_invitation(uuid)'::regprocedure) INTO STRICT d;
 IF position('FROM auth.sessions s' IN d)=0 THEN
  IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected enrollment definition'; END IF;
  EXECUTE replace(d,anchor,$gate$IF NOT EXISTS(
   SELECT 1 FROM auth.sessions s WHERE s.user_id=v_owner
   AND s.id::text=auth.jwt()->>'session_id'
   AND (s.not_after IS NULL OR s.not_after>now())
   AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id)
  ) THEN RAISE EXCEPTION 'Invalid enrollment session' USING ERRCODE='42501'; END IF;
 IF v_owner IS NULL THEN$gate$);
 END IF;
END $patch$;
-- Client execution remains disabled until delivery and isolated negative tests pass.
REVOKE ALL ON FUNCTION mf_next.accept_private_invitation(uuid) FROM PUBLIC,anon,authenticated;
COMMIT;
