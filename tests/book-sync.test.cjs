const assert=require('assert'),{Sync,Conflict,META,BACKUP}=require('../web/book-sync.js'),{E,book,fresh,next}=require('./make-book-fixture.cjs'),U=require('../web/unified-ledger.js');
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}};
function setup(){const storage=memory();storage.setItem(U.KEY,JSON.stringify({format:1,revision:1,state:book}));const store=new U.Store({storage,engine:E,locks:{request:async(k,o,fn)=>fn()}});let c={owner:'synthetic-owner',epoch:1};const transport={contract:async()=>({version:1,protected:true,enabled:true,authorized:true}),put:async()=>1,get:async()=>({revision:1,payload:next})};const sync=new Sync({store,storage,engine:E,transport,session:()=>c,allowWrites:true});return {storage,store,transport,sync,change:()=>c={...c,epoch:c.epoch+1}}}
(async()=>{let count=0;async function test(name,fn){await fn();count++;console.log('PASS '+name)}
 await test('book writes disabled by default and by server contract',async()=>{const x=setup();x.sync.allowWrites=false;await assert.rejects(x.sync.push(),/bloqueadas/);x.sync.allowWrites=true;x.transport.contract=async()=>({version:1,protected:true,enabled:false,authorized:true});await assert.rejects(x.sync.push(),/Servidor no habilitado/)});
 await test('successful push acknowledges exact remote revision',async()=>{const x=setup();let received;x.transport.put=async(m,r,p)=>{received={m,r,p};return 1};assert.equal((await x.sync.push()).revision,1);assert.equal(received.m,'book');assert.equal(received.r,0);assert.equal(received.p.bank.events.length,book.bank.events.length)});
 await test('remote CAS conflict preserves local book',async()=>{const x=setup(),before=x.storage.getItem(U.KEY);x.transport.put=async()=>{throw {code:'40001'}};await assert.rejects(x.sync.push(),Conflict);assert.equal(x.storage.getItem(U.KEY),before);assert.equal(x.storage.getItem(META),null)});
 await test('lost acknowledgement is recovered without a second committed write',async()=>{
  const x=setup();
  x.transport.put=async()=>{throw {code:'PT409',status:409}};
  x.transport.get=async()=>({revision:1,payload:book});
  assert.equal((await x.sync.push()).revision,1);
  assert.equal(x.sync.metadata(x.sync.context()).revision,1);
 });
 await test('database property order does not block login book pull or permit history edits',async()=>{
  const x=setup(),operations=require('../web/operations.js');
  const original=structuredClone(book);
  original.bank.workspace=operations.fresh();
  original.bank.workspace.audit.push({id:'original',request:{values:[1,2],note:'preserved'}});
  x.storage.setItem(U.KEY,JSON.stringify({format:1,revision:1,state:original}));
  const remote=structuredClone(original);
  remote.bank.workspace.audit[0]={request:{note:'preserved',values:[1,2]},id:'original'};
  remote.bank.workspace.audit.push({id:'new'});
  x.transport.get=async()=>({revision:2,payload:remote});
  assert.equal((await x.sync.pull({replaceLocal:true})).state,'synced');
  assert.equal(x.store.read().state.bank.workspace.audit.length,2);
  const changed=structuredClone(remote);
  changed.bank.workspace.audit[0].request.values.reverse();
  x.transport.get=async()=>({revision:3,payload:changed});
  await assert.rejects(x.sync.pull({replaceLocal:true}),/no se reescriben/);
  assert.deepEqual(x.store.read().state.bank.workspace.audit[0].request.values,[1,2]);
 });
 await test('different pull requires explicit recovery and preserves prior bytes',async()=>{const x=setup(),before=x.storage.getItem(U.KEY);await assert.rejects(x.sync.pull(),Conflict);assert.equal(x.storage.getItem(U.KEY),before);await x.sync.pull({replaceLocal:true});assert.equal(x.store.read().state.bank.events.length,next.bank.events.length);assert.deepEqual(JSON.parse(x.storage.getItem(BACKUP)).state,JSON.parse(before).state)});
 await test('late response after logout cannot overwrite the book',async()=>{const x=setup();x.transport.get=async()=>{x.change();return {revision:1,payload:next}};await assert.rejects(x.sync.pull({replaceLocal:true}),/sesión cambió/);assert.equal(x.store.read().revision,1)});
 await test('a local edit while fetching is preserved',async()=>{const x=setup();x.transport.get=async()=>{await x.store.transact(x.store.read(),()=>fresh);return {revision:1,payload:next}};await assert.rejects(x.sync.pull({replaceLocal:true}),/cambió/);assert.deepEqual(x.store.read().state,fresh)});
 await test('invalid remote journal and stale remote revision are rejected',async()=>{const x=setup(),bad=JSON.parse(JSON.stringify(next));bad.debt.accounts[0].balance++;x.transport.get=async()=>({revision:1,payload:bad});await assert.rejects(x.sync.pull({replaceLocal:true}));x.storage.setItem(META,JSON.stringify({'synthetic-owner':{revision:5}}));x.transport.get=async()=>({revision:4,payload:book});await assert.rejects(x.sync.pull(),/anterior/)});
 console.log('Book sync: '+count+' passed');
})().catch(e=>{console.error(e);process.exitCode=1});
