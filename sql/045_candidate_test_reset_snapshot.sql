-- Internal snapshot for the permanent test-account reset workflow.
-- Off-device encryption, storage and a restore rehearsal remain separate controls.
BEGIN;
CREATE OR REPLACE FUNCTION mf_next.test_reset_snapshot()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT pg_catalog.jsonb_build_object(
   'format','mf-test-module-snapshot-v1',
   'owner',t.owner_id,
   'dataRevision',r.data_revision,
   'modules',coalesce((
     SELECT pg_catalog.jsonb_agg(
       pg_catalog.jsonb_build_object(
         'module',m.module,'revision',m.revision,'payload',m.payload,'updatedAt',m.updated_at
       ) ORDER BY m.module
     )
     FROM mf_next.module_state m WHERE m.owner_id=t.owner_id
   ),'[]'::jsonb)
 )
 FROM mf_next.test_identity t
 JOIN mf_next.private_access a ON a.owner_id=t.owner_id
 JOIN mf_next.personal_backup_revision r ON r.owner_id=t.owner_id
 WHERE t.singleton AND a.status='suspended'
 AND NOT EXISTS(SELECT 1 FROM mf_next.platform_admin p WHERE p.owner_id=t.owner_id)
$$;
REVOKE ALL ON FUNCTION mf_next.test_reset_snapshot() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
