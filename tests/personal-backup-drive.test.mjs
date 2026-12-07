import assert from 'node:assert/strict';
import {backupIfChanged, personalDrive, readVerifiedBackup, writeVerifiedBackup} from '../supabase/functions/_shared/personal-backup.mjs';

const owner = '11111111-1111-4111-8111-111111111111';
const revision = 7;
const snapshot = {owner, revision, modules:{preferences:{note:'Información sintética'}}};
const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
let stored;
let readBack = false;
const storage = {
  async upload(bytes){stored=bytes.slice();return 'test-object';},
  async download(id){assert.equal(id,'test-object');readBack=true;return stored.slice();},
};
let confirmations = 0;
const acknowledge = async receipt => {
  assert(readBack);
  assert.equal(receipt.revision, revision);
  confirmations++;
  return true;
};
const receipt = await writeVerifiedBackup({owner, revision, snapshot, key, storage, acknowledge});
assert.deepEqual(await readVerifiedBackup({owner, receipt, key, storage}), snapshot);
assert(!new TextDecoder().decode(stored).includes('Información sintética'));
await assert.rejects(readVerifiedBackup({owner:'22222222-2222-4222-8222-222222222222',receipt,key,storage}), /receipt/);
await assert.rejects(readVerifiedBackup({owner,receipt:{...receipt,revision:8},key,storage}));
const damaged = {...storage,async download(){const bytes=stored.slice();bytes[14]^=1;return bytes;}};
await assert.rejects(writeVerifiedBackup({owner,revision,snapshot,key,storage:damaged,acknowledge}), /digest/);
assert.equal(confirmations,1);
const drive = personalDrive('synthetic',async (url, options)=>{
  assert.equal(options.headers.Authorization, 'Bearer synthetic');
  if (options.method==='POST'){
    assert.match(url,/uploadType=multipart/);
    assert.match(await options.body.text(),/"parents":\["appDataFolder"\]/);
    return Response.json({id:'test-object'});
  }
  assert.match(url,/test-object\?alt=media$/);
  return new Response(stored);
});
assert.equal(await drive.upload(stored),'test-object');
assert.deepEqual(await drive.download('test-object'),stored);
console.log('PASS encrypted Drive backup, verified readback, owner/revision binding and rejection of damaged content');

assert.deepEqual(await backupIfChanged({owner,loadPending:async requestedOwner=>{
  assert.equal(requestedOwner,owner);
  return null;
},key,storage:undefined,acknowledge}),{status:'unchanged'});
assert.equal(confirmations,1);
