"""Recovery-verified backups only; reversible Drive trash, never permanent deletion."""
import datetime,json,os,re,urllib.parse
from private_drive import Drive

def candidates(files,now,days):
    valid=[f for f in files if f.get('ownedByMe') and f.get('appProperties',{}).get('recovery_verified')=='true' and re.fullmatch(r'MisFinanzas_\d{8}T\d{6}Z\.dump\.gpg',f.get('name','')) and re.fullmatch('[a-f0-9]{64}',f.get('appProperties',{}).get('cipher_sha256',''))]
    valid.sort(key=lambda f:f['createdTime'],reverse=True)
    cutoff=now-datetime.timedelta(days=days)
    return [f for f in valid[2:] if datetime.datetime.fromisoformat(f['createdTime'].replace('Z','+00:00'))<cutoff]
if __name__=='__main__':
    drive=Drive();api='https://www.googleapis.com/drive/v3/files';current=os.environ['BACKUP_REMOTE_ID']
    item=json.loads(drive.request(api+'/'+current+'?fields=id,parents,appProperties,ownedByMe'))
    if not item.get('ownedByMe') or len(item.get('parents',[]))!=1:raise SystemExit('Backup ownership or destination cannot be verified; retention skipped')
    props=item.get('appProperties',{})|{'recovery_verified':'true','cipher_sha256':os.environ['BACKUP_CIPHER_SHA256']}
    drive.request(api+'/'+current,json.dumps({'appProperties':props}).encode(),{'Content-Type':'application/json'},method='PATCH')
    if os.environ.get('MF_RETENTION_ENABLED')!='true':print('Recovery receipt recorded; automatic retention disabled, all backups preserved');raise SystemExit(0)
    query="trashed=false and '"+item['parents'][0]+"' in parents and appProperties has {key='application' and value='MisFinanzas'} and appProperties has {key='type' and value='encrypted-backup'}"
    files=[];token=None
    for _ in range(100):
        params={'q':query,'fields':'files(id,name,createdTime,ownedByMe,appProperties),nextPageToken','pageSize':100}
        if token:params['pageToken']=token
        result=json.loads(drive.request(api+'?'+urllib.parse.urlencode(params)));files.extend(result.get('files',[]));token=result.get('nextPageToken')
        if not token:break
    if token:raise SystemExit('Incomplete inventory; nothing moved to trash')
    selected=candidates(files,datetime.datetime.now(datetime.timezone.utc),int(os.environ['MF_RETENTION_DAYS']))
    for f in selected:drive.request(api+'/'+f['id'],json.dumps({'trashed':True}).encode(),{'Content-Type':'application/json'},method='PATCH')
    print('Retention completed; oldest verified copies moved to recoverable trash:',len(selected),'; two newest verified copies and all unverified historical copies preserved')
