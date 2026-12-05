-- Candidate resumable onboarding state; financial writes remain in existing modules.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.personal_onboarding (
 owner_id uuid PRIMARY KEY REFERENCES mf_next.private_access(owner_id),
 revision integer NOT NULL DEFAULT 0,
 completed_steps text[] NOT NULL DEFAULT '{}',
 finished_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE mf_next.personal_onboarding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_onboarding FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.get_personal_onboarding()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r mf_next.personal_onboarding%ROWTYPE;
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM mf_next.personal_onboarding WHERE owner_id=auth.uid();
 RETURN jsonb_build_object('revision',coalesce(r.revision,0),'completedSteps',coalesce(r.completed_steps,'{}'::text[]),'finishedAt',r.finished_at);
END $$;
CREATE OR REPLACE FUNCTION mf_next.save_personal_onboarding(p_revision integer,p_steps text[],p_finish boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r mf_next.personal_onboarding%ROWTYPE;
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_steps IS NULL OR p_finish IS NULL OR array_position(p_steps,NULL) IS NOT NULL OR cardinality(p_steps)>9 OR NOT p_steps <@ ARRAY['profile','accounts','debts','catalogs','obligations','goals','notifications','backup','security']::text[] THEN RAISE EXCEPTION 'Invalid onboarding state'; END IF;
 INSERT INTO mf_next.personal_onboarding(owner_id) VALUES(auth.uid()) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT r FROM mf_next.personal_onboarding WHERE owner_id=auth.uid() FOR UPDATE;
 IF r.revision<>p_revision THEN RAISE EXCEPTION 'Revision conflict' USING ERRCODE='40001'; END IF;
 UPDATE mf_next.personal_onboarding SET revision=revision+1,completed_steps=ARRAY(SELECT DISTINCT unnest(p_steps) ORDER BY 1),finished_at=CASE WHEN p_finish THEN coalesce(finished_at,now()) ELSE finished_at END,updated_at=now() WHERE owner_id=auth.uid();
 RETURN mf_next.get_personal_onboarding();
END $$;
REVOKE ALL ON FUNCTION mf_next.get_personal_onboarding(),mf_next.save_personal_onboarding(integer,text[],boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.get_personal_onboarding(),mf_next.save_personal_onboarding(integer,text[],boolean) TO authenticated;
COMMIT;
