const assert=require('node:assert/strict');
global.MF_SAFETY=require('../web/finance-safety.js');
const {create}=require('../web/session-client.js');

async function run(confirm){
 const calls=[];
 const user={id:'synthetic-owner',email:'test@example.invalid',email_confirmed_at:'2026-01-01'};
 const old='00000000-0000-0000-0000-000000000001';
 const client=create({base:'https://synthetic.supabase.co',key:'sb_publishable_synthetic_public_configuration',
  fetch:async(url,options)=>{
   const path=new URL(url).pathname.split('/').at(-1);
   if(path==='token')return Response.json({user,access_token:'new',refresh_token:'refresh'});
   if(path==='user')return Response.json(user);
   if(path==='current_access_active')return Response.json(true);
   if(path==='logout'){calls.push(options.headers.Authorization);return Response.json({});}
   if(path==='claim_application_session'){
    const {p_expected:expected}=JSON.parse(options.body);
    calls.push(expected);
    return Response.json(expected===old?{status:'active'}:{status:'occupied',previous:old});
   }
   throw Error('Unexpected request: '+path);
  }});
 const attempt=client.login(user.email,'synthetic',undefined,async()=>confirm);
 if(confirm){
  assert.equal((await attempt).user.id,user.id);
  assert.deepEqual(calls,[null,old]);
 }else{
  await assert.rejects(attempt,/Ingreso cancelado/);
  assert.deepEqual(calls,[null,'Bearer new']);
 }
}
(async()=>{
 await run(false);
 await run(true);
 console.log('PASS cancellation leaves old session in place; takeover confirms the exact old session');
})().catch(e=>{console.error(e);process.exitCode=1;});
