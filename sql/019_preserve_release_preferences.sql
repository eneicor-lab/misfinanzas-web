-- Preserve only nonfinancial settings during the already-installed private transition.
-- Does not execute the transition, delete data, change ownership, or grant privileges.
BEGIN;
DO $settings_patch$
DECLARE definition text;old_fragment text := $old$prefs:=jsonb_build_object('version',1,'notificationDays',coalesce(prefs->'notificationDays','3'::jsonb),'periods','[]'::jsonb);$old$;
 new_fragment text := $new$prefs:=jsonb_build_object('version',1,'notificationDays',coalesce(prefs->'notificationDays','3'::jsonb),'idleMinutes',coalesce(prefs->'idleMinutes','15'::jsonb),'backupSettings',coalesce(prefs->'backupSettings','{}'::jsonb),'backupReminderDays',coalesce(prefs->'backupReminderDays','7'::jsonb),'coverageLeadDays',coalesce(prefs->'coverageLeadDays','3'::jsonb),'periods','[]'::jsonb);$new$;
BEGIN
 SELECT pg_get_functiondef('mf_next.release_admin(uuid,text,jsonb)'::regprocedure) INTO definition;
 IF position(new_fragment IN definition)>0 THEN RAISE NOTICE 'Preferencias de transición ya actualizadas';RETURN;END IF;
 IF position(old_fragment IN definition)=0 THEN RAISE EXCEPTION 'La versión instalada no coincide; no se modificó la función';END IF;
 EXECUTE replace(definition,old_fragment,new_fragment);
 RAISE NOTICE 'Se conserva configuración no financiera al pasar a definitiva. No se ejecutó la transición.';
END $settings_patch$;
COMMIT;
