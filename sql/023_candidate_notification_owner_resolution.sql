-- Candidate migration: device capability owner resolution; isolated QA required.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $migration$
DECLARE d text;
BEGIN
 SELECT pg_get_functiondef('mf_next.native_notification_poll(uuid,text,integer,jsonb)'::regprocedure) INTO d;
 IF position($old$SELECT owner_id INTO owner FROM mf_next.app_owner LIMIT 1;IF owner IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;$old$ IN d)>0 THEN
 EXECUTE replace(d,$old$SELECT owner_id INTO owner FROM mf_next.app_owner LIMIT 1;IF owner IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;$old$,$new$-- Resolve only a unique owner with the matching device capability.
 SELECT CASE WHEN count(*)=1 THEN min(m.owner_id::text)::uuid ELSE NULL END INTO owner
 FROM mf_next.module_state m JOIN mf_next.app_owner a ON a.owner_id=m.owner_id
 WHERE m.module='notifications' AND EXISTS (
 SELECT 1 FROM jsonb_array_elements(m.payload) r
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN r->>'id'='__mf_notification_devices__' THEN coalesce(r->'devices','[]'::jsonb) ELSE '[]'::jsonb END) d
 WHERE d->>'id'=p_device::text AND d->>'tokenHash'=encode(sha256(convert_to(p_token,'UTF8')),'hex')
 AND d->'revoked' IS DISTINCT FROM 'true'::jsonb);
 IF owner IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;$new$);
 ELSIF position('Resolve only a unique owner' IN d)=0 THEN
 RAISE EXCEPTION 'Unexpected notification contract; no changes applied';
 END IF;
END $migration$;
NOTIFY pgrst,'reload schema';
COMMIT;
