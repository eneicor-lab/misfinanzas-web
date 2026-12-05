-- Retire the legacy privileged entry point without touching data or receipts.
BEGIN;
DO $disable$
DECLARE
  target regprocedure := to_regprocedure('mf_next.release_admin(uuid,text,jsonb)');
BEGIN
  IF target IS NULL THEN
    RAISE EXCEPTION 'Legacy release contract missing; verify the environment before applying';
  END IF;

  EXECUTE format(
    'CREATE OR REPLACE FUNCTION mf_next.release_admin(%s) RETURNS %s
     LANGUAGE plpgsql SECURITY INVOKER SET search_path = %L AS %L',
    pg_get_function_arguments(target),
    pg_get_function_result(target),
    '',
    'BEGIN RAISE EXCEPTION USING ERRCODE = ''42501'', MESSAGE = ''Legacy release is disabled''; END'
  );

  REVOKE ALL ON FUNCTION mf_next.release_admin(uuid,text,jsonb)
    FROM PUBLIC, anon, authenticated, service_role;
END $disable$;
COMMIT;
