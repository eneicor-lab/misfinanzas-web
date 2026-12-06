const assert = require('node:assert/strict');
global.MF_SAFETY = require('../web/finance-safety.js');
const {create} = require('../web/session-client.js');

(async () => {
 const user = {id:'synthetic-owner', email:'test@example.invalid', email_confirmed_at:'2026-01-01'};
 let factors = [];
 let adminToken;
 const client = create({
  base:'https://synthetic.supabase.co',
  key:'sb_publishable_synthetic_public_configuration',
  fetch:async (url, options) => {
   const {pathname} = new URL(url);
   const body = options.body && JSON.parse(options.body);
   if(pathname==='/auth/v1/token')return Response.json({user, access_token:'password', refresh_token:'first'});
   if(pathname==='/auth/v1/user')return Response.json({...user,factors});
   if(pathname.endsWith('/current_access_active'))return Response.json(true);
   if(pathname==='/auth/v1/factors'){
    assert.deepEqual(body,{factor_type:'totp'});
    factors=[{id:'factor',factor_type:'totp',status:'unverified'}];
    return Response.json({id:'factor',totp:{secret:'SYNTHETIC'}});
   }
   if(pathname.endsWith('/challenge'))return Response.json({id:'challenge'});
   if(pathname.endsWith('/verify')){
    assert.equal(body.challenge_id,'challenge');
    if(body.code!=='123456')return Response.json({message:'Código incorrecto'},{status:422});
    factors[0].status='verified';
    return Response.json({access_token:'second-factor',refresh_token:'upgraded'});
   }
   if(pathname.endsWith('/admin_test_status')){
    adminToken=options.headers.Authorization;
    return Response.json({configured:false});
   }
   throw Error('Unexpected request '+pathname);
  }
 });
 await client.login(user.email,'synthetic-password');
 assert.deepEqual(await client.prepareTotp(),{id:'factor',secret:'SYNTHETIC'});
 assert.deepEqual(await client.prepareTotp(),{id:'factor',unverified:true});
 await assert.rejects(client.verifyTotp('factor','012345'),/Código incorrecto/);
 await client.adminTestStatus();
 assert.equal(adminToken,'Bearer password');
 await client.verifyTotp('factor','123456');
 assert.deepEqual(await client.prepareTotp(),{id:'factor',unverified:false});
 await client.adminTestStatus();
 assert.equal(adminToken,'Bearer second-factor');
 console.log('PASS TOTP enrollment and step-up retain the original identity');
})().catch(error=>{console.error(error);process.exitCode=1;});
