/* One memory-only authenticated session for every application module. */
(function(root){'use strict';
 function create({base,key,fetch:request=root.fetch,onClose=()=>{},onReady=()=>{},onRefresh=()=>{}}){
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base))throw Error('Configuración de conexión inválida');
  if(!root.MF_SAFETY.publicKey(key))throw Error('La configuración requiere una clave pública');
  let current=null,epoch=0,refreshing=null;
  const recoveryRedirect=()=>'https://eneicor-lab.github.io/misfinanzas-web/web/index.html';
  const profile={'Accept-Profile':'mf_next','Content-Profile':'mf_next'};
  function session(){if(!current)throw Error('Inicia sesión');return {owner:base+':'+current.user.id,epoch,user:{id:current.user.id,email:current.user.email,name:String(current.user.user_metadata?.full_name||current.user.user_metadata?.name||'').slice(0,100),avatarColor:/^#[a-f0-9]{6}$/i.test(current.user.user_metadata?.avatar_color||'')?current.user.user_metadata.avatar_color:'#087f8c'}};}
  async function raw(path,{method='GET',body,token,headers={}}={}){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
   try{const response=await request(base+path,{method,headers:{apikey:key,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined,signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});
    const data=await response.json().catch(()=>null);if(!response.ok){const messages={
      invalid_credentials:'El correo o la contraseña no coinciden. Revisa ambos o elige Recuperar acceso.',
      email_not_confirmed:'El correo no está confirmado. Abre el enlace de confirmación antes de ingresar.',
      user_banned:'El acceso de esta cuenta está suspendido. Contacta al administrador de MisFinanzas.',
      over_request_rate_limit:'Hubo demasiados intentos. Espera un momento antes de reintentar.'
     };
     const e=Error(path.includes('/auth/v1/token')
      ? messages[data?.code]||(response.status>=500?'El servicio de autenticación no está disponible. Intenta de nuevo en unos minutos.':'No se pudo verificar el acceso. Revisa los datos o elige Recuperar acceso.')
      : data?.message||data?.error_description||'No se completó la solicitud. Intenta de nuevo.');e.status=response.status;e.code=data?.code;throw e;}return data;
   }catch(error){
    if(error.name==='AbortError')throw Error('El servidor tardó demasiado. Comprueba tu conexión y vuelve a intentar.');
    if(error instanceof TypeError)throw Error('No se pudo conectar con MisFinanzas. Comprueba tu conexión y vuelve a intentar.');
    throw error;
   }finally{clearTimeout(timer);}
  }
  function accept(d){if(!d?.access_token||!d.user?.id||!d.user.email_confirmed_at)throw Error('Se requiere una cuenta con correo verificado');return {access:d.access_token,refresh:d.refresh_token,user:d.user,expires:Date.now()+Math.max(0,Number(d.expires_in||3600))*1000};}
  async function login(email,password,confirmSecondFactor,confirmSessionChange){
   const started=++epoch;current=null;
   const data=await raw('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
   if(epoch!==started)throw Error('Acceso descartado: la sesión cambió');
   current=accept(data);
   try{
    const user=await raw('/auth/v1/user',{token:current.access});
    if(epoch!==started||user?.id!==current?.user.id)throw Error('La sesión cambió');
    const factor=(user.factors||[]).find(item=>item.factor_type==='totp'&&item.status==='verified');
    let recovering=false;
    if(!factor){
     const enabled=await raw('/rest/v1/rpc/current_access_active',{headers:profile,token:current.access});
     if(enabled===false)recovering=await raw('/rest/v1/rpc/emergency_recovery_pending',{headers:profile,token:current.access})===true;
    }
    if(factor||recovering){
     if(!confirmSecondFactor)throw Error('Se requiere verificar el segundo factor');
     await confirmSecondFactor({
      verify:factor?code=>verifyTotp(factor.id,code,true):null,
      recover:proof=>startEmergencyRecovery(proof,started),
     });
    }
    await claimSession(confirmSessionChange);
    await verifySession();
   }catch(error){
    if(epoch===started)await logout().catch(()=>{});
    throw error;
   }
   onReady(session());return session();
  }
  async function claimSession(confirmChange){
   const started=epoch,token=await access();
   const claim=previous=>raw('/rest/v1/rpc/claim_application_session',{method:'POST',
    headers:profile,token,body:{p_expected:previous}});
   let result;
   try{result=await claim(null);}
   catch(error){
    // During rollout the previous database may not expose the new RPC yet.
    if(error.status===404&&['PGRST202','42883'].includes(error.code))return;
    throw error;
   }
   if(epoch!==started)throw Error('La sesión cambió');
   if(result?.status==='occupied'){
    if(!confirmChange||!await confirmChange())throw Error('Ingreso cancelado. La sesión anterior sigue activa.');
    if(epoch!==started)throw Error('La sesión cambió');
    result=await claim(result.previous);
   }
   if(epoch!==started||result?.status!=='active')throw Error('La sesión anterior cambió. Inicia sesión de nuevo.');
  }
  async function startEmergencyRecovery(code,started){
   if(!/^[0-9a-f]{64}$/.test(code)||epoch!==started)throw Error('Revisa el código de recuperación');
   const token=current.access;
   const reset=await raw('/functions/v1/misfinanzas-emergency-recovery',{method:'POST',body:{code},token});
   if(reset?.ready!==true||epoch!==started)throw Error('La recuperación no se confirmó');
   const user=await raw('/auth/v1/user',{token});
   if(epoch!==started||user?.id!==current?.user.id)throw Error('La sesión cambió');
   for(const factor of user.factors||[]){
    if(factor.status==='unverified')await raw('/auth/v1/factors/'+encodeURIComponent(factor.id),{method:'DELETE',token});
   }
   if(epoch!==started)throw Error('La sesión cambió');
   const existing=(user.factors||[]).find(f=>f.factor_type==='totp'&&f.status==='verified');
   const factor=existing||await raw('/auth/v1/factors',{method:'POST',body:{factor_type:'totp'},token});
   if(epoch!==started||!factor?.id||!existing&&!factor.totp?.secret)throw Error('No se pudo configurar el factor de reemplazo');
   return {secret:factor.totp?.secret,verify:async value=>{
    await verifyTotp(factor.id,value,true);
    if(await authorized('/rest/v1/rpc/finish_emergency_recovery',{method:'POST',headers:profile,body:{}})!==true)
     throw Error('La recuperación no se completó');
   }};
  }
  async function access(){if(!current)throw Error('Inicia sesión');if(current.expires>Date.now()+60000)return current.access;
   if(!refreshing){const started=epoch,token=current.refresh;refreshing=(async()=>{try{const data=await raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:token}});if(epoch!==started)throw Error('La sesión cambió');current=accept(data);onRefresh();return current.access;}catch(e){if(epoch===started){current=null;epoch++;onClose();}throw e;}finally{refreshing=null;}})();}return refreshing;
  }
  async function authorized(path,options={}){const started=epoch,token=await access();if(path!=='/rest/v1/rpc/current_access_active'){const active=await raw('/rest/v1/rpc/current_access_active',{headers:profile,token});if(started!==epoch)throw Error('La sesión cambió');if(active!==true){current=null;epoch++;onClose();throw Object.assign(Error('Acceso no autorizado o suspendido'),{status:403});}}const data=await raw(path,{...options,token});if(started!==epoch)throw Error('Respuesta descartada: la sesión cambió');return data;}
  async function logout(){const old=current;current=null;epoch++;onClose();if(old?.access)await raw('/auth/v1/logout?scope=local',{method:'POST',token:old.access});}
  async function verifySession(){try{const user=await authorized('/auth/v1/user');if(!user?.email_confirmed_at||user.id!==current?.user.id)throw Object.assign(Error('La sesión ya no corresponde al titular'),{status:401});if(await authorized('/rest/v1/rpc/current_access_active',{headers:profile})!==true)throw Object.assign(Error('Acceso no autorizado o suspendido'),{status:403});return session();}catch(error){if([401,403,404].includes(error.status)){current=null;epoch++;onClose();}throw error;}}
  function biometricGrant(){if(!current?.refresh||!current.user.updated_at)throw Error('Inicia sesión con contraseña antes de activar la huella');return {refresh:current.refresh,stamp:current.user.updated_at,email:current.user.email,owner:base+':'+current.user.id};}
  async function resumeBiometric(grant){const started=++epoch;current=null;const data=await raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:grant.refresh}}),next=accept(data);if(started!==epoch)throw Error('La sesión cambió');if(!grant.owner||base+':'+next.user.id!==grant.owner||!grant.stamp||next.user.updated_at!==grant.stamp){await raw('/auth/v1/logout?scope=local',{method:'POST',token:next.access}).catch(()=>{});throw Error('El acceso con huella requiere tu contraseña vigente');}current=next;try{await claimSession();await verifySession();}catch(e){current=null;epoch++;throw e;}onReady(session());return session();}
  async function resumeTab(grant){
   const started=++epoch;current=null;
   const data=await raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:grant.refresh}});
   const next=accept(data);
   if(started!==epoch||base+':'+next.user.id!==grant.owner)throw Error('La sesión guardada no corresponde al titular');
   current=next;
   try{await claimSession();return await verifySession();}
   catch(error){if(epoch===started){current=null;epoch++;onClose();}throw error;}
  }
  const allowed=new Set(['book','catalogs','planning','reminders','preferences','notifications']);
  async function get(name){if(!allowed.has(name))throw Error('Módulo inválido');const rows=await authorized('/rest/v1/rpc/get_module_state?p_module='+encodeURIComponent(name),{headers:profile});if(!Array.isArray(rows)||rows.length>1)throw Error('Respuesta inválida');return rows[0]||null;}
  const contract=()=>authorized('/rest/v1/rpc/book_sync_contract',{headers:profile});
  async function put(name,revision,payload){if(!allowed.has(name))throw Error('Módulo inválido');const gate=await contract();if(gate?.version!==1||!gate.protected||!gate.enabled||!gate.authorized)throw Error('La sincronización no está habilitada para esta cuenta');return authorized('/rest/v1/rpc/put_module_state',{method:'POST',headers:profile,body:{p_module:name,p_expected_revision:revision,p_payload:payload}});}
  const releaseStatus=()=>authorized('/rest/v1/rpc/release_status',{headers:profile});
  async function release(action,payload={}){if(action!=='status')throw Error('La transición histórica está deshabilitada. La liberación no elimina datos.');return authorized('/functions/v1/misfinanzas-release',{method:'POST',body:{action,payload}});}
  async function registerFinal(){throw Error('El alta de usuarios requiere invitación privada.');}
  async function verifyFinal(email,password){const original=session();if(!email||!password)throw Error('Introduce las credenciales definitivas para verificar el acceso');const d=accept(await raw('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}));if(epoch!==original.epoch)throw Error('La sesión cambió');if(d.user.email.toLowerCase()!==email.toLowerCase())throw Error('Usa la cuenta definitiva reservada');if(d.user.id===current.user.id){const receipt=await releaseStatus();if(receipt.phase!=='cleaned'||receipt.final_owner!==d.user.id)throw Error('Usa la cuenta definitiva reservada');}return d.access;}
  const revokeFinal=token=>raw('/auth/v1/logout?scope=local',{method:'POST',token}).catch(()=>{});
  async function recoverPassword(fragment,password){if(!root.MF_SAFETY.strongPassword(password))throw Error('Usa al menos 12 caracteres con mayúsculas, minúsculas, números y símbolos');const params=new URLSearchParams(fragment.replace(/^#/,''));if(params.get('type')!=='recovery'||!params.get('access_token'))throw Error('El enlace de recuperación no es válido');const token=params.get('access_token');const user=await raw('/auth/v1/user',{token});if(!user?.id||!user.email_confirmed_at)throw Error('La cuenta debe estar verificada');await raw('/auth/v1/user',{method:'PUT',body:{password},token});await revokeFinal(token);}
  async function acceptInvitation(fragment,password){
   if(!root.MF_SAFETY.strongPassword(password))throw Error('Usa al menos 12 caracteres con mayúsculas, minúsculas, números y símbolos');
   const params=new URLSearchParams(fragment.replace(/^#/,''));
   const token=params.get('access_token');
   if(params.get('type')!=='invite'||!token)throw Error('La invitación no es válida');
   const user=await raw('/auth/v1/user',{token});
   if(!user?.id||!user.email_confirmed_at)throw Error('La invitación requiere un correo verificado');
   await raw('/auth/v1/user',{method:'PUT',body:{password},token});
   const accepted=await raw('/rest/v1/rpc/accept_my_private_invitation',{method:'POST',body:{},headers:profile,token});
   if(accepted!==true)throw Error('La invitación no está disponible');
   await revokeFinal(token);
   return user.email;
  }
  async function updateProfile(name,avatarColor){if(typeof name!=='string'||name.trim().length<2||name.length>100||!/^#[a-f0-9]{6}$/i.test(avatarColor))throw Error('Revisa tu nombre y avatar');const user=await authorized('/auth/v1/user',{method:'PUT',body:{data:{full_name:name.trim(),avatar_color:avatarColor}}});if(user?.id!==current?.user.id)throw Error('El perfil no corresponde a esta sesión');current.user=user;onRefresh();return session();}
  async function totpFactors(){
   const user=await authorized('/auth/v1/user');
   if(user?.id!==current?.user.id)throw Error('La sesión cambió');
   return (user.factors||[]).filter(f=>f.factor_type==='totp');
  }
  async function prepareTotp(){
   const factors=await totpFactors();
   const existing=factors.find(f=>f.status==='verified')||factors.find(f=>f.status==='unverified');
   if(existing)return {id:existing.id,unverified:existing.status==='unverified'};
   const enrollment=await authorized('/auth/v1/factors',{method:'POST',body:{factor_type:'totp'}});
   if(!enrollment?.id||!enrollment.totp?.secret)throw Error('No se pudo configurar el segundo factor');
   return {id:enrollment.id,secret:enrollment.totp.secret};
  }
  async function verifyTotp(id,code,pendingLogin=false){
   if(!/^[0-9]{6}$/.test(code))throw Error('Introduce los seis dígitos de tu aplicación de autenticación');
   const started=epoch,owner=session().user.id,path='/auth/v1/factors/'+encodeURIComponent(id);
   const post=(suffix,body)=>pendingLogin?
    raw(path+suffix,{method:'POST',body,token:current.access}):
    authorized(path+suffix,{method:'POST',body});
   const challenge=await post('/challenge',{});
   if(!challenge?.id||epoch!==started)throw Error('No se pudo verificar el segundo factor');
   const result=await post('/verify',{challenge_id:challenge.id,code});
   if(epoch!==started)throw Error('La sesión cambió');
   const next=accept(result.user?result:{...result,user:current.user});
   if(epoch!==started||next.user.id!==owner||!next.refresh)throw Error('La sesión cambió');
   current=next;
   if(!pendingLogin)onRefresh();
  }
  async function cancelTotpEnrollment(id){
   const factor=(await totpFactors()).find(f=>f.id===id&&f.status==='unverified');
   if(factor)await authorized('/auth/v1/factors/'+encodeURIComponent(id),{method:'DELETE'});
  }
  return Object.freeze({
   issueEmergencyRecovery:code=>authorized('/rest/v1/rpc/issue_emergency_recovery',{method:'POST',headers:profile,body:{p_code:code}}),
   bindPersonalDevice:(credential,label=null,platform=null)=>authorized('/rest/v1/rpc/bind_personal_device',{
    method:'POST',headers:profile,body:{p_credential:credential,p_label:label,p_platform:platform}
   }),
   listPersonalDevices:()=>authorized('/rest/v1/rpc/list_personal_devices',{headers:profile}),
   revokePersonalDevice:id=>authorized('/rest/v1/rpc/revoke_personal_device',{
    method:'POST',headers:profile,body:{p_device:id}
   }),
   personalDrive:action=>authorized('/functions/v1/misfinanzas-personal-drive',{method:'POST',body:{action}}),
   prepareTotp,verifyTotp:(id,code)=>verifyTotp(id,code),cancelTotpEnrollment,acceptInvitation,
   sendPrivateInvitation:email=>authorized('/functions/v1/misfinanzas-invite',{method:'POST',body:{email}}),
   adminTestStatus:()=>authorized('/rest/v1/rpc/admin_test_status',{headers:profile}),
   adminSetTestActive:active=>authorized('/rest/v1/rpc/admin_set_test_active',{
    method:'POST',headers:profile,body:{p_active:active}
   }),
   personalSessionInventory:()=>authorized('/rest/v1/rpc/personal_session_inventory',{headers:profile}),labelCurrentSession:(label,platform)=>authorized('/rest/v1/rpc/label_current_session',{method:'POST',headers:profile,body:{p_label:label,p_platform:platform}}),revokePersonalSession:sessionId=>authorized('/rest/v1/rpc/revoke_personal_session',{method:'POST',headers:profile,body:{p_session:sessionId}}),personalBackupStatus:()=>authorized('/rest/v1/rpc/personal_backup_status',{headers:profile}),privateAccessActive:()=>authorized('/rest/v1/rpc/current_access_active',{headers:profile}),recordPersonalActivity:()=>authorized('/rest/v1/rpc/record_personal_activity',{method:'POST',headers:profile,body:{}}),getPersonalOnboarding:()=>authorized('/rest/v1/rpc/get_personal_onboarding',{headers:profile}),savePersonalOnboarding:(revision,steps,finish=false)=>authorized('/rest/v1/rpc/save_personal_onboarding',{method:'POST',headers:profile,body:{p_revision:revision,p_steps:steps,p_finish:finish}}),isPlatformAdmin:()=>authorized('/rest/v1/rpc/is_platform_admin',{headers:profile}),adminAccessStatus:(owner,active)=>authorized('/rest/v1/rpc/admin_access_status',{method:'POST',headers:profile,body:{p_owner:owner,p_active:active}}),nativeNotificationRegister:(device,token,enabled)=>authorized('/rest/v1/rpc/native_notification_register',{method:'POST',headers:profile,body:{p_device:device,p_token:token,p_enabled:enabled}}),operationsContract:()=>authorized('/rest/v1/rpc/operations_contract',{headers:profile}),session,login,biometricGrant,resumeBiometric,resumeTab,logout,verifySession,updateProfile,get,put,contract,release,releaseStatus,registerFinal,verifyFinal,revokeFinal,recoverPassword,recover:email=>raw('/auth/v1/recover?redirect_to='+encodeURIComponent(recoveryRedirect()),{method:'POST',body:{email}}),ensureOwner:async()=>session()});
 }
 const api={create};root.MF_SESSION_CLIENT=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

