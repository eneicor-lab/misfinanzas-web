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
 let assurance;
 const api=create({
  base:'https://synthetic.supabase.co',
  key:'sb_publishable_synthetic_public_configuration',
  fetch:async(url,options)=>{
   const {pathname,search}=new URL(url);
   const auth=pathname.startsWith('/auth/v1/');
   assert(auth||pathname.startsWith('/rest/v1/'));
   const response=await fetch((auth?'http://127.0.0.1:9999':'http://127.0.0.1:3001')+pathname.slice(8)+search,options);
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
})().catch(error=>{console.error(error.message);process.exitCode=1;});
