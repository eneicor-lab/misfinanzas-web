/* Read-only recovery for completed historical releases. */
(function(root){'use strict';
 const modules=['catalogs','preferences','planning','reminders','notifications'];
 function canLaunch(){return false}
 function finalReceipt(s){return s?.phase==='completed'&&s.test_mode===false&&typeof s.job_id==='string'&&typeof s.test_owner==='string'&&typeof s.final_owner==='string'&&s.test_owner!==s.final_owner&&/^[a-f0-9]{64}$/.test(s.manifest_sha||'')&&/^[a-f0-9]{64}$/.test(s.backup_cipher_sha||'')}
 root.MF_RELEASE_TRANSITION={canLaunch,finalReceipt};if(typeof module==='object'&&module.exports)module.exports=root.MF_RELEASE_TRANSITION;if(!root.document)return;
 const doc=root.document,vault=root.MF_VAULT_CONTEXT,storage=vault.storage;
 const recovery=doc.createElement('dialog');
 recovery.id='mfFinalRecoveryDialog';
 recovery.style.cssText='width:min(94vw,720px);max-height:94vh;border:1px solid #527187;border-radius:12px;padding:20px;overflow:auto';
 recovery.innerHTML='<h2>Recuperar instalación definitiva</h2><p id="mfFinalRecoveryStatus" role="status"></p><button id="mfFinalRecoveryRetry" type="button">Reintentar recuperación</button><button id="mfFinalRecoveryClose" type="button">Cerrar</button>';
 doc.body.append(recovery);
 const $=id=>doc.getElementById(id);
 let recovering=false,finalState=null,generation=0;
 $('mfFinalRecoveryClose').onclick=()=>recovery.close();
 const bridge=()=>{const api=root.MF_BOOK_SESSION||doc.getElementById('mfdev-frame')?.contentWindow?.MF_BOOK_SESSION;if(!api)throw Error('Inicia sesión en Supabase con el titular verificado');api.session();return api};
 const validators={preferences:v=>root.MF_PREFERENCES.validate(v),notifications:v=>root.MF_PREFERENCES.alerts(v),planning:v=>root.MF_PLANNING.validate(v),catalogs:v=>{if(!v||!['categories','people','bills'].every(k=>Array.isArray(v[k])))throw Error('Catálogos inválidos')},reminders:v=>{if(!Array.isArray(v))throw Error('Obligaciones inválidas')}};
 function clients(api){const session=()=>api.session();return{book:new root.MF_BOOK_SYNC.Sync({store:root.MF_APP_STORE,storage:storage,engine:root.MF_APP_ENGINE,transport:api,session}),other:new root.MF_MODULE_SYNC.Sync({storage:storage,transport:api,sessionId:()=>session().owner,sessionEpoch:()=>session().epoch,validators})}}
 root.MF_RELEASE_TRANSITION.resume=()=>{
  $('mfFinalRecoveryStatus').textContent='La transición histórica quedó incompleta. La limpieza está deshabilitada. Contacta al titular para revisar la recuperación.';
  $('mfFinalRecoveryRetry').hidden=true;
  if(!recovery.open)recovery.showModal();
 };
 async function refresh(){
  const current=++generation;
  try{
   const receipt=await bridge().releaseStatus();
   if(current!==generation||!finalReceipt(receipt))return;
   $('mfFinalRecoveryRetry').hidden=false;
   await recoverFinal(receipt);
  }catch{/* Status unavailable. Ordinary access is managed separately. */}
 }
 $('mfReleaseResume').onclick=()=>{display(state);$('mfReleaseStatus').textContent='Introduce de nuevo la contraseña definitiva y confirma el respaldo para reanudar. La limpieza completada no se repetirá.';if(!dialog.open)dialog.showModal();};
 async function recoverFinal(s){
  const marker='mf_release_initialized_'+s.job_id;if(vault.storage.getItem(marker)==='true'||recovering)return;recovering=true;finalState=s;
  root.MF_RELEASE_LOCKED=true;if(!recovery.open)recovery.showModal();$('mfFinalRecoveryStatus').textContent='Preparando recuperación segura de la instalación definitiva.';$('mfFinalRecoveryRetry').disabled=true;
  try{const api=bridge();if(!api.session().owner.endsWith(':'+s.final_owner))throw Error('Inicia sesión con el usuario definitivo para recuperar esta instalación');await api.ensureOwner();
   const original=vault.exportEncrypted();if(!vault.verifyEncryptedBackup(original))throw Error('No se pudo verificar la copia local anterior');
   const consent='mf_release_recovery_consent_'+s.job_id;
   if(vault.storage.getItem('mf_release_recovery_pending')!==s.job_id&&vault.storage.getItem(consent)!=='true'){
    if(!root.confirm('Se conservará una copia cifrada de este dispositivo antes de sustituir su información local por la cuenta definitiva. ¿Confirmas la recuperación?'))throw Error('Recuperación cancelada; los datos locales permanecen intactos');
   }
   if(!vault.storage.getItem('mf_release_before_final_sync'))vault.storage.setItem('mf_release_before_final_sync',original);
   vault.storage.setItem(consent,'true');$('mfFinalRecoveryStatus').textContent='Recuperando la instalación definitiva. Se conserva la copia cifrada anterior.';
   const c=clients(api);if((await c.book.pull({replaceLocal:true})).state!=='synced')throw Error('El libro definitivo aún no está disponible');for(const name of modules){if((await c.other.pull(name,{replaceLocal:true})).state!=='synced')throw Error('Falta recuperar el módulo '+name);root.dispatchEvent(new CustomEvent('mf:module-recovered',{detail:{module:name}}));}
   vault.storage.setItem(marker,'true');vault.storage.removeItem('mf_release_recovery_pending');root.MF_RELEASE_LOCKED=false;root.dispatchEvent(new Event('mf:ledger-change'));recovery.close();
  }catch(e){$('mfFinalRecoveryStatus').textContent='La recuperación inicial quedó pendiente sin borrar la copia previa. Reintenta o vuelve a iniciar sesión. '+e.message;}finally{recovering=false;$('mfFinalRecoveryRetry').disabled=false;}
 }
 $('mfFinalRecoveryRetry').onclick=()=>{if(finalState)void recoverFinal(finalState)};
 root.addEventListener('mf:auth-ready',()=>{void refresh()});
 root.addEventListener('mf:auth-closed',()=>{generation++;finalState=null;if(recovery.open)recovery.close();});
})(typeof window!=='undefined'?window:globalThis);
