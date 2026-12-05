-- Candidate DEC-MF-007: transactional tracking of recoverable module changes.
-- Requires 025. Worker snapshot/verification and other recoverable stores require separate QA.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.personal_backup_revision (
 owner_id uuid PRIMARY KEY REFERENCES auth.users(id),
 data_revision bigint NOT NULL DEFAULT 1 CHECK(data_revision>0),
 backed_revision bigint NOT NULL DEFAULT 0 CHECK(backed_revision>=0 AND backed_revision<=data_revision),
 last_change_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_verified_backup_at timestamptz
);
ALTER TABLE mf_next.personal_backup_revision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_backup_revision FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.track_recoverable_module_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid; v_module text;
BEGIN
 IF TG_OP='DELETE' THEN v_owner:=OLD.owner_id; v_module:=OLD.module;
 ELSE v_owner:=NEW.owner_id; v_module:=NEW.module; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.module IS DISTINCT FROM OLD.module THEN
   RAISE EXCEPTION 'Module identity is immutable';
  END IF;
  IF NEW.payload IS NOT DISTINCT FROM OLD.payload THEN RETURN NEW; END IF;
  IF v_module='preferences' AND jsonb_typeof(NEW.payload)='object' AND jsonb_typeof(OLD.payload)='object' AND (NEW.payload-'lastBackupAt') IS NOT DISTINCT FROM (OLD.payload-'lastBackupAt') THEN RETURN NEW; END IF;
 END IF;
 IF v_module IN ('book','catalogs','planning','reminders','preferences') THEN
  INSERT INTO mf_next.personal_backup_revision(owner_id) VALUES(v_owner)
  ON CONFLICT(owner_id) DO UPDATE SET data_revision=mf_next.personal_backup_revision.data_revision+1,last_change_at=clock_timestamp();
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION mf_next.track_recoverable_module_change() FROM PUBLIC,anon,authenticated;
LOCK TABLE mf_next.module_state IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO mf_next.personal_backup_revision(owner_id)
 SELECT DISTINCT owner_id FROM mf_next.module_state WHERE module IN ('book','catalogs','planning','reminders','preferences')
 ON CONFLICT(owner_id) DO NOTHING;
DROP TRIGGER IF EXISTS track_recoverable_module_change ON mf_next.module_state;
CREATE TRIGGER track_recoverable_module_change AFTER INSERT OR UPDATE OR DELETE ON mf_next.module_state
 FOR EACH ROW EXECUTE FUNCTION mf_next.track_recoverable_module_change();
COMMIT;
