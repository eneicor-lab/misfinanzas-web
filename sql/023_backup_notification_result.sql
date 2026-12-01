-- Narrow operational reporting only; no financial INSERT/UPDATE/DELETE privileges for the backup role.
BEGIN;
CREATE OR REPLACE FUNCTION mf_next.report_backup_result(p_run bigint,p_attempt integer,p_result text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_owner uuid;v_revision integer;v_payload jsonb;v_notice jsonb;v_id text;v_next jsonb;v_pref jsonb;
BEGIN
 IF session_user<>'mf_backup' OR p_run<=0 OR p_attempt NOT BETWEEN 1 AND 100 OR p_result NOT IN ('success','failure') THEN RAISE EXCEPTION 'Backup reporting not permitted' USING ERRCODE='42501';END IF;
 SELECT owner_id INTO v_owner FROM mf_next.app_owner LIMIT 1;IF v_owner IS NULL THEN RETURN false;END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text||':notifications',0));
 SELECT m.revision,m.payload INTO v_revision,v_payload FROM mf_next.module_state m WHERE m.owner_id=v_owner AND m.module='notifications' FOR UPDATE;v_payload:=coalesce(v_payload,'[]'::jsonb);
 IF p_result='success' THEN
  SELECT coalesce(jsonb_agg(CASE WHEN value->>'id'='backup:active-failure' THEN value||jsonb_build_object('sourceInactive',true,'active',false,'attentionPending',false) ELSE value END),'[]'::jsonb) INTO v_payload FROM jsonb_array_elements(v_payload);
 END IF;
 v_id:=CASE WHEN p_result='failure' THEN 'backup:active-failure' ELSE 'backup:'||p_run||':'||p_attempt END;
 SELECT value INTO v_notice FROM jsonb_array_elements(v_payload) WHERE value->>'id'=v_id;
 IF v_notice->>'runId'=p_run::text AND v_notice->>'attempt'=p_attempt::text AND v_notice->>'result'=p_result THEN RETURN true;END IF;
 v_next:=jsonb_build_object('id',v_id,'title',CASE WHEN p_result='success' THEN 'Respaldo automático verificado y recuperable en Google Drive' ELSE 'El respaldo automático falló; revisa su estado antes de confiar en una copia nueva' END,'createdAt',now(),'read',false,'readAt',null,'sourceInactive',false,'active',p_result='failure','attentionPending',p_result='failure','kind',CASE WHEN p_result='failure' THEN 'critical' ELSE 'info' END,'nativeType',CASE WHEN p_result='failure' THEN 'backupFailure' ELSE 'backupSuccess' END,'module','backups','runId',p_run::text,'attempt',p_attempt,'result',p_result,'verifiedBy','existing-backup-workflow');
 IF v_notice IS NOT NULL AND NOT coalesce((v_notice->>'sourceInactive')::boolean,false) THEN v_next:=v_next||jsonb_build_object('read',coalesce(v_notice->'read','false'::jsonb),'readAt',v_notice->'readAt');END IF;
 SELECT coalesce(jsonb_agg(value),'[]'::jsonb) INTO v_payload FROM jsonb_array_elements(v_payload) WHERE value->>'id'<>v_id;v_payload:=v_payload||jsonb_build_array(v_next);
 IF octet_length(v_payload::text)>1048576 THEN RAISE EXCEPTION 'Notification state capacity reached';END IF;
 INSERT INTO mf_next.module_state(owner_id,module,revision,payload) VALUES(v_owner,'notifications',coalesce(v_revision,0)+1,v_payload) ON CONFLICT(owner_id,module) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,updated_at=now();
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION mf_next.report_backup_result(bigint,integer,text) FROM PUBLIC,anon,authenticated;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mf_backup') THEN GRANT USAGE ON SCHEMA mf_next TO mf_backup;GRANT EXECUTE ON FUNCTION mf_next.report_backup_result(bigint,integer,text) TO mf_backup;END IF;END $$;
COMMIT;
