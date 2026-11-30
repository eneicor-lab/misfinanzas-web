-- Preserve only nonfinancial settings during the already-installed private transition.
-- Does not execute the transition, delete data, change ownership, or grant privileges.
BEGIN;
DO $settings_patch$
DECLARE definition text;old_fragment text := $old$prefs:=jsonb_build_object('version',1,'notificationDays',coalesce(prefs->'notificationDays','3'::jsonb),'periods','[]'::jsonb);$old$;
 new_fragment text := $new$prefs:=jsonb_build_object('version',1,'notificationDays',coalesce(prefs->'notificationDays','3'::jsonb),'idleMinutes',coalesce(prefs->'idleMinutes','15'::jsonb),'backupSettings',coalesce(prefs->'backupSettings','{}'::jsonb),'backupReminderDays',coalesce(prefs->'backupReminderDays','7'::jsonb),'coverageLeadDays',coalesce(prefs->'coverageLeadDays','3'::jsonb),'periods','[]'::jsonb);$new$;
BEGIN
 SELECT pg_get_functiondef('mf_next.release_admin(uuid,text,jsonb)'::regprocedure) INTO definition;
 IF position(new_fragment IN definition)=0 THEN
  IF position(old_fragment IN definition)=0 THEN RAISE EXCEPTION 'La versión instalada no coincide; no se modificó la función';END IF;
  definition:=replace(definition,old_fragment,new_fragment);
 END IF;
 -- Carry only reusable catalogs; dated bill templates and recovery snapshots are financial test data.
 old_fragment:=$catalog_old$IF catalogs IS NULL THEN RAISE EXCEPTION 'Sincroniza los catalogos antes de iniciar';END IF;$catalog_old$;
 new_fragment:=old_fragment||$catalog_new$
  catalogs:=jsonb_build_object('version',coalesce(catalogs->'version','1'::jsonb),'categories',coalesce(catalogs->'categories','[]'::jsonb),'people',coalesce(catalogs->'people','[]'::jsonb),'bills',coalesce((SELECT jsonb_agg(c) FROM jsonb_array_elements(coalesce(catalogs->'bills','[]'::jsonb)) c WHERE NOT c ? 'versions'),'[]'::jsonb));$catalog_new$;
 IF position(new_fragment IN definition)=0 THEN
  IF position(old_fragment IN definition)=0 THEN RAISE EXCEPTION 'El contrato de catálogos no coincide; no se modificó la función';END IF;
  definition:=replace(definition,old_fragment,new_fragment);
 END IF;
 EXECUTE definition;
 RAISE NOTICE 'Se conserva configuración no financiera al pasar a definitiva. No se ejecutó la transición.';
END $settings_patch$;
COMMIT;
