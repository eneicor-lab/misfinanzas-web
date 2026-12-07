/* Exercises the invitation function only against ephemeral Auth, SMTP and PostgREST. */
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {totp}=require('./session-totp-real.cjs');
const {create}=require('../web/session-client.js');
global.MF_SAFETY=require('../web/finance-safety.js');

(async()=>{
 const loopbackFetch=global.fetch;
 const base='https://synthetic.supabase.co';
 let handler;
 const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const jwt=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'service_role',exp:Math.floor(Date.now()/1000)+300});
 const service=jwt+'.'+createHmac('sha256',process.env.GOTRUE_JWT_SECRET).update(jwt).digest('base64url');
 global.Deno={serve:fn=>{handler=fn;},env:{get:key=>({
  SUPABASE_URL:base,SUPABASE_SERVICE_ROLE_KEY:service,
  SUPABASE_ANON_KEY:'sb_publishable_synthetic_public_configuration'
 })[key]}};
 require('../supabase/functions/misfinanzas-invite/index.ts');
 let access;
 const fetch=async(url,options)=>{
  const {pathname,search}=new URL(url);
  assert.equal(new URL(url).origin,base);
  if(pathname==='/functions/v1/misfinanzas-invite')return handler(new Request(url,options));
  const auth=pathname.startsWith('/auth/v1/');
  assert(auth||pathname.startsWith('/rest/v1/'));
  const response=await loopbackFetch((auth?'http://127.0.0.1:9999':'http://127.0.0.1:3001')+pathname.slice(8)+search,options);
  if(pathname.endsWith('/verify')&&response.ok)access=(await response.clone().json()).access_token;
  return response;
 };
 global.fetch=fetch;
 const api=create({base,key:'sb_publishable_synthetic_public_configuration',fetch});
 const email='synthetic-invited@example.invalid';
 await api.login('synthetic-ui@example.invalid','Synthetic+UI!123456');
 await assert.rejects(api.sendPrivateInvitation(email),{status:403});
 const factor=await api.prepareTotp();
 await api.verifyTotp(factor.id,totp(factor.secret));
 assert(access,'AAL2 session was not issued');
 assert.deepEqual(await api.sendPrivateInvitation(email),{sent:true});
 const inbox=await (await loopbackFetch('http://127.0.0.1:8025/api/v1/messages')).json();
 const mail=inbox.messages.find(message=>message.To.some(recipient=>recipient.Address===email));
 assert(mail,'No invitation arrived at the isolated SMTP inbox');
 const message=await (await loopbackFetch('http://127.0.0.1:8025/api/v1/message/'+mail.ID)).json();
 const link=(message.HTML+' '+message.Text).replaceAll('&amp;','&').match(/http:\/\/127\.0\.0\.1:9999\/verify\?[^\s<>"']+/);
 assert(link,'The invitation lacks a confirmation link');
 const verify=await loopbackFetch(link[0],{redirect:'manual'});
 const redirect=verify.headers.get('location');
 assert(redirect,'Auth did not redirect the invitee');
 const fragment=new URL(redirect).hash;
 assert.equal(new URLSearchParams(fragment.slice(1)).get('type'),'invite');
 const invited=create({base,key:'sb_publishable_synthetic_public_configuration',fetch});
 const password='Synthetic+Invited!123456';
 assert.equal(await invited.acceptInvitation(fragment,password),email);
 const admin=api.session().owner;
 assert.notEqual((await invited.login(email,password)).owner,admin);
 assert.equal(await invited.get('preferences'),null);
 console.log('PASS real Auth, captured SMTP and PostgREST: AAL1 denied, AAL2 invitation sent, invitee confirmed and enrolled');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
