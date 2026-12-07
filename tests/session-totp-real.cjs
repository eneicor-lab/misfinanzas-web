/* Auth and PostgREST are isolated services on this CI runner. */
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
global.MF_SAFETY=require('../web/finance-safety.js');
const {create}=require('../web/session-client.js');

function totp(secret){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 let pending=0,bits=0;
 const key=[];
 for(const letter of secret.toUpperCase().replace(/=+$/,'')){
  const value=alphabet.indexOf(letter);
  assert(value>=0,'Unexpected TOTP secret format');
  pending=(pending<<5)|value;bits+=5;
  if(bits>=8){bits-=8;key.push((pending>>bits)&255);}
 }
 const counter=Buffer.alloc(8);
 counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const hash=createHmac('sha1',Buffer.from(key)).update(counter).digest();
 const number=hash.readUInt32BE(hash.at(-1)&15)&0x7fffffff;
 return String(number%1000000).padStart(6,'0');
}

module.exports={totp};

if(require.main===module)(async()=>{
 let assurance,passwordToken;
 const api=create({
  base:'https://synthetic.supabase.co',
  key:'sb_publishable_synthetic_public_configuration',
  fetch:async(url,options)=>{
   const {pathname,search}=new URL(url);
   const auth=pathname.startsWith('/auth/v1/');
   assert(auth||pathname.startsWith('/rest/v1/'));
   const response=await fetch((auth?'http://127.0.0.1:9999':'http://127.0.0.1:3001')+pathname.slice(8)+search,options);
   if(pathname.endsWith('/token')&&response.ok)passwordToken=(await response.clone().json()).access_token;
   if(pathname.endsWith('/verify')&&response.ok){
    const result=await response.clone().json();
    assurance=JSON.parse(Buffer.from(result.access_token.split('.')[1],'base64url')).aal;
   }
   return response;
  }
 });
 const {owner}=await api.login('synthetic-ui@example.invalid','Synthetic+UI!123456');
 const factor=await api.prepareTotp();
 assert(factor.secret,'Isolated account should start without a verified factor');
 await api.verifyTotp(factor.id,totp(factor.secret));
 assert.equal(assurance,'aal2');
 assert.equal((await api.verifySession()).owner,owner);
 assert.deepEqual(await api.prepareTotp(),{id:factor.id,unverified:false});
 console.log('PASS isolated Supabase Auth TOTP enrollment promotes the original session to AAL2');
 if(process.env.MF_DEVICE_RELOGIN==='1'){
  await api.logout();
  await assert.rejects(api.login('synthetic-ui@example.invalid','Synthetic+UI!123456'),/segundo factor/);
  await new Promise(resolve=>setTimeout(resolve,31000-Date.now()%30000));
  const access=await api.login('synthetic-ui@example.invalid','Synthetic+UI!123456',async ({verify})=>{
   const headers={Authorization:'Bearer '+passwordToken,'Accept-Profile':'mf_next'};
   const gate=await fetch('http://127.0.0.1:3001/rpc/current_access_active',{headers});
   assert.equal(await gate.json(),false,'The password-only session must be denied');
   const book=await fetch('http://127.0.0.1:3001/rpc/get_module_state?p_module=book',{headers});
   assert.deepEqual(await book.json(),[]);
   await verify(totp(factor.secret));
  });
  assert.equal(access.owner,owner);
  assert.equal(assurance,'aal2');
  assert.equal((await api.verifySession()).owner,owner);
  console.log('PASS the enrolled owner cannot access the financial API with password only and can re-enter after TOTP');
 }

})().catch(error=>{console.error(error.message);process.exitCode=1;});
