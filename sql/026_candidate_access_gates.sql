-- Candidate: restrictive owner policies and explicit RPC gates.
-- Requires 023 and 025. Review all SECURITY DEFINER functions before deployment.
BEGIN;
CREATE OR REPLACE FUNCTION mf_next.current_access_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT mf_next.private_access_active(auth.uid())
$$;
REVOKE ALL ON FUNCTION mf_next.current_access_active() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.current_access_active() TO authenticated;
DO $policies$
DECLARE t record;
BEGIN
 FOR t IN SELECT c.relname FROM pg_catalog.pg_class c
 JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
 WHERE n.nspname='mf_next' AND c.relkind IN ('r','p') AND c.relrowsecurity
 AND a.attname='owner_id' AND NOT a.attisdropped AND c.relname<>'private_access'
 LOOP
 EXECUTE format('DROP POLICY IF EXISTS private_access_gate ON mf_next.%I',t.relname);
 EXECUTE format('CREATE POLICY private_access_gate ON mf_next.%I AS RESTRICTIVE FOR ALL TO authenticated USING (owner_id=auth.uid() AND mf_next.current_access_active()) WITH CHECK (owner_id=auth.uid() AND mf_next.current_access_active())',t.relname);
 END LOOP;
END $policies$;
DO $rpc$
DECLARE d text; signature text; anchor text;
BEGIN
 FOREACH signature IN ARRAY ARRAY['mf_next.native_notification_register(uuid,text,boolean)','mf_next.native_notification_poll(uuid,text,integer,jsonb)'] LOOP
 SELECT pg_get_functiondef(signature::regprocedure) INTO d;
 anchor:=CASE WHEN signature LIKE '%register%' THEN 'IF owner IS NULL OR NOT EXISTS' ELSE 'IF owner IS NULL THEN RETURN jsonb_build_object(''authorized'',false);END IF;' END;
 IF position(anchor IN d)=0 THEN RAISE EXCEPTION 'Unexpected RPC definition: %',signature; END IF;
 IF signature LIKE '%register%' THEN
 d:=replace(d,anchor,'IF owner IS NULL OR NOT mf_next.private_access_active(owner) OR NOT EXISTS');
 ELSE
 d:=replace(d,anchor,'IF owner IS NULL OR NOT mf_next.private_access_active(owner) THEN RETURN jsonb_build_object(''authorized'',false);END IF;');
 END IF;
 EXECUTE d;
 END LOOP;
END $rpc$;
NOTIFY pgrst,'reload schema';
COMMIT;
