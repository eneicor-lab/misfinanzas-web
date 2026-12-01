"""Signed APK installation/start and real Android WebView entry; no credentials or real financial data."""
import subprocess,time,xml.etree.ElementTree as ET
import hashlib,os
from pathlib import Path
def adb(*args):return subprocess.run(['adb',*args],check=True,text=True,capture_output=True).stdout
apk=Path('artifacts/MisFinanzas-2.7.6-signed.apk')
assert apk.is_file(),'New signed APK missing'
package='co.misfinanzas.dev'
previous=Path(os.environ.get('RUNNER_TEMP','/tmp'))/'MisFinanzas-2.7.5-signed.apk'
subprocess.run(['curl','--fail','--location','--silent','--show-error','--retry','2','--output',str(previous),
    'https://github.com/eneicor-lab/misfinanzas-web/releases/download/v2.7.5/MisFinanzas-2.7.5-signed.apk'],check=True)
assert hashlib.sha256(previous.read_bytes()).hexdigest()=='6c7eff122b06622c6138c167f3d5ef9dabed456d32c0fd53250769dc88791f4f'
def identity():
    output=adb('shell','dumpsys','package',package)
    return tuple(line.strip() for line in output.splitlines() if line.strip().startswith(('dataDir=','firstInstallTime=')))
adb('install',str(previous))
before=identity()
assert before,'Baseline package identity missing'
adb('install','-r',str(apk))
assert identity()==before,'Installing the candidate changed the package installation identity'
adb('shell','input','keyevent','KEYCODE_WAKEUP')
adb('shell','wm','dismiss-keyguard')
print(adb('shell','am','start','-W','-S','-n',package+'/.MainActivity'),flush=True)
labels=''
last_error=''
for _ in range(45):
    try:
        adb('shell','uiautomator','dump','/sdcard/mf-integrated-entry.xml')
        text=adb('shell','cat','/sdcard/mf-integrated-entry.xml')
        tree=ET.fromstring(text[text.index('<?xml'):])
        nodes=list(tree.iter('node'));labels=' '.join(n.get('text','')+' '+n.get('content-desc','') for n in nodes)
        if 'MisFinanzas' in labels and 'Iniciar sesión' in labels and len([n for n in nodes if n.get('class')=='android.widget.EditText'])>=2:break
    except (subprocess.CalledProcessError,ET.ParseError,ValueError) as error:
        last_error=str(error)
    time.sleep(1)
else:
    print('Visible labels:',labels[:1200],flush=True)
    print('Last UI capture error:',last_error,flush=True)
    print(adb('shell','dumpsys','activity','activities').split('mResumedActivity')[-1][:1000],flush=True)
    print(adb('logcat','-d','-s','AndroidRuntime:E','chromium:W')[-4000:],flush=True)
    raise RuntimeError('Signed Android application did not display the central email/password access')
assert len([n for n in nodes if n.get('class')=='android.widget.EditText'])==2,'Access must request only email and current password'
assert adb('shell','pidof','co.misfinanzas.dev').strip(),'Android application is not running'
Path('artifacts/ANDROID_ENTRY_QA.txt').write_text('PASS published APK 2.7.5 updated in place to the signed candidate in the Android emulator; package data directory and installation identity retained; real WebView displays central email/password login. Changed financial journeys ran in an isolated real browser using identical web assets. No physical-device or authenticated Android financial test is claimed.\n')
print('PASS signed APK installation, running process and central access in Android emulator')

