/* Explicit synchronization of the validated canonical book; no background financial writes. */
(function(root){'use strict';
 const META='misfinanzas_book_sync_v1',BACKUP='misfinanzas_book_before_pull_v1';
 const stable=x=>JSON.stringify(x,function(k,v){return v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v});
 class Conflict extends Error{constructor(){super('Conflicto de libro: conserva ambas versiones antes de resolver');this.name='BookSyncConflict'}}
 class Sync{
  constructor({store,storage,engine,transport,session,allowWrites=false}){Object.assign(this,{store,storage,engine,transport,session,allowWrites});this.busy=false}
  context(){const c=this.session();if(!c||typeof c.owner!=='string'||!c.owner||typeof c.epoch!=='number')throw Error('Se requiere sesión verificada');return {...c}}
  same(c){const now=this.context();if(now.owner!==c.owner||now.epoch!==c.epoch)throw Error('Respuesta descartada: la sesión cambió')}
  metadata(c){const m=JSON.parse(this.storage.getItem(META)||'{}'),v=m[c.owner];if(v===undefined)return {revision:0};if(!Number.isSafeInteger(v.revision)||v.revision<0)throw Error('Revisión de sincronización inválida');return v}
  save(c,revision){this.same(c);const m=JSON.parse(this.storage.getItem(META)||'{}');m[c.owner]={revision};this.storage.setItem(META,JSON.stringify(m))}
  checked(s){this.engine.check(s);const bytes=new TextEncoder().encode(JSON.stringify(s)).length;if(bytes>4194304)throw Error('Libro excede el límite');JSON.stringify(s,(k,v)=>{if(/^(?:password|access_token|refresh_token|service_role|secret)$/i.test(k))throw Error('Credenciales excluidas del libro');return v});return s}
  async guarded(fn){if(this.busy)throw Error('Sincronización en curso');this.busy=true;try{return await fn()}finally{this.busy=false}}
  async push(){return this.guarded(async()=>{if(!this.allowWrites)throw Error('Escrituras remotas bloqueadas hasta validar el entorno');const c=this.context(),contract=await this.transport.contract();this.same(c);if(contract?.version!==1||!contract.protected||!contract.enabled||!contract.authorized)throw Error('Servidor no habilitado y protegido para el titular');const local=this.store.read(),payload=this.checked(local.state),expected=this.metadata(c).revision;let revision;try{revision=await this.transport.put('book',expected,payload)}catch(e){if(e.code!=='40001'&&e.code!=='PT409'&&e.status!==409)throw e;
    // A disconnected client may have committed successfully without receiving its receipt.
    const remote=await this.transport.get('book');this.same(c);
    if(remote?.revision!==expected+1||stable(this.checked(remote.payload))!==stable(payload))throw new Conflict();
    revision=remote.revision;
   }this.same(c);if(!Number.isSafeInteger(revision)||revision!==expected+1)throw Error('Respuesta de revisión inválida');this.save(c,revision);return {revision,localRevision:local.revision,pending:this.store.read().revision!==local.revision}})}
  async pull({replaceLocal=false}={}){return this.guarded(async()=>{const c=this.context(),before=this.store.read(),remote=await this.transport.get('book');this.same(c);if(remote===null)return {state:'absent'};if(!Number.isSafeInteger(remote.revision)||remote.revision<1)throw Error('Revisión remota inválida');const payload=this.checked(remote.payload);if(remote.revision<this.metadata(c).revision)throw Error('Se rechazó una revisión remota anterior');const differs=stable(before.state)!==stable(payload);if(differs&&!replaceLocal)throw new Conflict();if(differs){await this.store.transact(before,()=>{this.same(c);this.storage.setItem(BACKUP,JSON.stringify({owner:c.owner,createdAt:new Date().toISOString(),...before}));return payload});}else{const now=this.store.read();if(now.revision!==before.revision)throw new Conflict()}this.save(c,remote.revision);return {state:'synced',revision:remote.revision,replaced:differs}})}
 }
 const api={Sync,Conflict,META,BACKUP,stable};root.MF_BOOK_SYNC=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
