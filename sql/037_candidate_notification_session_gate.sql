-- Candidate: reject revoked sessions in native notification capability paths.
-- Requires 023, 026 and 036. Fail closed if expected definitions differ.
BEGIN;
DO $patch$
DECLARE d text; anchor text;
BEGIN
 SELECT pg_get_functiondef('mf_next.native_notification_register(uuid,text,boolean)'::regprocedure) INTO d;
 anchor:='IF owner IS NULL OR NOT mf_next.private_access_active(owner) OR NOT EXISTS';
 IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected registration definition'; END IF;
 EXECUTE replace(d,anchor,'IF owner IS NULL OR NOT mf_next.current_access_active() OR NOT EXISTS');
 SELECT pg_get_functiondef('mf_next.native_notification_poll(uuid,text,integer,jsonb)'::regprocedure) INTO d;
 anchor:='IF NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id WHERE s.id=(device->>''session'')::uuid AND s.user_id=owner';
 IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected poll definition'; END IF;
 EXECUTE replace(d,anchor,anchor||' AND NOT EXISTS(SELECT 1 FROM mf_next.revoked_session r WHERE r.owner_id=s.user_id AND r.session_id=s.id)');
END $patch$;
COMMIT;
