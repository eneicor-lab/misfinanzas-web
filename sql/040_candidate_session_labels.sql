-- Candidate session labels, not proof of physical device identity.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.personal_session_label(
 owner_id uuid NOT NULL REFERENCES mf_next.private_access(owner_id),
 session_id uuid NOT NULL,
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 platform text NOT NULL CHECK(platform IN ('web','android')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,session_id)
);
ALTER TABLE mf_next.personal_session_label ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.personal_session_label FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.label_current_session(p_label text,p_platform text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 INSERT INTO mf_next.personal_session_label(owner_id,session_id,label,platform)
 VALUES(auth.uid(),(auth.jwt()->>'session_id')::uuid,btrim(p_label),p_platform)
 ON CONFLICT(owner_id,session_id) DO UPDATE SET label=excluded.label,platform=excluded.platform,updated_at=clock_timestamp();
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.label_current_session(text,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.personal_session_inventory()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT mf_next.current_access_active() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('sessionId',s.id,'current',s.id::text=auth.jwt()->>'session_id','createdAt',s.created_at,'revoked',r.session_id IS NOT NULL,'label',l.label,'platform',l.platform) ORDER BY s.created_at DESC)
 FROM auth.sessions s LEFT JOIN mf_next.revoked_session r ON r.owner_id=s.user_id AND r.session_id=s.id
 LEFT JOIN mf_next.personal_session_label l ON l.owner_id=s.user_id AND l.session_id=s.id
 WHERE s.user_id=auth.uid()),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION mf_next.personal_session_inventory() FROM PUBLIC,anon,authenticated;
COMMIT;
