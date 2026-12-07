/* Uses only ephemeral Auth and PostgREST on the workflow runner. */
const assert=require('node:assert/strict');
const {createHmac,randomBytes}=require('node:crypto');
const {totp}=require('./session-totp-real.cjs');
const {create}=require('../web/session-client.js');
global.MF_SAFETY=require('../web/finance-safety.js');

(async()=>{
 const loopback=global.fetch,base='https://synthetic.supabase.co';
 const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const jwt=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'service_role',exp:Math.floor(Date.now()/1000)+300});
 const service=jwt+'.'+createHmac('sha256',process.env.GOTRUE_JWT_SECRET).update(jwt).digest('base64url');
 const key='sb_publishable_synthetic_public_configuration';
 let handler, passwordToken;
 global.Deno={serve:fn=>{handler=fn;},env:{get:name=>({
  SUPABASE_URL:base,SUPABASE_ANON_KEY:key,SUPABASE_SERVICE_ROLE_KEY:service,
 })[name]}};
 require('../supabase/functions/misfinanzas-emergency-recovery/index.ts');
 const transport=async(url,options)=>{
  const {origin,pathname,search}=new URL(url);
  assert.equal(origin,base);
  if(pathname==='/functions/v1/misfinanzas-emergency-recovery')return handler(new Request(url,options));
  const auth=pathname.startsWith('/auth/v1/');
  assert(auth||pathname.startsWith('/rest/v1/'));
  const response=await loopback((auth?'http://127.0.0.1:9999':'http://127.0.0.1:3001')+pathname.slice(8)+search,options);
  if(pathname==='/auth/v1/token'&&response.ok)passwordToken=(await response.clone().json()).access_token;
  return response;
 };
 global.fetch=transport;
 const api=create({base,key,fetch:transport});
 const email='synthetic-ui@example.invalid',password='Synthetic+UI!123456';
 const initial=await api.login(email,password);
 const factor=await api.prepareTotp();
 await api.verifyTotp(factor.id,totp(factor.secret));
 const code=randomBytes(32).toString('hex');
 assert.equal(await api.issueEmergencyRecovery(code),true);
 await api.logout();
 await assert.rejects(api.login(email,password,async ({recover})=>{
  await recover(code);
  throw Error('synthetic cancellation');
 }),/synthetic cancellation/);
 const recovered=await api.login(email,password,async ({recover,verify})=>{
  assert.equal(verify,null,'Lost-factor login resumes through the emergency code');
  await assert.rejects(recover(randomBytes(32).toString('hex')),error=>error.status===403);
  const replacement=await recover(code);
  assert.notEqual(replacement.secret,factor.secret);
  const denied=await loopback('http://127.0.0.1:3001/rpc/current_access_active',{
   headers:{Authorization:'Bearer '+passwordToken,'Accept-Profile':'mf_next'},
  });
  assert.equal(await denied.json(),false,'Recovery proof cannot grant financial access');
  await replacement.verify(totp(replacement.secret));
 });
 assert.equal(recovered.owner,initial.owner);
 assert.equal((await api.verifySession()).owner,initial.owner);
 await api.logout();
 await assert.rejects(api.login(email,password,async ({recover})=>{await recover(code);}),error=>error.status===403);
 console.log('PASS real Auth emergency recovery replaces lost TOTP, denies AAL1 data access and resumes after cancellation and consumes the code');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
