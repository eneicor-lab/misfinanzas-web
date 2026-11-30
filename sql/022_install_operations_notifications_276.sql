-- MisFinanzas2.7.6: additive application functions. No rows/users deleted; no new tables.
BEGIN;
-- Additive function update only. No financial rows/users deleted, no RLS/ACL weakening.
SET LOCAL lock_timeout='5s';
DO $ops$
DECLARE d text;old text;replacement text;
BEGIN
 SELECT pg_get_functiondef('mf_next.validate_book(jsonb)'::regprocedure) INTO d;
 IF position('''loan_restructure''' IN d)=0 THEN
  old:=$a$'loan_payment','card_payment','card_purchase','card_unify','schedule'$a$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Book validator version differs; no change applied';END IF;
  EXECUTE replace(d,old,$a$'loan_payment','card_payment','card_purchase','card_unify','loan_restructure','schedule'$a$);
 END IF;
 SELECT pg_get_functiondef('mf_next.validate_debt_replay(jsonb)'::regprocedure) INTO d;
 IF position('''loan_restructure''' IN d)=0 THEN
  old:=$a$ELSIF kind IN ('loan_payment','card_payment') THEN$a$;
  replacement:=$b$ELSIF kind='loan_restructure' THEN
   target:=p->>'loanId';
   IF target IS NULL OR NOT(loan_balances?target) OR p->'confirmed' IS DISTINCT FROM 'true'::jsonb OR coalesce(length(btrim(p->>'reason')),0)<15 THEN RAISE EXCEPTION 'Invalid loan agreement';END IF;
   SELECT value INTO l FROM jsonb_array_elements(debt->'loans') WHERE value->>'id'=target;
   before_amount:=(loan_balances->>target)::numeric;after_amount:=mf_next.book_int(p->'targetPrincipal',0,mf_next.book_int(l->'original',1));delta:=after_amount-before_amount;
   IF delta=0 OR abs(delta)<>amount OR mf_next.book_int(p->'before')<>before_amount OR mf_next.book_int(p->'difference',-999999999999)<>delta THEN RAISE EXCEPTION 'Loan agreement mismatch';END IF;
   loan_balances:=jsonb_set(loan_balances,ARRAY[target],to_jsonb(after_amount));
  ELSIF kind IN ('loan_payment','card_payment') THEN$b$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Debt replay version differs; no change applied';END IF;
  d:=replace(d,old,replacement);
  old:=$a$WHEN 'liability_loan' THEN IF kind<>'loan_payment' OR target IS DISTINCT FROM p->>'loanId' THEN RAISE EXCEPTION 'Invalid loan journal';END IF;expected_delta:=-capital;$a$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Loan journal validator differs';END IF;
  d:=replace(d,old,$a$WHEN 'liability_loan' THEN IF kind NOT IN ('loan_payment','loan_restructure') OR target IS DISTINCT FROM p->>'loanId' THEN RAISE EXCEPTION 'Invalid loan journal';END IF;expected_delta:=CASE WHEN kind='loan_payment' THEN -capital ELSE delta END;$a$);
  old:=$a$WHEN 'adjustment_negotiation' THEN IF kind<>'card_unify' OR target IS DISTINCT FROM purchase_id THEN RAISE EXCEPTION 'Invalid negotiation journal';END IF;expected_delta:=delta;$a$;
  IF position(old IN d)=0 THEN RAISE EXCEPTION 'Agreement journal validator differs';END IF;
  d:=replace(d,old,$a$WHEN 'adjustment_negotiation' THEN IF NOT(kind='card_unify' AND target IS NOT DISTINCT FROM purchase_id OR kind='loan_restructure' AND target IS NOT DISTINCT FROM p->>'loanId') THEN RAISE EXCEPTION 'Invalid negotiation journal';END IF;expected_delta:=delta;$a$);
  EXECUTE d;
 END IF;
END $ops$;
CREATE OR REPLACE FUNCTION mf_next.operations_contract() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT jsonb_build_object('version',1,'authorized',auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=auth.uid()),'loan_agreements',true) $$;
REVOKE ALL ON FUNCTION mf_next.operations_contract() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.operations_contract() TO authenticated;
NOTIFY pgrst,'reload schema';


-- Application notification-state capability. It never reads balances, passwords or financial records.
-- Keeps the existing notifications module/RLS and financial authentication unchanged. No new table.
-- Schema visibility is required to invoke this capability RPC; no table privileges are granted.
GRANT USAGE ON SCHEMA mf_next TO anon;
CREATE OR REPLACE FUNCTION mf_next.native_notification_register(p_device uuid,p_token text,p_enabled boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner uuid:=auth.uid();sid uuid;row_revision integer;payload jsonb;registry jsonb;devices jsonb;device jsonb;answer jsonb;
BEGIN
 IF owner IS NULL OR NOT EXISTS(SELECT 1 FROM mf_next.app_owner WHERE owner_id=owner) THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF p_enabled AND (p_token!~'^[a-f0-9]{64}$' OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=owner)) THEN RAISE EXCEPTION 'Verified session required' USING ERRCODE='42501';END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text||':notifications',0));
 SELECT revision,m.payload INTO row_revision,payload FROM mf_next.module_state m WHERE owner_id=owner AND module='notifications' FOR UPDATE;
 payload:=coalesce(payload,'[]'::jsonb);
 SELECT value INTO registry FROM jsonb_array_elements(payload) WHERE value->>'id'='__mf_notification_devices__';
 registry:=coalesce(registry,jsonb_build_object('id','__mf_notification_devices__','control',true,'title','','read',true,'readAt','2000-01-01T00:00:00Z','createdAt','2000-01-01T00:00:00Z','devices','[]'::jsonb));
 devices:=registry->'devices';SELECT value INTO device FROM jsonb_array_elements(devices) WHERE value->>'id'=p_device::text;
 IF device IS NULL AND jsonb_array_length(devices)>=20 THEN RAISE EXCEPTION 'Device registration limit reached';END IF;
 device:=coalesce(device,jsonb_build_object('id',p_device,'seq',0));
 IF p_enabled THEN device:=device||jsonb_build_object('tokenHash',encode(sha256(convert_to(p_token,'UTF8')),'hex'),'session',sid,'expires',extract(epoch FROM now()+interval '30 days')*1000,'revoked',false);
 ELSE device:=device||jsonb_build_object('revoked',true);END IF;
 SELECT coalesce(jsonb_agg(value),'[]'::jsonb) INTO devices FROM jsonb_array_elements(devices) WHERE value->>'id'<>p_device::text;
 registry:=jsonb_set(registry,'{devices}',devices||jsonb_build_array(device));
 SELECT coalesce(jsonb_agg(value),'[]'::jsonb) INTO payload FROM jsonb_array_elements(payload) WHERE value->>'id'<>'__mf_notification_devices__';payload:=payload||jsonb_build_array(registry);
 INSERT INTO mf_next.module_state(owner_id,module,revision,payload) VALUES(owner,'notifications',coalesce(row_revision,0)+1,payload)
 ON CONFLICT(owner_id,module) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=now();
 RETURN jsonb_build_object('registered',p_enabled,'lastSeq',device->'seq','revision',coalesce(row_revision,0)+1);
END $$;
REVOKE ALL ON FUNCTION mf_next.native_notification_register(uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION mf_next.native_notification_register(uuid,text,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION mf_next.native_notification_poll(p_device uuid,p_token text,p_revision integer DEFAULT 0,p_actions jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
<<notify_poll>>
DECLARE owner uuid;revision integer;payload jsonb;registry jsonb;devices jsonb;device jsonb;action jsonb;notice jsonb;updated jsonb;result jsonb:='[]';i integer;found_index integer;seq bigint;last_seq bigint;changed boolean:=false;at_time timestamptz;kind text;state text;critical boolean;ack jsonb:='[]';hash text;
BEGIN
 IF p_token IS NULL OR p_token!~'^[a-f0-9]{64}$' OR jsonb_typeof(p_actions)<>'array' OR jsonb_array_length(p_actions)>100 THEN RETURN jsonb_build_object('authorized',false);END IF;
 SELECT owner_id INTO owner FROM mf_next.app_owner LIMIT 1;IF owner IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text||':notifications',0));
 SELECT m.revision,m.payload INTO revision,payload FROM mf_next.module_state m WHERE owner_id=owner AND module='notifications' FOR UPDATE;
 IF payload IS NULL THEN RETURN jsonb_build_object('authorized',false);END IF;
 SELECT value INTO registry FROM jsonb_array_elements(payload) WHERE value->>'id'='__mf_notification_devices__';
 SELECT value INTO device FROM jsonb_array_elements(coalesce(registry->'devices','[]')) WHERE value->>'id'=p_device::text;
 IF device IS NULL OR device->'revoked'='true'::jsonb OR device->>'tokenHash' IS DISTINCT FROM encode(sha256(convert_to(p_token,'UTF8')),'hex') OR (device->>'expires')::numeric<extract(epoch FROM now())*1000 THEN RETURN jsonb_build_object('authorized',false);END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id WHERE s.id=(device->>'session')::uuid AND s.user_id=owner AND u.email_confirmed_at IS NOT NULL AND coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<now() AND coalesce((to_jsonb(s)->>'not_after')::timestamptz,'infinity')>now()) THEN RETURN jsonb_build_object('authorized',false);END IF;
 last_seq:=coalesce((device->>'seq')::bigint,0);
 FOR action IN SELECT value FROM jsonb_array_elements(p_actions) ORDER BY (value->>'seq')::bigint LOOP
  seq:=(action->>'seq')::bigint;IF seq<=last_seq THEN ack:=ack||jsonb_build_array(action->>'id');CONTINUE;END IF;
  IF seq<>last_seq+1 THEN EXIT;END IF;
  kind:=action->>'action';hash:=action->>'notificationHash';found_index:=-1;
  IF coalesce(length(action->>'id'),0) NOT BETWEEN 1 AND 100 OR kind NOT IN ('read','unread','resolve','cancel','snooze','dismiss') THEN RAISE EXCEPTION 'Notification action not allowed';END IF;
  FOR i IN 0..jsonb_array_length(payload)-1 LOOP IF payload->i->>'id'<>'__mf_notification_devices__' AND encode(sha256(convert_to(payload->i->>'id','UTF8')),'hex')=hash THEN found_index:=i;EXIT;END IF;END LOOP;
  IF found_index>=0 THEN
   notice:=payload->found_index;
   IF NOT(coalesce(notice->'appliedActions','[]'::jsonb)?(action->>'id')) THEN
    at_time:=coalesce((action->>'at')::timestamptz,now());IF at_time>now()+interval '5 minutes' OR at_time<now()-interval '365 days' THEN at_time:=now();END IF;
    updated:=notice;critical:=coalesce(notice->>'kind'='critical',false) OR coalesce(notice->'critical'='true'::jsonb,false);
    CASE kind
     WHEN 'read' THEN updated:=updated||jsonb_build_object('read',true,'readAt',at_time);
     WHEN 'unread' THEN updated:=updated||jsonb_build_object('read',false,'readAt',null,'dismissed',false);
     WHEN 'resolve' THEN IF NOT(critical AND notice->'active'='true'::jsonb) THEN updated:=updated||jsonb_build_object('resolved',true,'resolvedAt',at_time);END IF;
     WHEN 'cancel' THEN IF NOT(critical AND notice->'active'='true'::jsonb) THEN updated:=updated||jsonb_build_object('cancelled',true,'cancelledAt',at_time);END IF;
     WHEN 'snooze' THEN IF (action->>'reminderAt')::timestamptz<=now() OR (action->>'reminderAt')::timestamptz>now()+interval '365 days' THEN RAISE EXCEPTION 'Reminder date out of range';END IF;updated:=updated||jsonb_build_object('reminderAt',action->>'reminderAt','dismissed',false);
     WHEN 'dismiss' THEN updated:=updated||jsonb_build_object('dismissed',true,'dismissedAt',at_time);
    END CASE;
    SELECT coalesce(jsonb_agg(value),'[]') INTO result FROM (SELECT value FROM jsonb_array_elements(coalesce(updated->'appliedActions','[]')) WITH ORDINALITY a(value,n) ORDER BY n DESC LIMIT 127) q;
    updated:=jsonb_set(updated,'{appliedActions}',result||jsonb_build_array(action->>'id'));payload:=jsonb_set(payload,ARRAY[found_index::text],updated);changed:=true;
   END IF;
  END IF;
  last_seq:=seq;ack:=ack||jsonb_build_array(action->>'id');changed:=true;
 END LOOP;
 IF changed THEN
  device:=jsonb_set(device,'{seq}',to_jsonb(last_seq));SELECT coalesce(jsonb_agg(value),'[]') INTO devices FROM jsonb_array_elements(registry->'devices') WHERE value->>'id'<>p_device::text;registry:=jsonb_set(registry,'{devices}',devices||jsonb_build_array(device));
  SELECT coalesce(jsonb_agg(value),'[]') INTO payload FROM jsonb_array_elements(payload) WHERE value->>'id'<>'__mf_notification_devices__';payload:=payload||jsonb_build_array(registry);revision:=revision+1;
  UPDATE mf_next.module_state m SET payload=notify_poll.payload,revision=notify_poll.revision,updated_at=now() WHERE m.owner_id=owner AND m.module='notifications';
 END IF;
 result:='[]';
 IF revision<>p_revision OR changed THEN FOR notice IN SELECT value FROM jsonb_array_elements(payload) WHERE value->>'id'<>'__mf_notification_devices__' LOOP
  result:=result||jsonb_build_array(jsonb_build_object('id',encode(sha256(convert_to(notice->>'id','UTF8')),'hex'),'read',notice->'read','resolved',notice->'resolved','cancelled',notice->'cancelled','dismissed',notice->'dismissed','at',coalesce(extract(epoch FROM (coalesce(notice->>'reminderAt',notice->>'activationAt',notice->>'createdAt'))::timestamptz)*1000,0),'type',coalesce(notice->>'nativeType','other'),'module',CASE WHEN notice->>'module' IN ('schedules','credit','planning','calendar','notifications','backups','status') THEN notice->>'module' ELSE 'notifications' END,'createdAt',coalesce(extract(epoch FROM (notice->>'createdAt')::timestamptz)*1000,0),'attentionPending',coalesce(notice->'attentionPending',notice->'financialPending','false'::jsonb),'critical',coalesce((notice->>'kind'='critical' OR notice->'critical'='true'::jsonb) AND notice->'active'='true'::jsonb,false)));
 END LOOP;END IF;
 RETURN jsonb_build_object('authorized',true,'revision',revision,'lastSeq',last_seq,'ack',ack,'unchanged',revision=p_revision AND NOT changed,'rows',result,'preferences',(SELECT m.payload->'nativeNotifications' FROM mf_next.module_state m WHERE m.owner_id=owner AND m.module='preferences'));
END $$;
REVOKE ALL ON FUNCTION mf_next.native_notification_poll(uuid,text,integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mf_next.native_notification_poll(uuid,text,integer,jsonb) TO anon,authenticated;

DO $guard$
DECLARE d text;old text;replacement text;
BEGIN
 SELECT pg_get_functiondef('mf_next.put_module_state(text,integer,jsonb)'::regprocedure) INTO d;
 IF position('preserve_native_notification_control' IN d)=0 THEN
  old:=$old$IF coalesce(v_revision,0)<>p_expected_revision THEN$old$;
  replacement:=$new$-- preserve_native_notification_control: only the authenticated registration RPC edits device capabilities.
 IF p_module='notifications' THEN
  IF jsonb_typeof(p_payload)<>'array' THEN RAISE EXCEPTION 'Invalid notification state';END IF;
  p_payload:=coalesce((SELECT jsonb_agg(value) FROM jsonb_array_elements(p_payload) WHERE value->>'id'<>'__mf_notification_devices__'),'[]')||coalesce((SELECT jsonb_agg(value) FROM jsonb_array_elements(coalesce(v_old,'[]')) WHERE value->>'id'='__mf_notification_devices__'),'[]');
 END IF;
 IF coalesce(v_revision,0)<>p_expected_revision THEN$new$;
  IF position(old IN d)=0 OR position('v_old jsonb' IN d)=0 THEN RAISE EXCEPTION 'Module contract differs; no partial installation';END IF;
  EXECUTE replace(d,old,replacement);
 END IF;
END $guard$;
NOTIFY pgrst,'reload schema';

COMMIT;
SELECT jsonb_build_object('operations_contract_installed',to_regprocedure('mf_next.operations_contract()') IS NOT NULL,'notification_sync_installed',to_regprocedure('mf_next.native_notification_poll(uuid,text,integer,jsonb)') IS NOT NULL,'tables_and_users_preserved',true) AS installation_result;
