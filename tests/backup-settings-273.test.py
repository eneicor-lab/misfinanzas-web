import datetime,importlib.util,pathlib
root=pathlib.Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,root/'tools'/f'{name}.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
import sys
sys.path.insert(0,str(root/'tools'))
schedule=load('backup_schedule');retention=load('backup_retention');utc=datetime.timezone.utc
assert schedule.due({},datetime.datetime(2026,11,30,7,tzinfo=utc))
assert not schedule.due({},datetime.datetime(2026,11,30,8,tzinfo=utc))
assert schedule.due({'frequency':'weekly','weekday':0},datetime.datetime(2026,11,30,7,tzinfo=utc))
assert not schedule.due({'frequency':'weekly','weekday':1},datetime.datetime(2026,11,30,7,tzinfo=utc))
assert schedule.due({'frequency':'monthly','monthday':31},datetime.datetime(2026,2,28,7,tzinfo=utc))
files=[{'id':str(i),'name':f'MisFinanzas_2026010{i+1}T000000Z.dump.gpg','createdTime':f'2026-01-0{i+1}T00:00:00Z','ownedByMe':True,'appProperties':{'recovery_verified':'true','cipher_sha256':'a'*64}} for i in range(5)]
selected=retention.candidates(files,datetime.datetime(2026,11,30,tzinfo=utc),30)
assert len(selected)==3 and {x['id'] for x in selected}=={'0','1','2'}
assert not retention.candidates([files[0]|{'ownedByMe':False}],datetime.datetime(2026,11,30,tzinfo=utc),30)
print('PASS configurable Colombian schedule, weekly/month-end behavior and recoverable retention preserving two newest verified copies')
