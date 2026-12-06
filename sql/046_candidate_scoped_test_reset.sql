-- Internal use only. The worker must verify an isolated restore before recording a receipt.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.test_reset_receipt (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[0-9a-f]{64}$'),
 cipher_sha256 text NOT NULL CHECK(cipher_sha256 ~ '^[0-9a-f]{64}$'),
 object_id text NOT NULL UNIQUE CHECK(length(object_id) BETWEEN 1 AND 512),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 consumed_at timestamptz
);
ALTER TABLE mf_next.test_reset_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.test_reset_receipt FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION mf_next.reset_test_modules(p_receipt bigint,p_confirmation text)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 v_owner uuid;
 v_receipt mf_next.test_reset_receipt%ROWTYPE;
 v_snapshot jsonb;
 v_rows integer;
BEGIN
 IF p_confirmation IS DISTINCT FROM 'REINICIAR DATOS DE PRUEBAS' THEN
  RAISE EXCEPTION 'Confirmation required' USING ERRCODE='42501';
 END IF;
 SELECT owner_id INTO v_owner FROM mf_next.test_identity WHERE singleton FOR UPDATE;
 SELECT * INTO v_receipt FROM mf_next.test_reset_receipt WHERE id=p_receipt FOR UPDATE;
 IF v_owner IS NULL OR v_receipt.owner_id IS DISTINCT FROM v_owner
    OR v_receipt.consumed_at IS NOT NULL THEN
  RAISE EXCEPTION 'Current verified test receipt required' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM mf_next.private_access WHERE owner_id=v_owner AND status='suspended' FOR UPDATE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'Test identity must remain suspended' USING ERRCODE='42501';
 END IF;
 -- Serialize the repair with any pending module write before comparing the snapshot.
 LOCK TABLE mf_next.module_state IN SHARE ROW EXCLUSIVE MODE;
 v_snapshot:=mf_next.test_reset_snapshot();
 IF v_snapshot IS NULL OR jsonb_array_length(v_snapshot->'modules')=0
    OR encode(sha256(convert_to(v_snapshot::text,'UTF8')),'hex') IS DISTINCT FROM v_receipt.snapshot_sha256 THEN
  RAISE EXCEPTION 'Test snapshot changed or is no longer eligible' USING ERRCODE='PT409';
 END IF;
 DELETE FROM mf_next.module_state WHERE owner_id=v_owner;
 GET DIAGNOSTICS v_rows=ROW_COUNT;
 UPDATE mf_next.test_reset_receipt SET consumed_at=clock_timestamp() WHERE id=p_receipt;
 RETURN v_rows;
END $$;
REVOKE ALL ON FUNCTION mf_next.reset_test_modules(bigint,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
