import {backupIfChanged,personalDrive,readVerifiedBackup} from '../_shared/personal-backup.mjs';

const web = 'https://eneicor-lab.github.io/misfinanzas-web/web/index.html';
const origin = new URL(web).origin;
const scope = 'https://www.googleapis.com/auth/drive.appdata';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const responseHeaders = {'Access-Control-Allow-Headers':'authorization, apikey, content-type',
 'Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const hex = bytes => Array.from(bytes, byte=>byte.toString(16).padStart(2,'0')).join('');
const bytes = value => Uint8Array.from(atob(value), char=>char.charCodeAt(0));
const b64 = value => btoa(Array.from(value,char=>String.fromCharCode(char)).join(''));
const hash = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));

async function ownerKey(root, owner, purpose) {
 const material=bytes(root);
 if(material.length!==32)throw Error('Invalid encryption configuration');
 const base=await crypto.subtle.importKey('raw',material,'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(owner),info:encoder.encode(purpose)},
  base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

Deno.serve(async request=>{
 const callerOrigin=request.headers.get('origin');
 const headers={...responseHeaders,'Access-Control-Allow-Origin':
  callerOrigin==='https://appassets.androidplatform.net'?callerOrigin:origin,'Vary':'Origin'};
 const result=(status,body)=>Response.json(body,{status,headers});
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 const env=Deno.env;
 const base=env.get('SUPABASE_URL'),anon=env.get('SUPABASE_ANON_KEY'),service=env.get('SUPABASE_SERVICE_ROLE_KEY');
 const clientId=env.get('MF_DRIVE_CLIENT_ID'),secret=env.get('MF_DRIVE_CLIENT_SECRET'),root=env.get('MF_DRIVE_ENCRYPTION_KEY');
 if(!base||!anon||!service||!clientId||!secret||!root)return result(503,{message:'Drive personal no está configurado'});
 const callback=base+'/functions/v1/misfinanzas-personal-drive';
 const rpc=async(name,body,authorization='Bearer '+service,key=service)=>{
  const response=await fetch(base+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',
   headers:{authorization,apikey:key,'Content-Type':'application/json','Content-Profile':'mf_next'},body:JSON.stringify(body)});
  if(!response.ok)throw Error('No se pudo validar la operación de Drive');
  return response.json();
 };
 const token=async params=>{
  const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',
   body:new URLSearchParams({client_id:clientId,client_secret:secret,...params})});
  if(!response.ok)throw Error('Google no confirmó la autorización');
  return response.json();
 };
 async function openStorage(owner){
  const sealed=await rpc('personal_drive_credentials',{p_owner:owner});
  if(typeof sealed!=='string')throw Error('Conecta Drive antes de respaldar');
  const [iv,ciphertext]=sealed.split('.').map(bytes);
  const tokenKey=await ownerKey(root,owner,'MisFinanzas Drive OAuth token v1');
  const refresh=decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},tokenKey,ciphertext));
  const grant=await token({grant_type:'refresh_token',refresh_token:refresh});
  if(typeof grant.access_token!=='string')throw Error('Drive no confirmó el acceso');
  const key=await ownerKey(root,owner,'MisFinanzas Drive snapshot v1'),storage=personalDrive(grant.access_token);
  return {key,storage};
 }
 async function write(owner,snapshot,key,storage){
  return backupIfChanged({owner,loadPending:async()=>snapshot,key,storage,
   acknowledge:receipt=>rpc('ack_personal_backup_revision',{p_owner:owner,p_revision:receipt.revision,
    p_object_id:receipt.objectId,p_sha256:receipt.sha256})});
 }
 try{
  if(request.method==='GET'){
   const query=new URL(request.url).searchParams,state=query.get('state'),code=query.get('code');
   if(!state||!/^[a-f0-9]{64}$/.test(state)||!code)return result(400,{message:'Conexión de Drive incompleta'});
   const pending=await rpc('consume_personal_drive',{p_state_digest:await hash(state)});
   if(!pending?.owner||!pending.session)return result(403,{message:'La autorización expiró o ya se utilizó'});
   const grant=await token({grant_type:'authorization_code',redirect_uri:callback,code});
   if(typeof grant.refresh_token!=='string'||!grant.scope?.split(' ').includes(scope))throw Error('Google no concedió el permiso requerido');
   const key=await ownerKey(root,pending.owner,'MisFinanzas Drive OAuth token v1');
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(grant.refresh_token));
   if(await rpc('save_personal_drive',{p_owner:pending.owner,p_session:pending.session,p_sealed_refresh:b64(iv)+'.'+b64(new Uint8Array(encrypted))})!==true)
    throw Error('La sesión para conectar Drive ya no está activa');
   return new Response(null,{status:303,headers:{...headers,Location:web+'#drive-connected'}});
  }
  if(request.method!=='POST')return result(405,{message:'Método no permitido'});
  const authorization=request.headers.get('authorization');
  if(!authorization?.startsWith('Bearer '))return result(401,{message:'Inicia sesión'});
  const action=(await request.json().catch(()=>null))?.action;
  if(action==='schedule'){
   if(authorization!=='Bearer '+service)return result(403,{message:'Tarea no autorizada'});
   const due=await rpc('personal_drive_due_owners',{});
   let verified=0,failed=0;
   for(const owner of due){
    try{
     const snapshot=await rpc('personal_backup_snapshot',{p_owner:owner});
     if(snapshot===null)continue;
     const {key,storage}=await openStorage(owner);
     await write(owner,snapshot,key,storage);
     verified++;
    }catch{failed++;}
   }
   return result(failed?502:200,{verified,failed});
  }
  if(action==='connect'){
   const state=hex(crypto.getRandomValues(new Uint8Array(32)));
   if(await rpc('begin_personal_drive',{p_state_digest:await hash(state)},authorization,anon)!==true)
    return result(403,{message:'Verifica el segundo factor para conectar Drive'});
   const url='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
    client_id:clientId,redirect_uri:callback,response_type:'code',scope,access_type:'offline',prompt:'consent',state,
   });
   return result(200,{url});
  }
  if(action!=='backup'&&action!=='restore')return result(400,{message:'Operación no válida'});
  if(await rpc('current_access_active',{},authorization,anon)!==true)return result(403,{message:'Sesión no autorizada'});
  const identity=await fetch(base+'/auth/v1/user',{headers:{authorization,apikey:anon},redirect:'error'});
  if(!identity.ok)return result(403,{message:'Sesión no autorizada'});
  const {id:owner}=await identity.json();
  const snapshot=action==='backup'?await rpc('personal_backup_snapshot',{p_owner:owner}):null;
  if(action==='backup'&&snapshot===null)return result(200,{status:'unchanged'});
  const receipt=action==='restore'?await rpc('latest_personal_drive_receipt',{},authorization,anon):null;
  if(action==='restore'&&!receipt)return result(404,{message:'No existe un respaldo verificado para esta cuenta'});
  const {key,storage}=await openStorage(owner);
  if(action==='restore'){
   const recovered=await readVerifiedBackup({owner,receipt,key,storage});
   if(await rpc('current_access_active',{},authorization,anon)!==true)return result(403,{message:'Sesión no autorizada'});
   return result(200,{snapshot:recovered});
  }
  const outcome=await write(owner,snapshot,key,storage);
  return result(200,{status:outcome.status});
 }catch{
  return result(502,{message:'No se confirmó la operación de Drive. Puedes reintentar desde Respaldos.'});
 }
});
