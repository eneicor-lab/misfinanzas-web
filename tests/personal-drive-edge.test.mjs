import assert from 'node:assert/strict';
const base='https://synthetic.supabase.co';
const endpoint=base+'/functions/v1/misfinanzas-personal-drive';
const owner='11111111-1111-4111-8111-111111111111';
const session='22222222-2222-4222-8222-222222222222';
const config={
 SUPABASE_URL:base,SUPABASE_ANON_KEY:'public-test',SUPABASE_SERVICE_ROLE_KEY:'service-test',
 MF_DRIVE_CLIENT_ID:'client-test',MF_DRIVE_CLIENT_SECRET:'secret-test',
 MF_DRIVE_ENCRYPTION_KEY:Buffer.alloc(32,42).toString('base64'),
};
let handler, pending, sealed, uploaded, receipt;
const snapshot={owner,revision:2,modules:{preferences:{example:true}}};
globalThis.Deno={serve:callback=>{handler=callback;},env:{get:name=>config[name]}};
await import('../supabase/functions/misfinanzas-personal-drive/index.mjs');
globalThis.fetch=async(url,options)=>{
 const path=new URL(url).pathname;
 if(path==='/auth/v1/user')return Response.json({id:owner});
 if(path.startsWith('/rest/')){
  const body=JSON.parse(options.body);
  switch(path.split('/').at(-1)){
  case 'begin_personal_drive': pending=body.p_state_digest;return Response.json(true);
  case 'consume_personal_drive': {
   const match=body.p_state_digest===pending;
   pending=null;return Response.json(match?{owner,session}:null);
  }
  case 'save_personal_drive':
   assert.equal(body.p_owner,owner);assert.equal(body.p_session,session);
   sealed=body.p_sealed_refresh;return Response.json(true);
  case 'current_access_active': return Response.json(true);
  case 'personal_drive_due_owners': return Response.json([owner]);
  case 'personal_backup_snapshot': return Response.json(receipt?null:snapshot);
  case 'personal_drive_credentials':
   assert.equal(body.p_owner,owner);return Response.json(sealed);
  case 'ack_personal_backup_revision':
   assert(uploaded);receipt={owner:body.p_owner,revision:body.p_revision,objectId:body.p_object_id,sha256:body.p_sha256};
   return Response.json(true);
  case 'latest_personal_drive_receipt': return Response.json(receipt);
  }
 }
 if(path==='/token'){
  if(options.body.get('grant_type')==='authorization_code'){
   return Response.json({refresh_token:'synthetic-refresh',scope:'https://www.googleapis.com/auth/drive.appdata'});
  }
  assert.equal(options.body.get('refresh_token'),'synthetic-refresh');
  return Response.json({access_token:'drive-test'});
 }
 if(path==='/upload/drive/v3/files'){
  const raw=Buffer.from(await options.body.arrayBuffer());
  const marker=Buffer.from('Content-Type: application/octet-stream\r\n\r\n');
  uploaded=raw.subarray(raw.indexOf(marker)+marker.length,raw.lastIndexOf(Buffer.from('\r\n--')));
  return Response.json({id:'object-test'});
 }
 if(path==='/drive/v3/files/object-test')return new Response(uploaded);
 throw Error('Unexpected test URL '+path);
};
const post=(action,token='caller-test')=>handler(new Request(endpoint,{method:'POST',headers:{authorization:'Bearer '+token},
 body:JSON.stringify({action,owner:'ignore-body-owner'})}));
assert.equal((await post('schedule')).status,403);
const connect=await post('connect');
assert.equal(connect.status,200);
const {url}=await connect.json();
const state=new URL(url).searchParams.get('state');
assert.match(state,/^[a-f0-9]{64}$/);
const callback=endpoint+'?code=synthetic-code&state='+state;
assert.equal((await handler(new Request(callback))).status,303);
assert.equal((await handler(new Request(callback))).status,403);
assert(!sealed.includes('synthetic-refresh'));
assert.deepEqual(await (await post('schedule','service-test')).json(),{verified:1,failed:0});
assert.deepEqual(await (await post('backup')).json(),{status:'unchanged'});
assert.deepEqual(await (await post('restore')).json(),{snapshot});
console.log('PASS private Drive Edge contract, one-time connection, scheduled backup and owner-only restore');
