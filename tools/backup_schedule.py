"""Read-only schedule selection for the existing financial backup. Never reads financial payloads."""
import calendar,datetime,json,os,subprocess,sys

DEFAULT={'frequency':'daily','hour':2,'weekday':0,'monthday':1,'retentionDays':30,'retentionEnabled':False}
def settings(value):
    value=DEFAULT|value
    if value['frequency'] not in ('daily','weekly','monthly'):raise ValueError('Invalid backup frequency')
    for key,low,high in [('hour',0,23),('weekday',0,6),('monthday',1,31),('retentionDays',7,365)]:
        if type(value[key]) is not int or not low<=value[key]<=high:raise ValueError('Invalid backup setting')
    if type(value['retentionEnabled']) is not bool:raise ValueError('Invalid retention flag')
    return {k:value[k] for k in DEFAULT}
def due(value,now):
    c=settings(value);local=now.astimezone(datetime.timezone(datetime.timedelta(hours=-5)))
    return local.hour==c['hour'] and (c['frequency']=='daily' or c['frequency']=='weekly' and local.weekday()==c['weekday'] or c['frequency']=='monthly' and local.day==min(c['monthday'],calendar.monthrange(local.year,local.month)[1]))
if __name__=='__main__':
    # Only operational settings, no names, balances, identities or session material.
    query=r"""
SELECT to_regprocedure('mf_next.technical_backup_schedule()') IS NOT NULL AS has_technical_schedule \gset
\if :has_technical_schedule
SELECT mf_next.technical_backup_schedule()::text;
\else
SELECT coalesce((SELECT payload->'backupSettings' FROM mf_next.module_state m
JOIN mf_next.app_owner a USING(owner_id) WHERE module='preferences'),'{}'::jsonb)::text;
\endif
"""
    result=subprocess.run(['psql','-X','-qAt','-w','-v','ON_ERROR_STOP=1','-f','-'],input=query,capture_output=True,text=True,timeout=25)
    if result.returncode:raise SystemExit('Backup schedule could not be read with the existing restricted TLS connection; no permissions were changed')
    config=settings(json.loads(result.stdout.strip()))
    force=os.environ.get('GITHUB_EVENT_NAME')=='workflow_dispatch' or '[backup-candidate-verify]' in os.environ.get('MF_COMMIT_MESSAGE','')
    read_only='[backup-config-read-only]' in os.environ.get('MF_COMMIT_MESSAGE','')
    eligible=(force or due(config,datetime.datetime.now(datetime.timezone.utc))) and not read_only
    with open(os.environ['GITHUB_OUTPUT'],'a',encoding='utf8') as out:
        out.write('eligible='+str(eligible).lower()+'\nretention_days='+str(config['retentionDays'])+'\nretention_enabled='+str(config['retentionEnabled']).lower()+'\n')
    print('Backup settings read with restricted access. Eligible:',eligible,'; frequency:',config['frequency'],'; hour Colombia:',config['hour'],'; retention enabled:',config['retentionEnabled'])
