-- Candidate invitation capacity reservation. Delivery and Auth acceptance are separate.
BEGIN;
CREATE TABLE IF NOT EXISTS mf_next.access_capacity (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 max_users integer CHECK(max_users>0),
 invitation_minutes integer CHECK(invitation_minutes>0)
);
INSERT INTO mf_next.access_capacity(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS mf_next.access_invitation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text NOT NULL CHECK(email=lower(btrim(email))),
 created_by uuid NOT NULL REFERENCES mf_next.platform_admin(owner_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','revoked','expired')),
 CHECK(expires_at>created_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS access_invitation_pending_email ON mf_next.access_invitation(email) WHERE state='pending';
ALTER TABLE mf_next.access_capacity ENABLE ROW LEVEL SECURITY;
ALTER TABLE mf_next.access_invitation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mf_next.access_capacity,mf_next.access_invitation FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION mf_next.reserve_invitation(p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg mf_next.access_capacity%ROWTYPE; invitation_id uuid; normalized text:=lower(btrim(p_email));
BEGIN
 IF NOT mf_next.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF normalized IS NULL OR length(normalized)>254 OR normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid email'; END IF;
 SELECT * INTO STRICT cfg FROM mf_next.access_capacity WHERE singleton FOR UPDATE;
 IF cfg.max_users IS NULL OR cfg.invitation_minutes IS NULL THEN RAISE EXCEPTION 'Capacity and invitation duration must be configured'; END IF;
 UPDATE mf_next.access_invitation SET state='expired' WHERE state='pending' AND expires_at<=now();
 IF EXISTS(SELECT 1 FROM auth.users u JOIN mf_next.private_access a ON a.owner_id=u.id WHERE lower(u.email)=normalized) THEN RAISE EXCEPTION 'Identity already authorized'; END IF;
 IF (SELECT count(*) FROM mf_next.private_access)+(SELECT count(*) FROM mf_next.access_invitation WHERE state='pending')>=cfg.max_users THEN RAISE EXCEPTION 'Authorized capacity reached'; END IF;
 INSERT INTO mf_next.access_invitation(email,created_by,expires_at) VALUES(normalized,auth.uid(),now()+make_interval(mins=>cfg.invitation_minutes)) RETURNING id INTO invitation_id;
 RETURN invitation_id;
END $$;
REVOKE ALL ON FUNCTION mf_next.reserve_invitation(text) FROM PUBLIC,anon,authenticated;
-- Do not expose reservation until trusted delivery, acceptance and cancellation share the capacity lock.
COMMIT;
