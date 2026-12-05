-- Candidate inactivity policy and idempotent suspension sweep.
-- Requires 025. No scheduler or client execution grant is installed here.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.inactivity_policy (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 first_warning_days integer NOT NULL DEFAULT 60,
 second_warning_days integer NOT NULL DEFAULT 80,
 suspension_days integer NOT NULL DEFAULT 90,
 CHECK(first_warning_days>0 AND first_warning_days<second_warning_days AND second_warning_days<suspension_days)
);
ALTER TABLE mf_next.inactivity_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.inactivity_policy FROM PUBLIC,anon,authenticated;
INSERT INTO mf_next.inactivity_policy(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS mf_next.inactivity_events (
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 activity_epoch timestamptz NOT NULL,
 stage text NOT NULL CHECK(stage IN ('warning1','warning2','suspended')),
 created_at timestamptz NOT NULL DEFAULT now(),
 delivered_at timestamptz,
 PRIMARY KEY(owner_id,activity_epoch,stage)
);
ALTER TABLE mf_next.inactivity_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.inactivity_events FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.sweep_inactivity()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p mf_next.inactivity_policy%ROWTYPE; a mf_next.private_access%ROWTYPE; stage_name text; suspended_count integer:=0;
BEGIN
 SELECT * INTO STRICT p FROM mf_next.inactivity_policy WHERE singleton;
 FOR a IN SELECT * FROM mf_next.private_access WHERE status='active' AND last_activity<=now()-make_interval(days=>p.first_warning_days) FOR UPDATE LOOP
 stage_name:=CASE WHEN a.last_activity<=now()-make_interval(days=>p.suspension_days) THEN 'suspended' WHEN a.last_activity<=now()-make_interval(days=>p.second_warning_days) THEN 'warning2' ELSE 'warning1' END;
 INSERT INTO mf_next.inactivity_events(owner_id,activity_epoch,stage) VALUES(a.owner_id,a.last_activity,stage_name) ON CONFLICT DO NOTHING;
 IF stage_name='suspended' THEN
 UPDATE mf_next.private_access SET status='suspended',suspended_at=now(),suspension_reason='inactivity' WHERE owner_id=a.owner_id AND status='active';
 IF FOUND THEN suspended_count:=suspended_count+1; END IF;
 END IF;
 END LOOP;
 RETURN suspended_count;
END $$;
REVOKE ALL ON FUNCTION mf_next.sweep_inactivity() FROM PUBLIC,anon,authenticated;
COMMIT;
