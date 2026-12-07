-- Candidate receipt ledger. Requires 033; trusted worker integration still required.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.personal_backup_receipt (
 owner_id uuid NOT NULL REFERENCES mf_next.personal_backup_revision(owner_id),
 revision bigint NOT NULL CHECK(revision>0),
 object_id text NOT NULL CHECK(length(object_id) BETWEEN 1 AND 512),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,revision),
 UNIQUE(owner_id,object_id)
);
ALTER TABLE mf_next.personal_backup_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_backup_receipt FROM PUBLIC,anon,authenticated;
DROP FUNCTION mf_next.ack_personal_backup_revision(uuid,bigint);
CREATE OR REPLACE FUNCTION mf_next.ack_personal_backup_revision(p_owner uuid,p_revision bigint,p_object_id text,p_sha256 text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r mf_next.personal_backup_revision%ROWTYPE;
BEGIN
 SELECT * INTO r FROM mf_next.personal_backup_revision WHERE owner_id=p_owner FOR UPDATE;
 IF NOT FOUND OR p_revision IS NULL OR p_revision<1 OR p_revision>r.data_revision THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM mf_next.personal_backup_receipt WHERE owner_id=p_owner AND revision=p_revision) THEN
  RETURN EXISTS(SELECT 1 FROM mf_next.personal_backup_receipt WHERE owner_id=p_owner AND revision=p_revision AND object_id=p_object_id AND sha256=p_sha256);
 END IF;
 IF p_revision<=r.backed_revision THEN RETURN false; END IF;
 INSERT INTO mf_next.personal_backup_receipt(owner_id,revision,object_id,sha256) VALUES(p_owner,p_revision,p_object_id,p_sha256);
 UPDATE mf_next.personal_backup_revision SET backed_revision=p_revision,last_verified_backup_at=clock_timestamp() WHERE owner_id=p_owner;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.ack_personal_backup_revision(uuid,bigint,text,text) FROM PUBLIC,anon,authenticated;
COMMIT;
