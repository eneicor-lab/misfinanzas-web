import subprocess,time,xml.etree.ElementTree as ET
from pathlib import Path
def adb(*args):return subprocess.run(['adb',*args],check=True,text=True,capture_output=True,timeout=20).stdout
apk=Path('artifacts/MisFinanzas-2.7.4-signed.apk');assert apk.is_file()
adb('install','-r',str(apk));adb('shell','am','start','-n','co.misfinanzas.dev/.MainActivity')
last='';labels='';count=0
for _ in range(35):
 try:
  adb('shell','uiautomator','dump','/sdcard/mf-entry.xml');last=adb('shell','cat','/sdcard/mf-entry.xml');tree=ET.fromstring(last[last.index('<?xml'):]);nodes=list(tree.iter('node'));labels=' '.join(n.get('text','')+' '+n.get('content-desc','') for n in nodes);count=sum(n.get('class')=='android.widget.EditText' for n in nodes)
  if 'MisFinanzas' in labels and 'Iniciar sesión' in labels and count==2:break
 except (subprocess.SubprocessError,ET.ParseError,ValueError):pass
 time.sleep(1)
else:
 Path('artifacts/ANDROID_ENTRY_FAILURE.xml').write_text(last)
 print('Entry text:',labels[:2500],'EditText count:',count)
 print(adb('shell','dumpsys','activity','activities')[-3500:])
 raise RuntimeError('Actual Android entry did not satisfy central two-field access')
Path('artifacts/ANDROID_ENTRY_QA.txt').write_text('PASS existing signed2.7.4 APK installed, running and central email/password entry verified in Android emulator; no recompilation. No physical-device or authenticated financial journey claimed.\n')
print('PASS existing signed APK installed and central two-field Android access verified')
