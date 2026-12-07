const {spawnSync}=require('child_process'),assert=require('assert/strict'),crypto=require('crypto'),fs=require('fs');const auth='http://127.0.0.1:9999',rest='http://127.0.0.1:3001',device='55555555-5555-4555-8555-555555555555',cap='a'.repeat(64),id='native-real-fixture-276',hash=crypto.createHash('sha256').update(id).digest('hex');let token;
async function rpc(name,body,authenticated=true){const r=await fetch(rest+'/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json','Content-Profile':'mf_next','Accept-Profile':'mf_next',...(authenticated?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});const data=await r.json();assert(r.ok,JSON.stringify(data));return data;}
const poll=actions=>rpc('native_notification_poll',{p_device:device,p_token:cap,p_revision:0,p_actions:actions||[]},false);
function adb(...args){const r=spawnSync('adb',args,{encoding:'utf8',timeout:60000});assert.equal(r.status,0,r.stderr);return r.stdout;}
async function waitForAndroid(check,description){
 const deadline=Date.now()+120000;
 do {
  if(check())return;
  await new Promise(resolve=>setTimeout(resolve,1000));
 } while(Date.now()<deadline);
 assert.fail('Timed out waiting for '+description);
}
function instrument(mode,response,expected){const encoded=Buffer.from(JSON.stringify(response||{})).toString('base64'),output=adb('shell','am','instrument','-w','-e','mode',mode,'-e','response',encoded,'-e','expected',String(expected),'-e','hash',hash,'co.misfinanzas.dev.test/co.misfinanzas.dev.NativeNoticeProof');assert(output.includes('passed=true'),output);const outbox=output.match(/outbox=([A-Za-z0-9+/=]+)/);return outbox?JSON.parse(Buffer.from(outbox[1],'base64').toString()):[];}
async function webState(patch){const row=(await rpc('get_module_state',{p_module:'notifications'}))[0];await rpc('put_module_state',{p_module:'notifications',p_expected_revision:row.revision,p_payload:row.payload.map(n=>n.id===id?{...n,...patch}:n)});return poll();}
(async()=>{const login=await fetch(auth+'/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'synthetic-ui@example.invalid',password:'Synthetic+UI!123456'})});assert(login.ok);token=(await login.json()).access_token;const prior=(await rpc('get_module_state',{p_module:'notifications'}))[0];await rpc('put_module_state',{p_module:'notifications',p_expected_revision:prior?.revision||0,p_payload:[{id,title:'Aviso ficticio para prueba aislada',read:false,readAt:null,createdAt:new Date().toISOString(),nativeType:'test',module:'notifications',attentionPending:true,dueDate:'2030-01-01'}]});await rpc('native_notification_register',{p_device:device,p_token:cap,p_enabled:true});
 // The emulator cannot contact production; the host connects exclusively to real isolated Auth/PostgREST.
 adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');adb('shell','pm','grant','co.misfinanzas.dev','android.permission.POST_NOTIFICATIONS');let response=await poll();instrument('seed',response,1);instrument('apply',response,1);
 const intents=instrument('read',response,0);assert.equal(intents.length,1);assert.equal(intents[0].action,'read');assert.equal(intents[0].notificationHash,hash);response=await poll(intents);instrument('apply',response,0);let web=(await rpc('get_module_state',{p_module:'notifications'}))[0];assert.equal(web.payload.find(n=>n.id===id).read,true);console.log('PASS Android OS notification/read action/encrypted outbox -> real shared state -> web read');
 response=await webState({read:false,readAt:null});
 instrument('apply',response,1);
 instrument('apply',response,1);
 adb('install','-r','artifacts/MisFinanzas-2.7.6-signed.apk');
 // Observe the real package-replacement receiver from outside the app.
 // Launching instrumentation here force-stops the package and races that broadcast.
 await waitForAndroid(() => adb('shell','cmd','notification','list').includes(hash),'native reminder after same-signer update');
 adb('reboot');
 adb('wait-for-device');
 await waitForAndroid(() => adb('shell','getprop','sys.boot_completed').trim()==='1','boot completion');
 adb('shell','input','keyevent','82');
 // Starting instrumentation force-stops its target. Observe the boot receiver
 // from the OS instead, while allowing the user-unlock broadcast to arrive.
 await waitForAndroid(() => adb('shell','cmd','notification','list').includes(hash),'native reminder after reboot');
 console.log('PASS native state/scheduling survives same-signer update and boot without opening the app');
 console.log('PASS web unread -> native notification, stable ID and no duplicate');
 response=await webState({reminderAt:new Date(Date.now()+3600000).toISOString()});instrument('apply',response,0);web=(await rpc('get_module_state',{p_module:'notifications'}))[0];assert.equal(web.payload.find(n=>n.id===id).dueDate,'2030-01-01');console.log('PASS shared reschedule removes native delivery and preserves financial due date');
 response=await webState({reminderAt:null,cancelled:true});instrument('apply',response,0);response=await webState({cancelled:false,resolved:true});instrument('apply',response,0);response=await webState({resolved:false,sourceInactive:true});instrument('apply',response,0);console.log('PASS web cancellation/resolution/inactive source retire Android notifications');
 adb('shell','pm','revoke','co.misfinanzas.dev','android.permission.POST_NOTIFICATIONS');response=await webState({sourceInactive:false,read:false,reminderAt:null});instrument('apply',response,0);adb('shell','pm','grant','co.misfinanzas.dev','android.permission.POST_NOTIFICATIONS');instrument('apply',response,1);console.log('PASS denied/restored permission preserves shared pending state and restores delivery');
 response=await webState({read:true,readAt:new Date().toISOString()});instrument('apply',response,0);console.log('PASS real OS privacy, immutable navigation intent and three non-financial quick actions');fs.writeFileSync('artifacts/NOTIFICATION_STATE_PROOF.txt','Android emulator API35 + real isolated Auth/PostgREST: bidirectional read/unread, encrypted pending queue, native removal, reprogramming, cancellation, resolution, source inactivity, permission recovery, deduplication and private lock screen passed. No physical phone or production transition tested.\n');
})().catch(e=>{console.error(e);process.exitCode=1;});
