-- Expose only the scoped, MFA-gated test identity operations.
BEGIN;
GRANT EXECUTE ON FUNCTION mf_next.admin_test_status(),
  mf_next.admin_set_test_active(boolean) TO authenticated;
COMMIT;
