import {openCurrentAccess} from './current-access.js?v=2.7.6';
import {Vault} from './private-vault.js?v=2.7.6';
const $=id=>document.getElementById(id),nativeStorage=window.localStorage;
if(window.MF_NATIVE)document.documentElement.classList.add('native-app');
const vault=new Vault({storage:nativeStorage,crypto,locks:navigator.locks,nativeBiometric:!!window.MF_BIO});
const E=MF_UNIFIED_LEDGER.createEngine(MF_BANK,MF49_LEDGER,MF_SAFETY),P=MF_PLANNING;
const KEYS={catalogs:'minorte_v17_catalogo',planning:'misfinanzas_planning_v1',reminders:'presupuesto_demo_obligaciones_v12',preferences:'misfinanzas_preferences_v1',notifications:'misfinanzas_v25_alerts_demo'};
const defaults={catalogs:()=>({categories:[],people:[],bills:[]}),planning:P.fresh,reminders:()=>[],preferences:()=>({version:1,notificationDays:3,periods:[],idleMinutes:15}),notifications:()=>[]};
let notificationView='active';let storage,store,bookSync,moduleSync,notificationSync,view='home',locked=false,ready=false,busy=false,activity=Date.now(),syncWork=Promise.resolve(),hydrating=false,transitionReady,refreshingShared=false,closingSession=false;
const dirty=new Set(),config=MF_DEPLOYMENT_CONFIG;
const validators={planning:P.validate,preferences:MF_PREFERENCES.validate,notifications:MF_PREFERENCES.alerts,catalogs:v=>{if(!v||!['categories','people','bills'].every(k=>Array.isArray(v[k])))throw Error('Catálogos inválidos');},reminders:v=>{if(!Array.isArray(v))throw Error('Programaciones inválidas');for(const r of v)MF_SCHEDULE_ENGINE.fromReminder(r);}};

let bioEnabled=false,bioAvailable=false,passwordAuthenticated=false,authenticating=false;const bioPending=new Map();
function bioRequest(action,grant){if(!window.MF_BIO)return Promise.reject(Error('Huella disponible solo en Android'));return new Promise((resolve,reject)=>{const id=crypto.randomUUID(),timer=setTimeout(()=>{bioPending.delete(id);reject(Error('Usa tu contraseña para continuar'));},120000);bioPending.set(id,{resolve,reject,timer});MF_BIO.postMessage(JSON.stringify({id,action,...(grant?{grant}:{})}));});}
function bioControls(){for(const id of ['bioAccess','bioUnlock']){const b=document.getElementById(id);if(b)b.hidden=!bioEnabled;}}
async function clearBiometric(){bioEnabled=false;bioControls();if(window.MF_BIO)await bioRequest('clear').catch(()=>{});}
async function saveBiometric(){if(!window.MF_BIO||!bioEnabled||!vault.unlocked)return;const grant={...await vault.deviceGrant(session().owner),...api.biometricGrant()};await bioRequest('seal',grant);}
async function biometricEntry(){
 if(authenticating||closingSession||!bioEnabled)return;
 authenticating=true;
 const status=locked?$('unlockError'):$('accessStatus');
 status.textContent='';
 try{
  let grant;
  try{grant=(await bioRequest('open')).grant;}
  catch(e){
   const state=await bioRequest('status').catch(()=>null);
   if(state){bioEnabled=state.enabled===true;bioControls();}
   status.textContent=e.message;
   return;
  }
  await api.resumeBiometric(grant);
  if(vault.unlocked)vault.lock();
  await vault.unlockDevice(grant,session().owner);
  recoveredRows=null;
  await initialize();
  locked=false;
  passwordAuthenticated=false;
  activity=Date.now();
  render();
  if($('lockDialog').open)$('lockDialog').close();
  $('application').hidden=false;
  await saveBiometric().catch(()=>clearBiometric());
 }catch(e){
  await clearBiometric();
  try{await api.logout();}catch{}
  locked=false;
  status.textContent='';
  $('accessStatus').textContent=e.message+' Puedes ingresar con tu contraseña vigente.';
 }finally{authenticating=false;}
}
function renderBiometricSettings(target){if(!window.MF_BIO)return;target.append(el('h2','Huella dactilar'),el('p',bioEnabled?'Activada en este dispositivo. Siempre puedes usar tu contraseña.':bioAvailable?'Opcional: activar después de ingresar con correo y contraseña.':'Configura una huella en los ajustes de Android para activar esta opción.'));if(bioEnabled)target.append(button('Desactivar huella',async()=>{await clearBiometric();render();},'secondary'));else if(bioAvailable)target.append(button('Activar huella',async()=>{if(!passwordAuthenticated)throw Error('Primero vuelve a ingresar con tu contraseña vigente');await api.verifySession();const grant={...await vault.deviceGrant(session().owner),...api.biometricGrant()};await bioRequest('enroll',grant);bioEnabled=true;bioControls();render();}));}
if(window.MF_BIO){MF_BIO.onmessage=event=>{try{const d=JSON.parse(event.data),item=bioPending.get(d.id);if(!item)return;clearTimeout(item.timer);bioPending.delete(d.id);d.error?item.reject(Error(d.error)):item.resolve(d);}catch{}};}

const tabSessionKey='mf_encrypted_tab_session_v1';
function discardTabSession(){try{sessionStorage.removeItem(tabSessionKey);}catch{}}
function retainTabSession(){
 if(window.MF_NATIVE||!vault.unlocked)return;
 try{sessionStorage.setItem(tabSessionKey,vault.sealTabSession(api.biometricGrant()));}catch{}
}
async function recoverTabSession(email,password){
 if(window.MF_NATIVE||!vault.exists)return false;
 let sealed;
 try{sealed=sessionStorage.getItem(tabSessionKey);}catch{return false;}
 if(!sealed)return false;
 await vault.unlock(password,{authenticated:true});
 try{
  const grant=vault.openTabSession(sealed);
  if(grant.email?.toLowerCase()!==email.toLowerCase()){vault.lock();return false;}
  await api.resumeTab(grant);
  await vault.bindOwner(session().owner);
  retainTabSession();
  return true;
 }catch(error){
  vault.lock();
  discardTabSession();
  throw error;
 }
}
const api=MF_SESSION_CLIENT.create({base:config.url,key:config.publicKey,onRefresh:()=>{retainTabSession();if(bioEnabled)void saveBiometric().catch(()=>clearBiometric());},onClose:()=>{discardTabSession();nativeRegisteredEpoch=null;nativeStateEnabled=false;if(window.MF_NATIVE)void nativeRequest('clearState').catch(()=>{});void clearBiometric();ready=false;vault.lock();wipeDialogs();$('content').replaceChildren();$('application').hidden=true;if(!closingSession){$('access').hidden=false;$('loginForm').hidden=false;}} });
const session=()=>api.session();
let recoveredRows=null;const transport={...api,get:name=>{if(recoveredRows?.has(name)){const row=recoveredRows.get(name);recoveredRows.delete(name);return Promise.resolve(row);}return api.get(name);}};
function el(tag,text,cls){const x=document.createElement(tag);if(text!==undefined)x.textContent=String(text);if(cls)x.className=cls;return x;}
const money=n=>new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0}).format(n),today=()=>MF_SAFETY.today(),uid=()=>crypto.randomUUID(),clone=x=>structuredClone(x);
function tell(text,error=false){$('toast').textContent=text;$('toast').className=error?'error':'';}
function read(name){const raw=storage.getItem(KEYS[name]),value=raw===null?defaults[name]():JSON.parse(raw);if(name==='reminders'){const cat=JSON.parse(storage.getItem(KEYS.catalogs)||'{"categories":[],"bills":[]}');return MF_OBLIGATION_PARTS.legacy(value,cat.bills,cat.categories);}return value;}
function save(name,value){if(!ready||locked||window.MF_RELEASE_LOCKED)throw Error('La aplicación no permite cambios en este momento');validators[name](value);if(name==='planning'){const previous=read('planning');for(const goal of value.goals){const before=MF_SAFETY.sum(previous.reservations.filter(r=>r.goalId===goal.id).map(r=>r.amount)),after=MF_SAFETY.sum(value.reservations.filter(r=>r.goalId===goal.id).map(r=>r.amount));if(before<goal.target&&after>=goal.target){const notices=read('notifications');notices.push({id:'goal:'+goal.id+':'+uid(),title:'Meta alcanzada: '+goal.name,nativeType:'goals',module:'planning',kind:'info',read:false,readAt:null,createdAt:new Date().toISOString(),attentionPending:false});save('notifications',notices);}}}if(name==='notifications'&&notificationSync)notificationSync.append(MF_NOTIFICATION_STATE.diff(read(name),value,session().owner));dirty.add(name);storage.setItem('mf_integrated_pending',JSON.stringify([...dirty]));storage.setItem(KEYS[name],JSON.stringify(value));queueSync();if(name==='notifications')void nativeReminderRefresh();if(name==='reminders'||name==='preferences'){try{reconcileNotifications();}catch(e){tell('Los cambios se guardaron; no los repitas. Revisa tus notificaciones: '+e.message,true);}void nativeReminderRefresh();}}
function mark(name){dirty.add(name);storage.setItem('mf_integrated_pending',JSON.stringify([...dirty]));queueSync();}
function queueSync(){syncWork=syncWork.catch(()=>{}).then(async()=>{if(!ready||locked||window.MF_RELEASE_LOCKED||navigator.onLine===false)return;for(const name of [...dirty]){const before=name==='book'?store.read().revision:storage.getItem(KEYS[name]);$('connection').textContent='Guardando cambios…';try{const r=name==='book'?await bookSync.push():await moduleSync.push(name);storage.setItem('mf_last_confirmed_sync',new Date().toISOString());const after=name==='book'?store.read().revision:storage.getItem(KEYS[name]);if((before===after||r.synchronizedLocal)&&!r.pending)dirty.delete(name);storage.setItem('mf_integrated_pending',JSON.stringify([...dirty]));}catch(e){$('connection').textContent='Cambios protegidos en este dispositivo. '+e.message;throw e;}}$('connection').textContent=dirty.size?'Hay cambios pendientes de envío.':'Información sincronizada y protegida.';});syncWork.catch(()=>{});return syncWork;}
async function commit(fn){if(!ready||locked||window.MF_RELEASE_LOCKED)throw Error('Espera a que termine la recuperación o transición');dirty.add('book');storage.setItem('mf_integrated_pending',JSON.stringify([...dirty]));await store.transact(store.read(),fn);if(ready&&!locked)reconcileNotifications();try{render();}catch(e){tell('Movimiento registrado. No lo repitas. No se pudo actualizar esta pantalla: '+e.message,true);}}
function state(){return store.read().state;}
function balances(includeHidden=false){const s=state();return Object.fromEntries(Object.keys(s.bank.accounts).filter(id=>includeHidden||s.bank.accounts[id].hidden!==true).map(id=>[id,MF_BANK.balance(s.bank,id)]));}
function button(label,fn,cls){const b=el('button',label,cls);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(e=>tell(e.message,true));return b;}
function actions(...bs){const d=el('div',undefined,'actions');d.append(...bs);return d;}
let operationsUI;function opsUI(){return operationsUI??=MF_OPERATIONS_UI.create({state,read,save,commit,E,el,button,actions,table,form,field,money,today,uid,navigate,render,accountOptions,agendaRows,movement,addAccount,addCard,addLoan,addSchedule,notificationSettings,remoteBackupSettings,ensureBeneficiary,confirmInside,getOnboarding:()=>api.getPersonalOnboarding(),saveOnboarding:(revision,steps,finish)=>api.savePersonalOnboarding(revision,steps,finish),requireOperations:async()=>{const c=await api.operationsContract();if(!c?.authorized||c.loan_agreements!==true)throw Error('Las operaciones nuevas requieren instalar el contrato aditivo autorizado');}});}
function table(head,rows){if(!rows.length)return el('p','No hay registros. Puedes agregarlos desde esta pantalla.','empty');const box=el('div',undefined,'table-scroll'+(window.MF_NATIVE&&head.length>=4?' mobile-card-table':'')),t=el('table'),thead=el('thead'),tr=el('tr');for(const h of head)tr.append(el('th',h));thead.append(tr);const body=el('tbody');for(const row of rows){const r=el('tr');for(const value of row){const c=el('td');if(window.MF_NATIVE)c.dataset.label=String(head[r.children.length]||'');value instanceof Node?c.append(value):c.textContent=String(value??'');r.append(c);}body.append(r);}t.append(thead,body);box.append(t);return box;}
function addPasswordVisibility(input){
 const toggle=el('button',undefined,'password-visibility');
 toggle.type='button';
 const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
 icon.setAttribute('viewBox','0 0 24 24');
 icon.setAttribute('aria-hidden','true');
 icon.innerHTML='<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/><path class="password-slash" d="M4 4l16 16"/>';
 toggle.append(icon);
 const wrapper=el('span',undefined,'password-entry');
 input.replaceWith(wrapper);
 wrapper.append(input,toggle);
 function show(visible){
  input.type=visible?'text':'password';
  toggle.setAttribute('aria-label',visible?'Ocultar contraseña':'Mostrar contraseña');
  toggle.setAttribute('aria-pressed',String(visible));
 }
 toggle.onclick=()=>show(input.type==='password');
 input.addEventListener('mf:mask-password',()=>show(false));
 show(false);
}
for(const input of document.querySelectorAll('input[type=password]'))addPasswordVisibility(input);
function resetPassword(input){
 input.value='';
 input.dispatchEvent(new Event('mf:mask-password'));
}
function field(name,label,type='text',value='',options){return {name,label,type,value,options};}
function splitCategoryFields(fields){return fields.flatMap(f=>{if(f.name!=='category')return [f];const cats=read('catalogs').categories,allowed=f.options||categoryOptions('Gasto'),roots=cats.filter(c=>!c.parent&&c.active!==false&&allowed.some(([v])=>v===c.name||v.startsWith(c.name+' / ')));const [parent,...rest]=String(f.value||'').split(' / ');return [{...f,type:'select',value:parent,options:[...(f.required===false?[['','Sin categoría']]:[]),...roots.map(c=>[c.name,c.name])]},{name:'subcategory',label:'Subcategoría (opcional)',type:'select',value:rest.join(' / '),required:false,options:[['','Sin subcategoría']]}];});}
function bindSubcategory(){const parent=$('field-category'),sub=$('field-subcategory');if(!parent||!sub)return;const original=sub.dataset.initial||'';function update(value=''){sub.replaceChildren();const root=read('catalogs').categories.find(c=>!c.parent&&c.name===parent.value),children=read('catalogs').categories.filter(c=>c.parent===root?.id&&c.active!==false);const empty=el('option',children.length?'Sin subcategoría':'Esta categoría no tiene subcategorías');empty.value='';sub.append(empty);for(const c of children){const o=el('option',c.name);o.value=c.name;sub.append(o);}sub.value=children.some(c=>c.name===value)?value:'';sub.disabled=!children.length;}parent.addEventListener('change',()=>update());update(original);}
function form(title,fields,apply){const category=fields.find(f=>f.name==='category');if(category){const original=apply;fields=splitCategoryFields(fields);apply=d=>{const sub=d.subcategory;delete d.subcategory;if(sub)d.category+=' / '+sub;return original(d);};}$('editTitle').textContent=title;$('editFields').replaceChildren();$('editError').textContent='';for(const f of fields){const label=el('label',f.label),input=el(f.type==='select'?'select':f.type==='textarea'?'textarea':'input');input.name=f.name;input.id='field-'+f.name;input.required=f.required!==false;if(f.multiple)input.multiple=true;if(f.type==='select')for(const [value,text]of f.options||[]){const o=el('option',text);o.value=value;input.append(o);}else if(f.type!=='textarea')input.type=f.type;input.value=f.value??'';if(f.name==='subcategory')input.dataset.initial=f.value||'';if(f.type==='select'&&input.selectedIndex<0&&input.options.length)input.selectedIndex=0;if(f.type==='number'){input.min=f.min??0;input.step='1';input.max=f.max??999999999999;}if(f.type==='text')input.maxLength=100;if(f.type==='textarea'){input.maxLength=f.maxLength??5000;label.className='full';}if(window.MF_HELP_CONTENT?.fields[f.name]){const help=button('?',()=>MF_HELP.contextual(f.name),'field-help');help.setAttribute('aria-label','Ayuda: '+f.label);label.append(help);}const group=el('div');group.className=label.className;label.className='';label.htmlFor=input.id;group.append(label,input);if(f.type==='password')addPasswordVisibility(input);if(f.suggestions?.length){const list=el('datalist');list.id='suggestions-'+f.name;for(const value of f.suggestions){const option=el('option');option.value=value;list.append(option);}input.setAttribute('list',list.id);group.append(list);}$('editFields').append(group);}
 bindSubcategory();MF_GUIDE.attach({form:$('editForm'),container:$('editFields'),storage:ready&&!locked?storage:null,key:title,title});$('editForm').onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;$('saveRecord').disabled=true;try{const data=Object.fromEntries(new FormData(event.currentTarget));for(const f of fields){if(f.type==='number')data[f.name]=Number(data[f.name]);if(f.multiple)data[f.name]=new FormData(event.currentTarget).getAll(f.name);}const message=await apply(data);MF_GUIDE.complete?.($('editForm'));$('editDialog').close();render();tell(message||'Cambios guardados.');}catch(e){$('editError').textContent=e.message;}finally{busy=false;$('saveRecord').disabled=false;}};$('editDialog').showModal();}
$('cancelEdit').onclick=()=>$('editDialog').close();
function accountOptions(){return normalAccounts().map(a=>[a.id,a.name+' · '+money(balances()[a.id])]);}
function movement(type='income',preset={},onSaved){form(type==='transfer'?'Transferencia':type==='expense'?'Registrar gasto':'Registrar ingreso',[
 field('date','Fecha','date',today()),field('amount','Importe en COP','number',preset.amount??''),field('concept','Concepto','text',preset.concept||''),
 ...(type!=='income'?[field('from',type==='expense'?'Medio de pago: cuenta, efectivo o tarjeta':'Cuenta de origen','select',preset.from||(type==='expense'?defaultAccount('expense'):''),[...accountOptions(),...(type==='expense'?state().debt.cards.map(c=>['tc:'+c.id,'Tarjeta de crédito · '+c.name]):[])])]:[]),...(type!=='expense'?[field('to','Cuenta de destino','select',preset.to||(type==='income'?defaultAccount('income'):''),accountOptions())]:[]),
 ...(type==='expense'?[{...field('terms','Cuotas (solo si pagas con tarjeta)','number',1),min:1,max:600}]:[]),
 ...(type!=='transfer'?[field('category','Categoría','select',preset.category||'',categoryOptions(type==='income'?'Ingreso':'Gasto')),{...field('thirdParty','Beneficiario','text',preset.thirdParty||''),required:false},{...field('allocations','Discriminación opcional: categoría | importe | beneficiario, una por línea','textarea',''),required:false}]:[])
 ],async d=>{const id=uid(),p={...d,id,key:id,type,...(preset.obligationId?{obligationId:preset.obligationId,dueDate:preset.dueDate}:{}),...(preset.expectedId?{expectedId:preset.expectedId,expectedDate:preset.expectedDate}:{})};if(preset.maximum!==undefined&&p.amount>preset.maximum)throw Error('El pago supera el importe pendiente');delete p.allocations;if(d.allocations?.trim())p.allocations=d.allocations.trim().split('\n').map(line=>{const [category,amount,thirdParty]=line.split('|').map(x=>x.trim());return {category,amount:Number(amount),thirdParty};});if(type==='expense'&&String(d.from).startsWith('tc:')){
  if(onSaved||preset.obligationId||preset.expectedId)throw Error('Este gasto vinculado requiere conservar la conciliación automática; usa la cuenta habitual y registra por separado la compra con tarjeta.');
  const cardId=String(d.from).slice(3),card=state().debt.cards.find(c=>c.id===cardId);
  if(!card)throw Error('Selecciona una tarjeta vigente');
  const {from,to,terms,...record}=p;
  await commit(s=>E.postDebt(s,{...record,name:d.concept,kind:'card_purchase',cardId,purchaseId:uid(),terms:d.terms,paid:0}).state);
 }else{
  delete p.terms;
  await commit(s=>E.postBank(s,p).state);
 }if(onSaved){try{await onSaved(p);}catch{return 'El movimiento quedó registrado. No lo repitas: la agenda se calcula desde el libro y su preferencia local requiere recuperación.';}}});}


let reportChoice=null;
function reportData(){const d=today(),choice=reportChoice||{mode:'month',month:d.slice(0,7),year:Number(d.slice(0,4)),quarter:Math.floor((Number(d.slice(5,7))-1)/3)+1,half:Number(d.slice(5,7))<=6?1:2,account:''},period=MF_REPORT_PERIODS.range(choice,d),events=MF_REPORT_PERIODS.select(ordinaryEvents(E.reportingEvents(state())),period,choice.account),income=MF_SAFETY.sum(events.filter(e=>e.type==='income').map(e=>e.amount)),expense=MF_SAFETY.sum(events.filter(e=>e.type==='expense').map(e=>e.amount));return {choice,period,events,income,expense,net:income-expense};}
function reportToolbar(target,data){const panel=el('form',undefined,'report-filters'),fields=[field('mode','Período','select',data.choice.mode,[['last30','Últimos 30 días'],['month','Mes calendario'],['quarter','Trimestre calendario'],['half','Semestre calendario'],['year','Año calendario'],['all','Todo el historial'],['custom','Fechas personalizadas']]),field('month','Mes calendario','month',data.choice.month||today().slice(0,7)),field('year','Año','number',data.choice.year||Number(today().slice(0,4))),field('quarter','Trimestre','select',data.choice.quarter||1,[[1,'Primer trimestre'],[2,'Segundo trimestre'],[3,'Tercer trimestre'],[4,'Cuarto trimestre']]),field('half','Semestre','select',data.choice.half||1,[[1,'Primer semestre'],[2,'Segundo semestre']]),field('start','Desde','date',data.choice.start||today()),field('end','Hasta','date',data.choice.end||today()),field('account','Cuenta (efectivo/bancaria)','select',data.choice.account||'',[['','Todas las cuentas'],...normalAccounts().map(a=>[a.id,a.name])])];
for(const f of fields){const label=el('label',f.label),input=el(f.type==='select'?'select':'input');input.name=f.name;input.id='report-'+f.name;label.htmlFor=input.id;if(f.type==='select')for(const [value,text]of f.options){const o=el('option',text);o.value=value;input.append(o);}else input.type=f.type;input.value=f.value;const group=el('div',undefined,'report-field');group.append(label,input);panel.append(group);}const error=el('p',undefined,'error'),apply=el('button','Aplicar filtros');apply.type='submit';panel.append(apply,error);const mode=panel.elements.mode;
function visibility(){for(const f of fields){if(['mode','account'].includes(f.name))continue;panel.elements[f.name].parentElement.hidden=!(f.name==='month'?mode.value==='month':f.name==='year'?['quarter','half','year'].includes(mode.value):f.name==='quarter'?mode.value==='quarter':f.name==='half'?mode.value==='half':['custom'].includes(mode.value));}}mode.onchange=visibility;visibility();panel.onsubmit=e=>{e.preventDefault();try{const d=Object.fromEntries(new FormData(panel));MF_REPORT_PERIODS.range(d,today());reportChoice=d;render();}catch(e){error.textContent=e.message;}};target.append(panel,el('p',data.period.label+(data.period.start?' · '+data.period.start+' a '+data.period.end:''),'period-caption'));}
function metricGrid(target,items){const grid=el('div',undefined,'cards');for(const [label,value]of items){const card=el('section',undefined,'card');card.append(el('h2',label),el('div',money(value),'value'));grid.append(card);}target.append(grid);}
function trendChart(target,events){const monthly=new Map();for(const e of events.filter(x=>x.type==='income'||x.type==='expense')){const key=e.date.slice(0,7),v=monthly.get(key)||{income:0,expense:0};v[e.type]+=e.amount;monthly.set(key,v);}let entries=[...monthly].sort(([a],[b])=>a.localeCompare(b));if(entries.length>24){const years=new Map();for(const [m,v]of entries){const y=years.get(m.slice(0,4))||{income:0,expense:0};y.income+=v.income;y.expense+=v.expense;years.set(m.slice(0,4),y);}entries=[...years];}const card=el('section',undefined,'card');card.append(el('h2','Evolución de ingresos y gastos'),el('p','Azul: ingresos · Turquesa: gastos. Solo operaciones registradas; transferencias y correcciones de saldo excluidas.'));if(!entries.length){card.append(el('p','No hay movimientos en este período.','empty'));target.append(card);return;}const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 800 260');svg.setAttribute('role','img');svg.setAttribute('aria-label','Evolución de ingresos y gastos del período');svg.classList.add('chart');const max=Math.max(1,...entries.flatMap(([,v])=>[v.income,v.expense])),step=720/entries.length;entries.forEach(([label,v],i)=>{for(const [j,k,color]of [[0,'income','#245c9d'],[1,'expense','#087f8c']]){const r=document.createElementNS(ns,'rect'),h=v[k]/max*190;r.setAttribute('x',40+i*step+j*step*.35);r.setAttribute('y',210-h);r.setAttribute('width',Math.max(1,step*.28));r.setAttribute('height',h);r.setAttribute('fill',color);const t=document.createElementNS(ns,'title');t.textContent=label+' '+(k==='income'?'Ingresos':'Gastos')+': '+money(v[k]);r.append(t);svg.append(r);}const text=document.createElementNS(ns,'text');text.setAttribute('x',40+i*step);text.setAttribute('y','235');text.setAttribute('font-size',entries.length>12?'9':'12');text.textContent=label;svg.append(text);});card.append(svg);target.append(card);}

async function recoverRestoredCatalog(){if(!dirty.has('catalogs'))return;const raw=storage.getItem(KEYS.catalogs),local=raw?JSON.parse(raw):defaults.catalogs();if(local.categories.length)return;const remote=await api.get('catalogs');if(!remote?.payload?.original_catalog_restore_backup||!remote.payload.categories?.length)return;validators.catalogs(remote.payload);const meta=JSON.parse(storage.getItem('misfinanzas_sync_versions_v1')||'{}'),revision=meta[session().owner+':catalogs']||0;if(remote.revision<=revision)return;await moduleSync.pull('catalogs',{replaceLocal:true});dirty.delete('catalogs');const value=read('catalogs');let changed=false;for(const key of ['people','bills'])for(const item of local[key]||[]){if(!value[key].some(x=>(item.id&&x.id===item.id)||JSON.stringify(x)===JSON.stringify(item))){value[key].push(item);changed=true;}}if(changed){storage.setItem(KEYS.catalogs,JSON.stringify(value));dirty.add('catalogs');}storage.setItem('mf_integrated_pending',JSON.stringify([...dirty]));}
function expenseDistribution(target,events){const totals=new Map();for(const e of events.filter(e=>e.type==='expense'))for(const a of e.allocations||[{category:e.category||'Sin categoría',amount:e.amount}])totals.set(a.category,(totals.get(a.category)||0)+a.amount);const values=[...totals].sort((a,b)=>b[1]-a[1]),sum=MF_SAFETY.sum(values.map(x=>x[1]));if(!sum){target.append(el('p','Aún no hay gastos registrados en este período.','empty'));return;}const colors=['#245c9d','#51a1dc','#e6a65f','#087f87','#9bb6cf','#75629c'],wrap=el('div',undefined,'distribution'),donut=el('div',undefined,'dashboard-donut');let start=0;donut.style.background='conic-gradient('+values.map(([name,value],i)=>{const end=start+value/sum*100,segment=colors[i%colors.length]+' '+start+'% '+end+'%';start=end;return segment;}).join(',')+')';donut.setAttribute('role','img');donut.setAttribute('aria-label','Distribución de gastos por categoría del período');const center=el('div');center.append(el('small','Gastos'),el('strong',money(sum)));donut.append(center);const legend=el('div',undefined,'distribution-legend');values.forEach(([name,value],i)=>{const row=el('p'),dot=el('i');dot.style.background=colors[i%colors.length];row.append(dot,el('span',name),el('strong',(value/sum*100).toFixed(1)+'%'));legend.append(row);});wrap.append(donut,legend);target.append(wrap);}
function periodComparison(target,data){
 const card=el('section',undefined,'card period-comparison');
 card.append(el('h2','Ingresos vs. Gastos'));
 const chart=el('div',undefined,'period-bars');
 const maximum=Math.max(1,data.income,data.expense);
 for(const [label,total,tone] of [['Ingresos',data.income,'income'],['Gastos',data.expense,'expense']]){
  const column=el('div',undefined,'period-column '+tone);
  const scale=el('div',undefined,'period-scale');
  const bar=el('div');
  bar.style.height=Math.max(0,total)/maximum*100+'%';
  scale.setAttribute('aria-hidden','true');
  scale.append(bar);
  column.append(el('strong',money(total)),scale,el('span',label));
  chart.append(column);
 }
 card.append(chart);
 target.append(card);
}
function renderDashboard(target){target.dataset.screen='dashboard';const data=reportData(),s=state(),plan=read('planning'),bs=balances(),cash=MF_SAFETY.sum(Object.values(bs)),reserved=MF_SAFETY.sum(plan.reservations.filter(r=>!s.bank.accounts[r.accountId]?.hidden).map(r=>r.amount)),debt=MF_SAFETY.sum(s.debt.cards.map(c=>MF49_LEDGER.cardBalance(c)))+MF_SAFETY.sum(s.debt.loans.map(l=>l.principal));const portfolio=MF_OPERATIONS.workspace(s);
const receivables=MF_SAFETY.sum(portfolio.receivables.map(loan=>MF_OPERATIONS.pending(portfolio,loan.id)));
const netWorth=MF_SAFETY.sum([cash,receivables,-debt]);
const available=MF_SAFETY.sum([cash,-reserved]);
target.append(el('p',window.MF_NATIVE?'Panorama financiero':'Panorama general de tu situación financiera','dashboard-intro'));const filters=el('details',undefined,'dashboard-filters');filters.append(el('summary','Período y cuenta'));reportToolbar(filters,data);target.append(filters);const metrics=el('div',undefined,'cards dashboard-metrics');for(const [i,label,value,note]of [[0,'Patrimonio neto',netWorth,'Cuentas y cartera menos deudas'],[1,'Cuentas',cash,'Saldo de cuentas visibles'],[2,'Obligaciones',debt,'Capital pendiente de tarjetas y préstamos'],[3,'Disponible',available,'Saldo de cuentas menos reservas']]){const card=el('section',undefined,'card metric'+(i===0?' hero':''));const icon=el('span',undefined,'metric-icon');icon.append(menuIcon(['portfolio','accounts','obligations','reports'][i]));card.append(icon,el('h2',label),el('div',money(value),'value'),el('small',note));metrics.append(card);}const board=el('div',undefined,'dashboard-home-grid'),left=el('div',undefined,'dashboard-home-main'),right=el('aside',undefined,'dashboard-home-aside'),dueCard=el('section',undefined,'card');const dashboardDate=today(),due=opsUI().calendarRows(dashboardDate,MF_OPERATIONS.monthDate(dashboardDate,3))
 .filter(row=>row.type==='expense'&&row.amount>0&&['credit','schedules'].includes(row.module)).slice(0,3);
dueCard.append(el('h2','Próximos pagos ('+due.length+')'));
if(!due.length)dueCard.append(el('p','No hay pagos próximos en el calendario.','empty'));
for(const row of due){
 const item=button('',()=>navigate(row.module),'dashboard-item dashboard-payment');
 const info=el('span');info.append(el('strong',row.name),el('small',row.date+(row.estimated?' · Estimado':'')));
 item.append(info,el('strong',money(row.amount)));dueCard.append(item);
}
dueCard.append(button('Ver todos',()=>navigate('calendar'),'secondary'));board.append(left,right);target.append(board);const charts=el('div',undefined,'dashboard-home-pair'),distribution=el('section',undefined,'card'),products=el('section',undefined,'card'),budgets=el('section',undefined,'card'),quick=el('section',undefined,'card');distribution.append(el('h2','Gastos por categoría'));expenseDistribution(distribution,data.events);periodComparison(charts,data);charts.append(distribution);products.append(el('h2','Productos financieros'));for(const a of normalAccounts()){const row=button(a.name+' · '+money(bs[a.id]),()=>accountDetail(a.id),'product-link');products.append(row);}products.append(el('p',s.debt.cards.length+' tarjetas · '+s.debt.loans.length+' préstamos'),button('Administrar cuentas',()=>navigate('accounts'),'secondary'));budgets.append(el('h2','Presupuesto del período'));const list=plan.budgets.filter(v=>(!data.period.start||v.month>=data.period.start.slice(0,7))&&(!data.period.end||v.month<=data.period.end.slice(0,7)));if(!list.length)budgets.append(el('p','No hay presupuestos en este período.','empty'));for(const b of list){const spent=P.spent(data.events,b.month,b.category),progress=el('progress');progress.max=Math.max(1,b.limit);progress.value=spent;progress.setAttribute('aria-label',b.category);budgets.append(el('p',b.category+' · '+money(spent)+' / '+money(b.limit)),progress);}const movementActions=el('details',undefined,'dashboard-new-movement');
const movementSummary=el('summary');
movementSummary.append(menuIcon('movements'),el('span','Nuevo movimiento'));
movementActions.append(movementSummary,actions(button('Ingreso',()=>movement('income')),button('Gasto',()=>movement('expense')),button('Transferencia',()=>movement('transfer'))));
const scheduleShortcut=button('',()=>addSchedule(),'secondary');
scheduleShortcut.append(menuIcon('schedules'),el('span','Programar obligación'));
const reportsShortcut=button('',()=>navigate('reports'),'secondary');
reportsShortcut.append(menuIcon('reports'),el('span','Ver reportes'));
const actionsGrid=el('div',undefined,'dashboard-action-tiles');
actionsGrid.append(movementActions,scheduleShortcut,reportsShortcut);
quick.append(el('h2','Accesos rápidos'),actionsGrid);const goals=el('section',undefined,'card'),alerts=el('section',undefined,'card');goals.append(el('h2','Metas y reservas'));if(!plan.goals.length)goals.append(el('p','Aún no hay metas registradas.','empty'));for(const g of plan.goals){const value=MF_SAFETY.sum(plan.reservations.filter(r=>r.goalId===g.id).map(r=>r.amount)),bar=el('progress');bar.max=g.target||1;bar.value=value;bar.setAttribute('aria-label',g.name);const percent=new Intl.NumberFormat('es-CO',{style:'percent',maximumFractionDigits:0}).format(value/g.target);const row=el('div',undefined,'dashboard-goal');row.append(el('strong',g.name),el('span',percent),el('small',money(value)+' / '+money(g.target)),bar);goals.append(row);}goals.append(button('Ver todas las metas',()=>navigate('planning'),'secondary'));alerts.append(el('h2','Notificaciones'));const visible=read('notifications').filter(n=>MF_NOTIFICATION_STATE.visible(n,read('preferences').notificationDays,Date.now()));if(!visible.length)alerts.append(el('p','No tienes alertas pendientes.','empty'));for(const n of visible.slice(0,5))alerts.append(el('p',n.title));alerts.append(button('Ver notificaciones',()=>navigate('notifications'),'secondary'));
const summary=el('section',undefined,'card');
summary.append(el('h2','Resumen financiero'),table(['Concepto','Importe'],[['Ingresos',money(data.income)],['Gastos',money(data.expense)],['Resultado del período',money(data.net)]]));
const details=el('div',undefined,'dashboard-home-pair');
details.append(summary,goals);
left.append(metrics,charts,details);
right.append(dueCard,alerts,quick);
const shortcuts=el('div',undefined,'dashboard-shortcuts');
for(const [label,count,destination,icon] of [
 ['Cuentas',normalAccounts().length,'accounts','accounts'],
 ['Tarjetas',s.debt.cards.length,'credit','credit'],
 ['Obligaciones',read('reminders').filter(item=>!item.cancelled).length,'schedules','obligations'],
 ['Metas',plan.goals.length,'planning','planning'],
 ['Reservas',plan.reservations.length,'planning','portfolio']
]){
 const shortcut=button('',()=>navigate(destination),'secondary dashboard-count');
 const caption=el('span');caption.append(el('span',label),el('strong',String(count)));
 const mark=el('span',undefined,'dashboard-count-icon');mark.append(menuIcon(icon));
 shortcut.append(mark,caption);shortcuts.append(shortcut);
}
target.append(shortcuts);
const other=el('details',undefined,'dashboard-more');
other.append(el('summary','Productos y presupuesto'),products,budgets);
target.append(other);
}

function renderCatalogs(target,cat,mode='all'){if(mode==='people'){target.dataset.screen='beneficiaries';const kind='people';target.append(el('p','Gestiona tus beneficiarios y sus estados.'),button('Agregar beneficiario',()=>catalog(kind)),table(['Nombre','Categoría del beneficiario','Estado','Acciones'],cat.people.map((x,i)=>[x.name||x,beneficiaryCategoryName(cat,x),x.active===false?'Inactivo':'Activo',actions(button('Editar',()=>editCatalog(kind,i),'secondary'),button(x.active===false?'Activar':'Desactivar',()=>toggleCatalog(kind,i),'secondary'),button('Eliminar',()=>removeCatalog(kind,i),'secondary'))])));return;}target.dataset.screen='catalogs';const roots=cat.categories.filter(x=>!x.parent),subs=cat.categories.filter(x=>x.parent);target.append(el('p',roots.length+' categorías principales · '+subs.length+' subcategorías · '+cat.categories.length+' registros sincronizados','catalog-count'));if(cat.previous_catalog)target.append(button('Deshacer última edición del catálogo',restoreCatalog,'secondary'));const label=el('label','Buscar categoría o subcategoría'),search=el('input'),list=el('div',undefined,'catalog-groups');search.id='catalog-search';search.type='search';label.htmlFor=search.id;target.append(actions(button('Agregar categoría',()=>catalog('categories'))),label,search,list);const row=(x)=>{const i=cat.categories.indexOf(x);return [x.name,x.parent?'Subcategoría':x.type||'Categoría',x.active===false?'Inactivo':'Activo',actions(button('Editar',()=>editCatalog('categories',i),'secondary'),button(x.active===false?'Activar':'Desactivar',()=>toggleCatalog('categories',i),'secondary'),button('Eliminar',()=>removeCatalog('categories',i),'secondary'))];};function draw(){list.replaceChildren();const q=search.value.trim().toLocaleLowerCase();for(const root of roots){const children=cat.categories.filter(x=>x.parent===root.id),matches=!q||root.name.toLocaleLowerCase().includes(q),shown=children.filter(x=>matches||x.name.toLocaleLowerCase().includes(q));if(!matches&&!shown.length)continue;const card=el('section',undefined,'card catalog-group');card.append(el('h2',root.name),table(['Nombre','Clase','Estado','Acciones'],[row(root),...shown.map(row)]));list.append(card);}const orphans=subs.filter(x=>!roots.some(r=>r.id===x.parent)&&(!q||x.name.toLocaleLowerCase().includes(q)));if(orphans.length)list.append(table(['Nombre','Clase','Estado','Acciones'],orphans.map(row)));if(!list.childElementCount)list.append(el('p','No hay coincidencias.','empty'));}search.oninput=draw;draw();if(mode==='categories')return;for(const [kind,title]of [['people','Beneficiarios'],['bills','Conceptos de obligaciones']])target.append(el('h2',title),button('Agregar',()=>catalog(kind)),table(['Nombre','Estado','Acciones'],cat[kind].map((x,i)=>[x.name||x,x.active===false?'Inactivo':'Activo',actions(button('Editar',()=>editCatalog(kind,i),'secondary'),button(x.active===false?'Activar':'Desactivar',()=>toggleCatalog(kind,i),'secondary'),button('Eliminar',()=>removeCatalog(kind,i),'secondary'))])));}
function renderReports(target){target.dataset.screen='analysis';const data=reportData();target.append(el('p','Análisis del período · Tendencias, distribución y detalle','analysis-intro'));reportToolbar(target,data);metricGrid(target,[['Ingresos del período',data.income],['Gastos del período',data.expense],['Resultado del período',data.net]]);trendChart(target,data.events);const categories=new Map();for(const e of data.events.filter(e=>e.type==='expense'))for(const a of e.allocations||[{category:e.category||'Sin categoría',amount:e.amount}])categories.set(a.category,(categories.get(a.category)||0)+a.amount);target.append(el('h2','Distribución de gastos por categoría'),table(['Categoría','Importe','Participación'],[...categories].sort((a,b)=>b[1]-a[1]).map(([name,value])=>[name,money(value),data.expense?(value/data.expense*100).toFixed(1)+'%':'0%'])),el('h2','Detalle del período'),table(['Fecha','Tipo','Concepto','Importe'],data.events.filter(e=>e.type!=='transfer').slice().sort((a,b)=>b.date.localeCompare(a.date)).map(e=>[e.date,e.type==='income'?'Ingreso':'Gasto',e.concept||'',money(e.amount)])));}


let manageHiddenAccounts=false,auditAccount='';
function normalAccounts(){return Object.values(state().bank.accounts).filter(a=>a.hidden!==true);}
function defaultAccount(kind){return normalAccounts().find(a=>a[kind==='income'?'defaultIncome':'defaultExpense'])?.id||'';}
function ordinaryEvents(events){return events.filter(e=>![e.from,e.to,e.adjustedAccount].filter(Boolean).some(id=>state().bank.accounts[id]?.hidden===true));}
function confirmInside(title,message,label=title,actionLabel='Aceptar'){
 return new Promise(resolve=>{
  const dialog=el('dialog');dialog.className='mf-inline-confirm';dialog.setAttribute('aria-label',label);
  const text=el('p',message);
  const controls=el('div',undefined,'actions'),accept=button(actionLabel,()=>{approved=true;dialog.close();}),cancel=button('Cancelar',()=>dialog.close(),'secondary');
  let approved=false;controls.append(accept,cancel);dialog.append(el('h2',title),text,controls);
  dialog.addEventListener('close',()=>{dialog.remove();resolve(approved);},{once:true});
  document.body.append(dialog);dialog.showModal();
 });
}
async function toggleAccountVisibility(id){const account=state().bank.accounts[id];if(!account.hidden&&!await confirmInside('Ocultar cuenta','Ocultar esta cuenta de las listas, selectores y consolidados. Sus movimientos se conservarán íntegros y podrán consultarse expresamente. ¿Continuar?','Confirmar ocultar cuenta'))return;await commit(s=>{const bank=clone(s.bank),a=bank.accounts[id];a.hidden=!a.hidden;if(a.hidden){a.defaultIncome=false;a.defaultExpense=false;}return E.replaceBank(s,bank);});}
function accountDetail(id){let dialog=$('accountDetail');if(!dialog){dialog=el('dialog');dialog.id='accountDetail';document.body.append(dialog);}dialog.replaceChildren();const a=state().bank.accounts[id],history=state().bank.events.filter(e=>e.from===id||e.to===id||e.adjustedAccount===id).slice().reverse();dialog.append(el('h2',a.name),el('p','Compromisos próximos conocidos: '+money(MF_SAFETY.sum(coverageRows().filter(x=>x.accountId===id).map(x=>x.total-x.paid)))),el('p',(a.subtype==='cash'?'Efectivo':'Bancaria')+' · Saldo individual actual: '+money(MF_BANK.balance(state().bank,id))),el('p',a.hidden?'Cuenta oculta; consulta explícita de auditoría.':'El saldo no incluye cupos de tarjetas de crédito.'),table(['Fecha','Concepto','Importe'],history.map(e=>[e.date,e.concept,money(e.amount)])),button('Cerrar detalle',()=>dialog.close()));dialog.showModal();}
function coverageRows(){return MF_ACCOUNT_COVERAGE.coverage(state().bank.accounts,balances(true),agendaRows().filter(x=>x.paid<x.total));}
function renderAccounts(target){const bs=balances(true),projections=coverageRows(),accounts=manageHiddenAccounts?Object.values(state().bank.accounts):normalAccounts();target.append(actions(button('Nueva cuenta',addAccount),button(manageHiddenAccounts?'Volver a cuentas visibles':'Administrar cuentas ocultas',()=>{manageHiddenAccounts=!manageHiddenAccounts;render();},'secondary')),el('p','Total en cuentas visibles: '+money(MF_SAFETY.sum(normalAccounts().map(a=>bs[a.id])))+'. Dinero propio; no incluye cupos de tarjetas.'),el('p','Cobertura estimada a60días: compromisos conocidos, orden cronológico y, en la misma fecha, identificador estable. No incluye ingresos futuros no confirmados.'),table(['Cuenta','Tipo','Saldo individual','Comprometido / proyección60días','Preferencia / visibilidad','Acciones'],accounts.map(a=>[a.name,a.subtype==='cash'?'Efectivo':'Bancaria',money(bs[a.id]),money(MF_SAFETY.sum(projections.filter(x=>x.accountId===a.id).map(x=>x.total-x.paid)))+' / '+money(projections.filter(x=>x.accountId===a.id).at(-1)?.remaining??bs[a.id]),(a.hidden?'Oculta':a.defaultIncome&&a.defaultExpense?'Predeterminada para ingresos y gastos':a.defaultIncome?'Predeterminada para ingresos':a.defaultExpense?'Predeterminada para gastos':'Visible'),actions(button('Editar',()=>editAccount(a.id),'secondary'),button('Detalle',()=>accountDetail(a.id),'secondary'),button(a.hidden?'Desocultar':'Ocultar',()=>toggleAccountVisibility(a.id),'secondary'))])));}
function movementTypeActions(select){
 return actions(button('Ingreso',()=>select('income')),button('Gasto',()=>select('expense')),button('Transferencia',()=>select('transfer')));
}

function openAndroidMovementTypes(){
 const dialog=el('dialog');
 const title=el('h2','Nuevo movimiento');
 title.id='androidMovementTypeTitle';
 dialog.setAttribute('aria-labelledby',title.id);
 dialog.append(title,movementTypeActions(type=>{dialog.close();movement(type);}),button('Cancelar',()=>dialog.close(),'secondary'));
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);
 dialog.showModal();
}

function renderMovements(target){if(auditAccount&&!state().bank.accounts[auditAccount]?.hidden)auditAccount='';const hidden=Object.values(state().bank.accounts).filter(a=>a.hidden);if(auditAccount){const label=el('label','Cuenta oculta para auditoría'),select=el('select');select.id='audit-account';select.setAttribute('aria-label','Cuenta oculta para auditoría');for(const a of hidden){const o=el('option',a.name);o.value=a.id;select.append(o);}select.value=auditAccount;select.onchange=()=>{auditAccount=select.value;render();};label.htmlFor=select.id;target.append(el('p','Consulta explícita de históricos. Estas cuentas no participan en las vistas habituales.'),label,select,button('Salir de auditoría',()=>{auditAccount='';render();},'secondary'));}else{if(!window.MF_NATIVE)target.append(movementTypeActions(movement));if(hidden.length)target.append(button('Consultar históricos de cuentas ocultas',()=>{auditAccount=hidden[0].id;render();},'secondary'));}const events=auditAccount?state().bank.events.filter(e=>e.from===auditAccount||e.to===auditAccount||e.adjustedAccount===auditAccount):ordinaryEvents(state().bank.events);if(window.MF_NATIVE&&!auditAccount){renderAndroidMovements(target,events);return;}target.append(table(['Fecha','Tipo y concepto','Origen / destino','Importe','Reutilizar'],events.slice().reverse().map(e=>[e.date,(e.financialClass==='opening_adjustment'?'Corrección de saldo':{income:'Ingreso',expense:'Gasto',transfer:'Transferencia'}[e.type])+' · '+e.concept,(state().bank.accounts[e.from]?.name||'—')+' → '+(state().bank.accounts[e.to]?.name||'—'),money(e.amount),!e.financialClass||['income','expense','transfer'].includes(e.financialClass)?actions(button('Duplicar',()=>movement(e.type,e),'secondary'),button('Guardar plantilla',()=>opsUI().template(e),'secondary')):'Operación vinculada; consultar módulo'])));}

function renderAndroidMovements(target,events){
 const panel=el('section',undefined,'android-movements');
 const filters=el('div',undefined,'android-movement-filters');
 const list=el('div',undefined,'android-movement-list');
 const search=el('input');
 search.type='search';
 search.placeholder='Buscar movimiento…';
 search.setAttribute('aria-label','Buscar movimiento');
 const tabs=[['','Todos'],['income','Ingresos'],['expense','Gastos'],['transfer','Transferencias']];
 let selection='';
 const accounts=state().bank.accounts;
 const indexed=events.slice().reverse().sort((a,b)=>b.date.localeCompare(a.date)).map(event=>{
  const source=accounts[event.from]?.name,destination=accounts[event.to]?.name;
  const detail=[event.category,source,destination].filter(Boolean).join(' · ');
  const searchable=(event.concept+' '+detail).toLocaleLowerCase('es-CO');
  return {event,detail,searchable};
 });
 function show(){
  for(const tab of filters.querySelectorAll('button'))tab.setAttribute('aria-pressed',String(tab.dataset.type===selection));
  const query=search.value.trim().toLocaleLowerCase('es-CO');
  list.replaceChildren();
  let previousDate;
  for(const {event,detail,searchable} of indexed){
   if(selection&&event.type!==selection||query&&!searchable.includes(query))continue;
   if(previousDate!==event.date){
    list.append(el('h2',event.date));
    previousDate=event.date;
   }
   const item=el('article',undefined,'android-movement');
   const icon=el('span',undefined,'android-movement-icon');
   icon.append(menuIcon(event.type==='transfer'?'movements':event.type==='income'?'accounts':'credit'));
   const description=el('span');
   description.append(el('strong',event.concept),el('small',detail));
   const sign=event.type==='expense'?'− ':event.type==='income'?'+ ':'';
   const amount=el('strong',sign+money(event.amount),'android-movement-'+event.type);
   item.append(icon,description,amount);
   if(!event.financialClass||['income','expense','transfer'].includes(event.financialClass)){
    const options=el('details');
    options.append(el('summary','Opciones'),actions(button('Duplicar',()=>movement(event.type,event),'secondary'),
     button('Guardar plantilla',()=>opsUI().template(event),'secondary')));
    item.append(options);
   }
   list.append(item);
  }
  if(!list.childNodes.length)list.append(el('p','No hay movimientos para estos filtros.','empty'));
 }
 for(const [type,label] of tabs){
  const tab=button(label,()=>{selection=type;show();},'secondary');
  tab.dataset.type=type;
  filters.append(tab);
 }
 search.addEventListener('input',show);
 const add=button('+',openAndroidMovementTypes,'android-movement-add');
 add.setAttribute('aria-label','Nuevo movimiento');
 panel.append(filters,search,list,add);
 target.append(panel);
 show();
}

function identityHeader(){const u=session().user,name=u.name||'Mi cuenta',summary=$('userIdentity');summary.replaceChildren();const avatar=el('span',(u.name||u.email).split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase(),'user-avatar');avatar.style.backgroundColor=u.avatarColor;avatar.setAttribute('aria-hidden','true');summary.append(avatar,el('span',name));summary.title=u.email;}
function editAccount(id){const account=state().bank.accounts[id],effective=account.opening+MF_SAFETY.sum((state().bank.openingAdjustments||[]).filter(a=>a.accountId===id).map(a=>a.delta))+MF_SAFETY.sum(state().bank.events.filter(e=>e.financialClass==='opening_adjustment'&&e.adjustedAccount===id).map(e=>e.type==='income'?e.amount:-e.amount));form('Editar cuenta',[field('name','Nombre','text',account.name),field('subtype','Tipo','select',account.subtype||'bank',[['bank','Bancaria'],['cash','Efectivo']]),field('opening','Saldo inicial COP','number',effective),field('defaultUse','Cuenta predeterminada para','select',account.defaultIncome&&account.defaultExpense?'both':account.defaultIncome?'income':account.defaultExpense?'expense':'none',[['none','Ninguna'],['income','Ingresos'],['expense','Gastos'],['both','Ingresos y gastos']]),{...field('reason','Motivo de la corrección de saldo','text',''),required:false}],async d=>{const name=d.name.trim();if(!name)throw Error('Indica el nombre');if(Object.values(state().bank.accounts).some(a=>a.id!==id&&a.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('Ya existe una cuenta con ese nombre');const correction=d.opening!==effective;if(correction&&d.reason.trim().length<15)throw Error('Explica el motivo de la corrección de saldo (al menos15caracteres)');if(correction&&!await confirmInside('Confirmar operación','Se conservarán el saldo original y los movimientos. Se registrará una corrección trazable del saldo inicial. ¿Continuar?'))return;const key=uid();await commit(s=>{const bank=clone(s.bank);bank.accounts[id]={...bank.accounts[id],name,subtype:d.subtype};if(bank.accounts[id].hidden&&d.defaultUse!=='none')throw Error('Desoculta la cuenta antes de usarla como predeterminada');for(const [key,use]of [['defaultIncome','income'],['defaultExpense','expense']]){if(d.defaultUse===use||d.defaultUse==='both')for(const a of Object.values(bank.accounts))a[key]=a.id===id;else bank.accounts[id][key]=false;}let next=E.replaceBank(s,bank);if(correction)next=E.adjustOpening(next,{id:key,key,accountId:id,target:d.opening,reason:d.reason.trim(),date:today()}).state;return next;});});}
function categoryOptions(type){const c=read('catalogs').categories;return c.filter(x=>x.active!==false&&(!type||!x.type||x.type===type)).map(x=>{const parent=c.find(p=>p.id===x.parent),name=x.name||x,path=parent?parent.name+' / '+name:name;return [path,(x.type?x.type+' · ':'')+path];});}
function catalogBackup(c){return {...c,previous_catalog:{categories:clone(c.categories),people:clone(c.people),bills:clone(c.bills),createdAt:new Date().toISOString()}};}
function beneficiaryGroups(c){return c.categories.filter(x=>x.active!==false&&!x.parent).map(x=>[x.id,x.name]);}
function beneficiaryCategoryName(cat,person){const id=person?.categoryId;return cat.categories.find(x=>x.id===id)?.name||'Sin clasificar (anterior)';}
function editCatalog(kind,index){const c=read('catalogs'),item=c[kind][index],name=item.name||item;form('Editar '+({categories:'categoría',people:'beneficiario',bills:'concepto'}[kind]),[field('name','Nombre','text',name),...(kind==='people'?[field('categoryId','Grupo del beneficiario','select',item.categoryId||'',[['','Seleccionar grupo'],...beneficiaryGroups(c)])]:[])],d=>{const nextName=d.name.trim();if(!nextName)throw Error('Indica el nombre');if(c[kind].some((v,i)=>i!==index&&(v.name||v).toLocaleLowerCase()===nextName.toLocaleLowerCase()&&(v.parent||null)===(item.parent||null)&&(v.type||null)===(item.type||null)))throw Error('Ya existe ese nombre en el mismo grupo');const next=catalogBackup(c);if(kind==='people'&&!d.categoryId)throw Error('Selecciona la categoría del beneficiario');next[kind][index]=typeof item==='string'?{id:uid(),name:nextName,active:true,...(kind==='people'?{categoryId:d.categoryId}:{})}:{...item,name:nextName,...(kind==='people'?{categoryId:d.categoryId}:{})};save('catalogs',next);return 'Nombre actualizado. Los movimientos históricos conservan su descripción original.';});}
async function removeCatalog(kind,index){const epoch=session().epoch,c=read('catalogs'),item=c[kind][index],group=[item,...(kind==='categories'?c.categories.filter(x=>x.parent===item.id):[])],values=group.flatMap(x=>typeof x==='string'?[x]:[x.id,x.name].filter(Boolean)),used=JSON.stringify([state(),read('planning'),read('reminders'),c.bills]);if(values.some(name=>used.includes(JSON.stringify(name))))throw Error('Está referenciado por movimientos o planificación. Puedes editarlo o desactivarlo sin alterar el historial.');if(!await confirmInside('Eliminar elemento del catálogo','Se conservará una copia del catálogo anterior. ¿Continuar?'))return;if(session().epoch!==epoch||JSON.stringify(read('catalogs'))!==JSON.stringify(c)||JSON.stringify([state(),read('planning'),read('reminders'),c.bills])!==used)throw Error('La información cambió. Revisa el elemento antes de eliminarlo.');const next=catalogBackup(c);next[kind]=next[kind].filter((x,i)=>kind==='categories'?!group.includes(x):i!==index);save('catalogs',next);render();}
function toggleCatalog(kind,index){const c=catalogBackup(read('catalogs')),item=c[kind][index];c[kind][index]=typeof item==='string'?{id:uid(),name:item,active:false}:{...item,active:item.active===false};save('catalogs',c);render();}
async function restoreCatalog(){const epoch=session().epoch,c=read('catalogs');if(!c.previous_catalog)throw Error('No hay una edición anterior disponible');if(!await confirmInside('Restaurar catálogo','Se recuperará la versión anterior del catálogo. ¿Continuar?'))return;if(session().epoch!==epoch||JSON.stringify(read('catalogs'))!==JSON.stringify(c))throw Error('El catálogo cambió. Vuelve a consultar la versión disponible.');const prior=c.previous_catalog,next=catalogBackup(c);for(const k of ['categories','people','bills'])next[k]=clone(prior[k]);save('catalogs',next);render();}
function notificationSettings(){const prefs=read('preferences');form('Configurar notificaciones',[field('notificationDays','Ocultar leídas después de','select',prefs.notificationDays,[[1,'1 día'],[3,'3 días'],[5,'5 días']]),field('notificationLeadDays','Anticipación de vencimientos','select',prefs.notificationLeadDays??7,[[0,'El día del vencimiento'],[1,'1 día'],[3,'3 días'],[7,'7 días'],[15,'15 días']]),field('coverageLeadDays','Anticipación de alertas de cobertura','select',prefs.coverageLeadDays??3,[[1,'1 día'],[3,'3 días'],[7,'7 días'],[15,'15 días']]),field('nativeEnabled','Avisos Android en dispositivos vinculados','select',String(prefs.nativeNotifications?.enabled!==false),[['true','Activados'],['false','Desactivados']]),field('nativePrivacy','Pantalla de bloqueo','select',prefs.nativeNotifications?.privacy||'private',[['private','Aviso genérico sin información financiera'],['hidden','Ocultar completamente']]),field('quietEnabled','Horario de silencio','select',String(prefs.nativeNotifications?.quietEnabled||false),[['false','Desactivado'],['true','Activado']]),field('quietStart','Silencio desde (hora local)','number',prefs.nativeNotifications?.quietStart??22),field('quietEnd','Silencio hasta (hora local)','number',prefs.nativeNotifications?.quietEnd??7),field('native_obligations',"Obligaciones y vencimientos",'select',String(prefs.nativeNotifications?.types?.obligations!==false),[['true','Activados'],['false','Desactivados']]),field('native_credit',"Tarjetas de crédito",'select',String(prefs.nativeNotifications?.types?.credit!==false),[['true','Activados'],['false','Desactivados']]),field('native_loans',"Préstamos recibidos",'select',String(prefs.nativeNotifications?.types?.loans!==false),[['true','Activados'],['false','Desactivados']]),field('native_receivables',"Cobros de préstamos otorgados",'select',String(prefs.nativeNotifications?.types?.receivables!==false),[['true','Activados'],['false','Desactivados']]),field('native_subscriptions',"Suscripciones",'select',String(prefs.nativeNotifications?.types?.subscriptions!==false),[['true','Activados'],['false','Desactivados']]),field('native_income',"Ingresos esperados",'select',String(prefs.nativeNotifications?.types?.income!==false),[['true','Activados'],['false','Desactivados']]),field('native_budgets',"Presupuestos",'select',String(prefs.nativeNotifications?.types?.budgets!==false),[['true','Activados'],['false','Desactivados']]),field('native_goals',"Metas y ahorros",'select',String(prefs.nativeNotifications?.types?.goals!==false),[['true','Activados'],['false','Desactivados']]),field('native_coverage',"Fondos insuficientes",'select',String(prefs.nativeNotifications?.types?.coverage!==false),[['true','Activados'],['false','Desactivados']]),field('native_backupSuccess',"Respaldos exitosos",'select',String(prefs.nativeNotifications?.types?.backupSuccess!==false),[['true','Activados'],['false','Desactivados']]),field('native_backupFailure',"Fallos de respaldo",'select',String(prefs.nativeNotifications?.types?.backupFailure!==false),[['true','Activados'],['false','Desactivados']]),field('native_sync',"Problemas de sincronización",'select',String(prefs.nativeNotifications?.types?.sync!==false),[['true','Activados'],['false','Desactivados']]),field('native_other',"Otros avisos",'select',String(prefs.nativeNotifications?.types?.other!==false),[['true','Activados'],['false','Desactivados']])],d=>save('preferences',{...prefs,notificationDays:Number(d.notificationDays),notificationLeadDays:Number(d.notificationLeadDays),coverageLeadDays:Number(d.coverageLeadDays),nativeNotifications:{enabled:d.nativeEnabled==='true',privacy:d.nativePrivacy,quietEnabled:d.quietEnabled==='true',quietStart:Math.min(23,Math.max(0,Number(d.quietStart))),quietEnd:Math.min(23,Math.max(0,Number(d.quietEnd))),types:Object.fromEntries(["obligations","credit","loans","receivables","subscriptions","income","budgets","goals","coverage","backupSuccess","backupFailure","sync","other"].map(id=>[id,d['native_'+id]==='true']))}}));}
function remoteBackupSettings(){const prefs=read('preferences'),cfg={frequency:'daily',hour:2,weekday:0,monthday:1,retentionDays:30,retentionEnabled:false,...prefs.backupSettings};form('Configurar respaldo automático',[field('frequency','Frecuencia','select',cfg.frequency,[['daily','Diaria'],['weekly','Semanal'],['monthly','Mensual']]),field('hour','Hora de Colombia','select',cfg.hour,Array.from({length:24},(_,h)=>[h,String(h).padStart(2,'0')+':00'])),field('weekday','Día semanal (solo frecuencia semanal)','select',cfg.weekday,[[0,'Lunes'],[1,'Martes'],[2,'Miércoles'],[3,'Jueves'],[4,'Viernes'],[5,'Sábado'],[6,'Domingo']]),{...field('monthday','Día del mes (se ajusta al último día)','number',cfg.monthday),min:1,max:31},field('retentionDays','Conservar al menos durante','select',cfg.retentionDays,[[7,'7 días'],[14,'14 días'],[30,'30 días'],[60,'60 días'],[90,'90 días'],[365,'365 días']]),field('retentionEnabled','Copias antiguas verificadas','select',cfg.retentionEnabled?'yes':'no',[['no','Conservar todas'],['yes','Enviar a Papelera; conservar las dos últimas verificadas']])],d=>{const backupSettings={frequency:d.frequency,hour:Number(d.hour),weekday:Number(d.weekday),monthday:Number(d.monthday),retentionDays:Number(d.retentionDays),retentionEnabled:d.retentionEnabled==='yes'};if(backupSettings.retentionEnabled&&!cfg.retentionEnabled&&!confirm('Solo las copias antiguas verificadas se enviarán a la Papelera recuperable de Google Drive, conservando al menos las dos últimas verificadas. Nunca se eliminan permanentemente. ¿Aplicar esta retención?'))return;save('preferences',{...prefs,backupSettings});});}
function backupSettings(){const prefs=read('preferences');form('Recordatorio de copia personal',[field('backupReminderDays','Recordarme descargar una copia','select',prefs.backupReminderDays??7,[[0,'Desactivado'],[1,'Cada día'],[7,'Cada semana'],[30,'Cada mes']])],d=>save('preferences',{...prefs,backupReminderDays:Number(d.backupReminderDays)}));}
function backupReminder(){const prefs=read('preferences'),days=prefs.backupReminderDays??7,last=Date.parse(prefs.lastBackupAt||0);if(days>0&&(!Number.isFinite(last)||Date.now()-last>=days*86400000))return el('p','Tienes pendiente descargar una copia personal cifrada. Este recordatorio no cambia el respaldo automático.','notice');return null;}

function addAccount(){form('Nueva cuenta',[field('name','Nombre'),field('subtype','Tipo','select','bank',[['bank','Bancaria'],['cash','Efectivo']]),field('opening','Saldo inicial COP','number',0)],async d=>{await commit(s=>{if(Object.values(s.bank.accounts).some(a=>a.name.trim().toLocaleLowerCase()===d.name.trim().toLocaleLowerCase()))throw Error('Ya existe una cuenta con ese nombre');const b=clone(s.bank),id=uid();b.accounts[id]={id,name:d.name.trim(),kind:'asset',subtype:d.subtype,opening:d.opening};return E.replaceBank(s,b);});});}
function adjustAccount(id){const s=state(),effective=s.bank.accounts[id].opening+MF_SAFETY.sum((s.bank.openingAdjustments||[]).filter(a=>a.accountId===id).map(a=>a.delta))+MF_SAFETY.sum(s.bank.events.filter(e=>e.financialClass==='opening_adjustment'&&e.adjustedAccount===id).map(e=>e.type==='income'?e.amount:-e.amount));form('Corrección controlada del saldo inicial',[field('opening','Saldo inicial correcto COP','number',effective),field('reason','Motivo detallado de la corrección')],async d=>{if(!await confirmInside('Confirmar operación','Se conservará el saldo original y se registrará una corrección trazable. No se contará como ingreso o gasto del mes. ¿Confirmas?'))return;const key=uid();await commit(s=>E.adjustOpening(s,{id:key,key,accountId:id,target:d.opening,reason:d.reason,date:today()}).state);});}
function addCard(){form('Nueva tarjeta',[field('name','Nombre'),field('limit','Cupo COP','number',''),{...field('cutDay','Día de corte','number',15),min:1,max:31},{...field('payDay','Día de pago','number',5),min:1,max:31}],async d=>{const id=uid();await commit(s=>E.addCard(s,{id,name:d.name,limit:d.limit}));const prefs=read('preferences');prefs.creditDates={...(prefs.creditDates||{}),[id]:{cutDay:d.cutDay,payDay:d.payDay}};try{save('preferences',prefs);}catch{return 'La tarjeta quedó creada. No la repitas; configura sus fechas desde Corte y pago.';}});}
function addLoan(){form('Nuevo préstamo',[field('name','Nombre'),field('original','Capital original COP','number',''),field('principal','Capital pendiente COP','number',''),{...field('terms','Cuotas totales','number',12),min:1},{...field('paidTerms','Cuotas pagadas','number',0),min:0},field('funding','Tratamiento del dinero','select','existing',[['existing','Registrar deuda existente; no mover dinero'],['new','Préstamo nuevo; recibir capital en cuenta']]),{...field('accountId','Cuenta de desembolso o pago previsto','select','',[['','Sin asignar'],...accountOptions()]),required:false},{...field('firstDue','Próximo pago previsto','date',''),required:false},field('interest','Interés por cuota COP','number',0),field('insurance','Seguro por cuota COP','number',0),field('management','Otros cargos por cuota COP','number',0),...opsUI().amortizationFields()],d=>commit(s=>{const id=uid();let next=E.addLoan(s,{id,name:d.name,original:d.original,principal:d.principal,terms:d.terms,paidTerms:d.paidTerms});if(d.funding==='new'){if(!d.accountId||d.principal!==d.original||d.paidTerms!==0)throw Error('Un desembolso nuevo requiere cuenta, capital completo y cero cuotas pagadas');const cash=uid();next=E.postBank(next,{id:cash,key:cash,date:today(),type:'income',to:d.accountId,amount:d.original,concept:('Desembolso: '+d.name).slice(0,100),financialClass:'financing_principal',loanId:id}).state;}if(!d.firstDue&&(d.method!=='constant'||Number(d.rate)))throw Error('Indica el vencimiento de la primera cuota del plan');if(d.firstDue&&d.principal){const terms=Math.max(1,d.terms-d.paidTerms),contract=MF_OPERATIONS.receivableFinancing(d,d.principal,terms);const w=MF_OPERATIONS.workspace(next);w.contracts.push({id:uid(),targetId:id,productId:id,kind:'loan',from:today(),firstDue:d.firstDue,terms,method:contract.method,rate:contract.rate,unit:contract.unit,manual:d.manual,manualRows:contract.method==='manual'?contract.planRows:null,interestBasis:contract.rate&&Number(String(contract.rate).replace(',','.'))?'effective':'fixed-cop',paidTermsAtChange:d.paidTerms,principalAtChange:d.principal,accountId:d.accountId||null,interest:d.interest,insurance:d.insurance,management:d.management});next=MF_OPERATIONS.saveWorkspace(next,w,E);}return next;}));}
function editCard(card){
 const balance=MF49_LEDGER.cardBalance(card);
 form('Editar tarjeta de crédito',[
  field('name','Nombre de la tarjeta','text',card.name),
  field('limit','Cupo autorizado COP (vacío = sin límite)','text',card.limit===null?'':String(card.limit))
 ],async d=>{
  const limit=d.limit.trim()===''?null:Number(d.limit);
  if(!d.name.trim()||(limit!==null&&(!Number.isSafeInteger(limit)||limit<balance)))throw Error('Revisa el nombre y el cupo; no puede ser inferior a la deuda vigente.');
  await commit(current=>{
   const debt=clone(current.debt),record=debt.cards.find(c=>c.id===card.id);
   if(!record)throw Error('La tarjeta cambió durante la edición');
   record.name=d.name.trim();record.limit=limit;
   return E.check({...current,debt});
  });
 });
}
function editReceivedLoan(loan){
 form('Editar préstamo recibido',[
  field('name','Nombre del préstamo','text',loan.name)
 ],async d=>{
  if(!d.name.trim())throw Error('Indica el nombre');
  await commit(current=>{
   const debt=clone(current.debt),record=debt.loans.find(l=>l.id===loan.id);
   if(!record)throw Error('El préstamo cambió durante la edición');
   record.name=d.name.trim();
   return E.check({...current,debt});
  });
 });
}
function renderAndroidCreditCard(card, owed, dates){
 const section=el('section',undefined,'card android-credit-card');
 const heading=el('header',undefined,'android-credit-heading');
 heading.append(menuIcon('credit'),el('h3',card.name),el('span',card.limit===null?'Sin cupo definido':'Cupo: '+money(card.limit)));
 section.append(heading);
 if(card.limit!==null&&card.limit>0){
  const used=el('progress');
  used.max=card.limit;
  used.value=Math.min(card.limit,owed);
  used.setAttribute('aria-label','Cupo utilizado');
  section.append(used);
 }
 const metrics=el('dl');
 const active=card.purchases.filter(p=>p.active);
 const pairs=[['Utilizado',money(owed)],['Disponible',card.limit===null?'Sin límite':money(card.limit-owed)],
  ['Fecha de corte',dates?'Día '+dates.cutDay:'Sin configurar'],['Fecha de pago',dates?'Día '+dates.payDay:'Sin configurar'],
  ['Cuotas activas',String(active.filter(p=>p.terms>p.paid).length)]];
 for(const [label,value] of pairs)metrics.append(el('dt',label),el('dd',value));
 section.append(metrics);
 const groups=[
  ['Movimientos','movements',actions(button('Compra',()=>purchase(card)))],
  ['Cuotas','schedules',table(['Compra','Cuotas restantes','Pendiente'],active.map(p=>[p.name,p.terms-p.paid,money(MF49_LEDGER.outstanding(p))]))],
  ['Pagos','accounts',actions(button('Pagar cuota',()=>payDebt(card,'card_payment'),'secondary'),button('Unificar saldo',()=>unifyCard(card),'secondary'))],
  ['Configuración','settings',actions(button('Editar tarjeta',()=>editCard(card),'secondary'),button('Intereses y cuota de manejo',()=>opsUI().creditTerms(card),'secondary'),button('Corte y pago',()=>creditDates(card),'secondary'))]
 ];
 for(const [label,icon,content] of groups){
  const detail=el('details'),summary=el('summary');
  summary.append(menuIcon(icon),el('span',label));
  detail.append(summary,content);
  section.append(detail);
 }
 return section;
}
function creditDates(card){const prefs=read('preferences'),dates=prefs.creditDates?.[card.id]||{};form('Fechas de corte y pago',[{...field('cutDay','Día de corte','number',dates.cutDay||15),min:1,max:31},{...field('payDay','Día de pago','number',dates.payDay||5),min:1,max:31}],d=>save('preferences',{...prefs,creditDates:{...(prefs.creditDates||{}),[card.id]:d}}));}
function unifyCard(card){
 const origins=card.purchases.filter(p=>p.active&&MF49_LEDGER.outstanding(p)>0);
 if(!origins.length)throw Error('No hay saldos pendientes para unificar');
 form('Unificar saldo de tarjeta',[field('amount','Capital del acuerdo COP','number',MF49_LEDGER.cardBalance(card)),
  {...field('terms','Cuotas del acuerdo','number',12),min:1,max:600},...opsUI().amortizationFields(),
  field('useCardRate','Interés del acuerdo','select','yes',[['yes','Usar tasa de la tarjeta'],['no','Usar tasa del acuerdo']]),
  field('reason','Motivo detallado del acuerdo')],async data=>{
  const {method,rate,unit,manual,useCardRate,...record}=data;
  if(record.reason.trim().length<15)throw Error('Explica el acuerdo en al menos 15 caracteres');
  if(!await confirmInside('Confirmar operación','Se conservarán las compras y el acuerdo en el historial. No se descontará efectivo. ¿Confirmas?'))return;
  const id=uid(),purchaseId=uid(),date=today();
  await commit(book=>{
   const next=E.postDebt(book,{...record,id,key:id,date,kind:'card_unify',cardId:card.id,purchaseId,
    originIds:origins.map(item=>item.id),confirmed:true}).state;
   return initializeCardTerms(next,card.id,purchaseId,date,record.amount,record.terms,0,{method,rate,unit,manual,useCardRate});
  });
 });
}

function initializeCardTerms(book,cardId,purchaseId,date,amount,terms,paid,{method,rate,unit,manual,useCardRate}){
 const remaining=amount-MF_SAFETY.allocated(amount,paid,terms);
 if(!remaining||method==='constant'&&useCardRate==='yes')return book;
 const contract=MF_OPERATIONS.receivableFinancing({method,rate:useCardRate==='yes'?0:rate,unit,manual},remaining,terms-paid);
 const workspace=MF_OPERATIONS.workspace(book);
 workspace.contracts.push({id:uid(),targetId:purchaseId,productId:cardId,kind:'purchase',from:date,firstDue:date,
  method,rate:contract.rate,unit:contract.unit,manual,manualRows:method==='manual'?contract.planRows:null,
  interestBasis:useCardRate==='yes'?'inherit':'effective',paidTermsAtChange:paid,principalAtChange:remaining});
 return MF_OPERATIONS.saveWorkspace(book,workspace,E);
}

function purchase(card){
 form('Compra con tarjeta',[field('name','Concepto'),field('date','Fecha','date',today()),
  field('amount','Importe COP','number',''),{...field('terms','Número de cuotas','number',1),min:1,max:600},
  {...field('paid','Cuotas ya pagadas','number',0),min:0},field('category','Categoría'),
  ...opsUI().amortizationFields(),
  field('useCardRate','Interés de la compra','select','yes',[['yes','Usar tasa de la tarjeta'],['no','Usar tasa de esta compra']])],
 data=>commit(book=>{
  const {method,rate,unit,manual,useCardRate,...record}=data;
  const id=uid(),purchaseId=uid();
  const next=E.postDebt(book,{...record,id,key:id,kind:'card_purchase',cardId:card.id,purchaseId}).state;
  return initializeCardTerms(next,card.id,purchaseId,data.date,data.amount,data.terms,data.paid,{method,rate,unit,manual,useCardRate});
 }));
}

function payDebt(product,kind){
 const card=kind==='card_payment';
 const fields=[field('accountId','Cuenta de pago','select','',accountOptions()),field('date','Fecha real','date',today()),
  {...field('dueDate','Vencimiento de la cuota que cubre este abono (opcional)','date',''),required:false},
  ...(card?[field('purchaseId','Compra','select','',product.purchases.filter(p=>p.active&&p.paid<p.terms)
   .map(p=>[p.id,p.name+' · '+(p.terms-p.paid)+' cuotas'])),
   {...field('paidTerms','Cuotas pagadas al terminar este pago','number',(product.purchases.find(p=>p.active&&p.paid<p.terms)?.paid||0)+1),min:0},
   {...field('actualCapital','Capital real COP (si difiere del programado)','number',''),required:false}]:
   [field('capital','Capital COP','number',''),
    {...field('paidTerms','Cuotas pagadas al terminar este pago','number',Math.min(product.paidTerms+1,product.terms)),
     min:product.paidTerms,max:product.terms}]),
  field('interest','Intereses COP','number',0),
  field('insurance','Seguro COP','number',0),field('management','Cuota de manejo COP','number',0),
  field('fees','Otros cargos COP','number',0),field('reason','Concepto del pago')];
 form(card?'Pago de tarjeta':'Pago de préstamo',fields,async data=>{
  const {insurance,management,fees:other,actualCapital,...payment}=data;
  const id=uid();
  const p={...payment,id,key:id,kind,confirmed:true,fees:insurance+management+other,
   feeDetails:{insurance,management,other}};
  if(card){
   const item=product.purchases.find(x=>x.id===data.purchaseId);
   if(!item)throw Error('Selecciona una compra pendiente');
   const paidTerms=data.paidTerms;
   if(!Number.isSafeInteger(paidTerms)||paidTerms<item.paid||paidTerms>item.terms)throw Error('Revisa el total de cuotas pagadas');
   const supplied=$('field-actualCapital').value!=='';
   const contractTerms=MF_OPERATIONS.workspace(state()).contracts
    .filter(version=>version.kind!=='installment_interest'&&version.targetId===item.id&&version.from<=(data.dueDate||data.date))
    .sort((a,b)=>b.from.localeCompare(a.from))[0];
   const actual=supplied||Object.hasOwn(item,'principalPaid')||['fixed','manual'].includes(contractTerms?.method);
   if(actual&&!supplied)throw Error('Indica el capital real de este abono, incluso si es cero');
   if(actual){const contract=await api.operationsContract();if(!contract?.authorized||!contract.card_actual_principal)throw Error('El servidor aún no admite el registro de capital real de tarjetas');}
   p.capital=actual?actualCapital:MF49_LEDGER.outstanding(item)-(item.amount-MF_SAFETY.allocated(item.amount,paidTerms,item.terms));
   p.cardId=product.id;
   p.allocations=[{purchaseId:item.id,paidTerms,capital:p.capital,...(actual?{actualPrincipal:true}:{})}];
  }else{
   p.loanId=product.id;p.settlement=data.capital===product.principal;
  }
  p.amount=p.capital+p.interest+p.fees;
  if(p.dueDate){
   const book=state();
   const prior=book.debt.entries.find(entry=>(entry.cardId||entry.loanId)===product.id&&entry.dueDate===p.dueDate&&entry.forecast);
   const currentMonth=today().slice(0,8)+'01';
   const row=prior||p.dueDate<currentMonth?null:opsUI().calendarRows(currentMonth,p.dueDate)
    .find(entry=>entry.recordId===product.id&&entry.date===p.dueDate&&entry.type==='expense');
   if(prior)p.forecast=prior.forecast;
   else if(row)p.forecast={capital:row.capital,interest:row.interest,charges:row.charges,total:row.amount};
  }
  if(!await confirmInside('Confirmar operación','Se descontará '+money(p.amount)+' una sola vez de la cuenta seleccionada. ¿Confirmas?'))return;
  await commit(book=>E.postDebt(book,p).state);
 });
}

function addSchedule(existing){form(existing?'Editar programación':'Nueva obligación o suscripción',[
 field('name','Nombre','text',existing?.name||''),field('kind','Clase','select',existing?.kind||'obligation',[['obligation','Obligación'],['subscription','Suscripción']]),field('amount','Importe COP','number',existing?.amount||''),field('accountId','Cuenta de origen de la obligación','select',existing?.accountId||defaultAccount('expense'),accountOptions()),field('date','Primer vencimiento','date',existing?.date||today()),field('type','Periodicidad','select',existing?.type||'monthly',[['once','Única'],['daily','Diaria'],['weekly','Semanal'],['monthly','Mensual'],['bimonthly','Bimestral'],['quarterly','Trimestral'],['semiannual','Semestral'],['yearly','Anual'],['custom','Personalizada']]),field('unit','Unidad personalizada','select',existing?.unit||'month',[['day','Días'],['week','Semanas'],['month','Meses'],['year','Años']]),{...field('every','Intervalo personalizado','number',existing?.every||1),min:1,max:120},{...field('effectiveFrom','Vigencia de los cambios de conceptos','date',existing?new Date(Date.parse(today()+'T12:00:00Z')+86400000).toISOString().slice(0,10):today()),required:!!existing},{...field('endDate','Fecha final opcional','date',existing?.endDate||''),required:false},{...field('parts','Conceptos: concepto | categoría | subcategoría | importe (una línea por concepto)','textarea',existing?.parts?.map(p=>[p.name,p.category||'Sin categoría',p.subcategory||'',p.amount].join(' | ')).join('\n')||''),required:false}
 ],d=>{const r={...existing,...d,id:existing?.id||uid()};r.parts=MF_OBLIGATION_PARTS.parse(d.parts||'',r.amount,uid(),existing?.parts||[]);MF_SCHEDULE_ENGINE.fromReminder(r);if(!Number.isSafeInteger(r.amount)||r.amount<=0)throw Error('Importe inválido');const previous=existing?.versions?.length?clone(existing.versions):existing?[{id:uid(),from:existing.date,total:existing.amount,parts:clone(existing.parts||[])}]:[];if(existing){if(existing.date!==d.date||existing.type!==d.type){if(state().bank.events.some(e=>e.obligationId===r.id))throw Error('Con pagos históricos, conserva el calendario; cancela hacia futuro y crea otra programación.');}const changed=existing.amount!==r.amount||!MF_OBLIGATION_PARTS.sameParts(existing.parts||[],r.parts);if(changed){if(d.effectiveFrom<=today())throw Error('Las nuevas tarifas se aplican a partir de una fecha futura, conservando los vencimientos históricos');if(previous.some(v=>v.from===d.effectiveFrom))throw Error('Ya existe una vigencia en esa fecha');previous.push({id:uid(),from:d.effectiveFrom,total:r.amount,parts:clone(r.parts)});}r.versions=previous;}else r.versions=[{id:uid(),from:r.date,total:r.amount,parts:clone(r.parts)}];delete r.effectiveFrom;const records=read('reminders'),i=records.findIndex(x=>x.id===r.id);if(i<0)records.push(r);else records[i]=r;save('reminders',records);});}


function notificationAction(n,action,extra={}){const intent=MF_NOTIFICATION_STATE.intent(n.id,action,session().owner,extra),records=read('notifications').map(x=>x.id===n.id?MF_NOTIFICATION_STATE.apply(x,intent):x);save('notifications',records);render();}
function localDateTime(date){return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function notificationActions(n){const row=actions(button(n.read?'Marcar sin leer':'Marcar leída',()=>notificationAction(n,n.read?'unread':'read'),'secondary'),button('Recordar mañana',()=>notificationAction(n,'snooze',{reminderAt:new Date(Date.now()+86400000).toISOString()}),'secondary'),button('Reprogramar',()=>form('Reprogramar recordatorio',[field('reminderAt','Recordar el','datetime-local',localDateTime(new Date(Date.now()+3600000)))],d=>notificationAction(n,'snooze',{reminderAt:new Date(d.reminderAt).toISOString()})),'secondary'));if(!(n.active&&(n.critical||n.kind==='critical')))row.append(button('Resolver aviso',async()=>{if(await confirmInside('Resolver aviso','Resolver este aviso no registra un pago ni atiende la obligación. ¿Continuar?'))await notificationAction(n,'resolve');},'secondary'),button('Cancelar aviso',async()=>{if(await confirmInside('Cancelar aviso','Se conservarán la obligación y sus movimientos. ¿Continuar?'))await notificationAction(n,'cancel');},'secondary'));return row;}
function reconcileNotifications(){if(!ready||locked)return;const records=read('reminders'),prefs=read('preferences'),book=state(),old=read('notifications'),next=clone(old),now=Date.now();
 const paid=(id,due)=>{const period=prefs.periods.find(p=>p.id==='due:'+id+':'+due);return (period?.baselinePaid||0)+MF_SAFETY.sum(book.bank.events.filter(e=>e.type==='expense'&&e.obligationId===id&&e.dueDate===due).map(e=>e.amount));};
 for(const notice of next.filter(n=>n.scheduleId&&n.dueDate)){const record=records.find(r=>r.id===notice.scheduleId),period=prefs.periods.find(p=>p.id==='due:'+notice.scheduleId+':'+notice.dueDate),inactive=!record||record.cancelled||record.paused||paid(record.id,notice.dueDate)>=(period?.billed??(MF_OBLIGATION_PARTS.version(record,notice.dueDate)?.total||record.amount));notice.sourceInactive=!!inactive;notice.active=!inactive;notice.attentionPending=!inactive;}
 for(const record of records)for(const due of MF_SCHEDULE_ENGINE.remindersForDay(MF_SCHEDULE_ENGINE.fromReminder(record),today())){const period=prefs.periods.find(p=>p.id==='due:'+record.id+':'+due.dueDate);if(paid(record.id,due.dueDate)>=(period?.billed??MF_OBLIGATION_PARTS.version(record,due.dueDate)?.total??record.amount))continue;const id='schedule:'+record.id+':'+due.dueDate,existing=next.find(n=>n.id===id),patch={title:record.name+' · vence '+due.dueDate,scheduleId:record.id,dueDate:due.dueDate,kind:due.type==='overdue'?'critical':'reminder',active:true,sourceInactive:false,attentionPending:true};if(existing)Object.assign(existing,patch);else next.push({id,...patch,read:false,readAt:null,createdAt:new Date(now).toISOString()});}
 // Cards, loans, expected income and collections reuse the same authoritative financial calendar.
 const calendarFrom=new Date(now-30*86400000).toISOString().slice(0,10),calendarTo=new Date(now+179*86400000).toISOString().slice(0,10),calendarNotices=opsUI().calendarRows(calendarFrom,calendarTo).filter(e=>e.module!=='schedules'&&!e.notificationsPaused),calendarIds=new Set(calendarNotices.map(e=>'calendar:'+e.id));for(const prior of next.filter(n=>n.calendarManaged&&!calendarIds.has(n.id))){prior.active=false;prior.attentionPending=false;prior.sourceInactive=true;}for(const event of calendarNotices){const id='calendar:'+event.id,type=event.type==='collection'?'receivables':event.module==='credit'?(event.id.startsWith('loan:')?'loans':'credit'):event.type==='income'?'income':'other',pending=event.type!=='cut',overdue=pending&&event.date<today(),activationAt=new Date(Date.parse(event.date+'T09:00:00-05:00')-(prefs.notificationLeadDays??7)*86400000).toISOString(),patch={title:event.name+' — '+event.date,calendarManaged:true,sourceEventId:event.id,dueDate:event.date,module:event.module,nativeType:type,kind:overdue?'critical':'reminder',active:true,sourceInactive:false,attentionPending:pending,activationAt},prior=next.find(n=>n.id===id);if(prior)Object.assign(prior,patch);else next.push({id,...patch,read:false,readAt:null,createdAt:new Date(now).toISOString()});}
 // The existing schedule engine produces future occurrences; the shared notice is their sole delivery state.
 const noticeEnd=new Date(now+179*86400000).toISOString().slice(0,10);for(const record of records){const schedule=MF_SCHEDULE_ENGINE.fromReminder(record);if(schedule.status!=='active')continue;for(const date of MF_SCHEDULE_ENGINE.dueDates(schedule,today(),noticeEnd,500)){const total=prefs.periods.find(p=>p.id==='due:'+record.id+':'+date)?.billed??MF_OBLIGATION_PARTS.version(record,date)?.total??record.amount;if(paid(record.id,date)>=total)continue;const id='schedule:'+record.id+':'+date;const activationAt=new Date(Date.parse(date+'T09:00:00-05:00')-(prefs.notificationLeadDays??7)*86400000).toISOString(),prior=next.find(n=>n.id===id);if(prior){if(!prior.read&&!prior.reminderAt&&date>today())prior.activationAt=activationAt;continue;}next.push({id,title:record.name+' — vence '+date,scheduleId:record.id,dueDate:date,module:'schedules',nativeType:record.kind==='subscription'?'subscriptions':'obligations',activationAt,kind:'reminder',active:true,sourceInactive:false,attentionPending:true,read:false,readAt:null,createdAt:new Date(now).toISOString()});}}
 for(const n of next.filter(n=>n.coverageWarning)){n.active=false;n.attentionPending=false;n.sourceInactive=true;}const horizon=new Date(Date.parse(today()+'T12:00:00Z')+(prefs.coverageLeadDays??3)*86400000).toISOString().slice(0,10);for(const row of coverageRows().filter(x=>x.accountId&&x.missing>0&&x.due<=horizon)){const id='coverage:'+row.id,patch={title:'Faltan '+money(row.missing)+' en '+book.bank.accounts[row.accountId].name+' para '+row.r.name+' ('+row.due+')',coverageWarning:true,kind:'critical',active:true,sourceInactive:false,attentionPending:true,scheduleId:row.r.id,dueDate:row.due};const n=next.find(n=>n.id===id);if(n)Object.assign(n,patch);else next.push({id,...patch,read:false,readAt:null,createdAt:new Date(now).toISOString()});}
 if(window.MF_PREVENTIVE_ALERTS){const start=new Date(now-30*86400000).toISOString().slice(0,10),end=new Date(now+(prefs.coverageLeadDays??3)*86400000).toISOString().slice(0,10),calendar=opsUI().calendarRows(start,end),generated=MF_PREVENTIVE_ALERTS.derive({book,planning:read('planning'),calendar,from:today(),to:end,money,events:E.reportingEvents(book)}),active=new Set(generated.map(n=>n.id));for(const old of next.filter(n=>n.preventive&&!active.has(n.id))){old.active=false;old.attentionPending=false;old.sourceInactive=true;}for(const notice of generated){const prior=next.find(n=>n.id===notice.id);if(prior)Object.assign(prior,notice);else next.push({...notice,read:false,readAt:null,createdAt:new Date(now).toISOString()});}}
 const kept=next.filter(n=>MF_NOTIFICATION_STATE.control(n)||n.attentionPending||n.financialPending||n.active&&n.kind==='critical'||!n.createdAt||now-Date.parse(n.createdAt)<=30*86400000);
 // The read-retention preference affects display. Publish generated and retired sources.
 if(JSON.stringify(kept)!==JSON.stringify(old))save('notifications',kept);
}
function agendaRows(range={}){const records=read('reminders'),prefs=read('preferences'),events=state().bank.events,from=range.from||new Date(Date.parse(today()+'T12:00:00Z')-30*86400000).toISOString().slice(0,10),to=range.to||new Date(Date.parse(today()+'T12:00:00Z')+60*86400000).toISOString().slice(0,10),rows=[];for(const r of records)for(const due of MF_SCHEDULE_ENGINE.dueDates(MF_SCHEDULE_ENGINE.fromReminder(r),from,to,200)){const id='due:'+r.id+':'+due,period=prefs.periods.find(p=>p.id===id),v=MF_OBLIGATION_PARTS.version(r,due)||(!r.versions?.length?{total:r.amount,parts:r.parts||[]}:null);if(!v)continue;const payments=events.filter(e=>e.type==='expense'&&e.obligationId===r.id&&e.dueDate===due),paid=(period?.baselinePaid||0)+MF_SAFETY.sum(payments.map(e=>e.amount)),parts=MF_OBLIGATION_PARTS.normalize(period?.partsBilled||period?.partsSnapshot||v.parts,read('catalogs').categories,r.id+':'+(v.id||v.from||due)),total=period?.billed??period?.estimated??v.total;rows.push({id,r,due,period,paid,total,estimated:period?.estimated??v.total,parts,payments,versionId:v.id||null});}return rows.sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));}

function savePeriod(item,patch){const prefs=read('preferences'),prior=prefs.periods.find(p=>p.id===item.id),period={...prior,id:item.id,billId:item.r.id,dueDate:item.due,versionId:prior?.versionId||item.versionId,estimated:prior?.estimated??item.estimated,paid:item.paid,billed:prior?.billed??null,status:item.paid>=item.total?'pagada':item.paid?'parcial':'pendiente',baselinePaid:prior?.baselinePaid||0,partsSnapshot:prior?.partsSnapshot||clone(item.parts),...patch};period.events=[...(prior?.events||[]),{at:new Date().toISOString(),kind:patch.eventKind||'actualización',billed:period.billed,paid:period.paid}];delete period.eventKind;const i=prefs.periods.findIndex(p=>p.id===item.id);if(i<0)prefs.periods.push(period);else prefs.periods[i]=period;save('preferences',prefs);}
function invoiceDue(item){form('Facturar vencimiento',[field('billed','Importe facturado COP','number',item.total),...(item.parts.length?[field('parts','Conceptos facturados: concepto | categoría | subcategoría | importe','textarea',item.parts.map(p=>[p.name,p.category,p.subcategory,p.amount].join(' | ')).join('\n'))]:[])],d=>{if(d.billed<item.paid)throw Error('La factura no puede ser inferior a lo pagado');const parts=item.parts.length?MF_OBLIGATION_PARTS.parse(d.parts,d.billed,uid(),item.parts):[];if(parts.length&&MF_OBLIGATION_PARTS.status(parts,item.payments,item.period?.baselinePartAllocations).some(p=>p.paid>p.amount))throw Error('Un concepto facturado no puede quedar por debajo de sus pagos');savePeriod(item,{billed:d.billed,partsBilled:parts,status:item.paid===d.billed?'pagada':item.paid?'parcial':'pendiente',eventKind:'facturación'});});}
function componentStatus(item){return MF_OBLIGATION_PARTS.status(item.parts,item.payments,item.period?.baselinePartAllocations);}
function detailDue(item){let dialog=$('obligationDetail');if(!dialog){dialog=el('dialog');dialog.id='obligationDetail';document.body.append(dialog);}dialog.replaceChildren();dialog.append(el('h2',item.r.name+' · '+item.due),el('p','Previsto: '+money(item.estimated)+' · Facturado/exigible: '+money(item.total)+' · Pagado: '+money(item.paid)),table(['Concepto','Categoría / subcategoría','Importe','Cubierto','Pendiente'],componentStatus(item).map(p=>[p.name,p.categoryPath,money(p.amount),money(p.paid),money(p.remaining)])));const assigned=MF_SAFETY.sum(componentStatus(item).map(p=>p.paid));if(item.parts.length&&assigned<item.paid)dialog.append(el('p','Hay pagos históricos sin asignación por concepto: '+money(item.paid-assigned)+'. No se inventará su distribución.'),button('Asignar pagos históricos a conceptos',()=>{dialog.close();assignPastParts(item);}));dialog.append(el('h3','Historial'),table(['Fecha','Operación','Importe'],item.payments.map(e=>[e.date,e.concept,money(e.amount)])));for(const e of item.period?.events||[])dialog.append(el('p',e.at+' · '+e.kind+' · Pagado: '+money(e.paid)));dialog.append(button('Cerrar detalle',()=>dialog.close()));dialog.showModal();}
function assignPastParts(item){const parts=componentStatus(item),unknown=item.paid-MF_SAFETY.sum(parts.map(p=>p.paid));form('Asignar pagos históricos sin modificar movimientos',parts.map((p,i)=>field('part_'+i,p.name,'number',0)),d=>{const amounts=parts.map((p,i)=>({id:p.id,amount:d['part_'+i]}));if(MF_SAFETY.sum(amounts.map(p=>p.amount))!==unknown||amounts.some((p,i)=>p.amount>parts[i].remaining))throw Error('La asignación debe coincidir con el pago histórico pendiente de discriminar');const prior=item.period?.baselinePartAllocations||[];savePeriod(item,{baselinePartAllocations:parts.map(p=>({id:p.id,amount:(prior.find(x=>x.id===p.id)?.amount||0)+(amounts.find(x=>x.id===p.id)?.amount||0)})),eventKind:'clasificación histórica sin cargo'});});}
function payDue(item){const remaining=item.total-item.paid;if(remaining<=0)throw Error('Este vencimiento ya está pagado');if(!item.parts.length){movement('expense',{from:item.r.accountId,amount:remaining,concept:item.r.name,thirdParty:item.r.name,obligationId:item.r.id,dueDate:item.due,maximum:remaining},()=>{const paid=(item.period?.baselinePaid||0)+MF_SAFETY.sum(state().bank.events.filter(e=>e.type==='expense'&&e.obligationId===item.r.id&&e.dueDate===item.due).map(e=>e.amount));savePeriod(item,{paid,status:paid>=item.total?'pagada':'parcial',eventKind:'pago registrado'});});return;}const parts=componentStatus(item),key=uid();form('Registrar pago de '+item.r.name,[field('date','Fecha','date',today()),field('from','Cuenta de origen','select',item.r.accountId||defaultAccount('expense'),accountOptions()),...parts.map((p,i)=>({...field('part_'+i,'Pago '+p.name,'number',p.remaining),max:p.remaining}))],async d=>{const allocations=parts.map((p,i)=>({category:p.categoryPath,subcategory:p.subcategory,concept:p.name,obligationPartId:p.id,amount:d['part_'+i]})).filter(p=>p.amount>0),amount=MF_SAFETY.sum(allocations.map(p=>p.amount));if(!amount||amount>remaining||allocations.some(a=>a.amount>parts.find(p=>p.id===a.obligationPartId).remaining))throw Error('El pago debe ser positivo y no superar los conceptos ni el total pendiente');await commit(s=>E.postBank(s,{id:key,key,type:'expense',date:d.date,from:d.from,amount,concept:item.r.name,thirdParty:item.r.name,obligationId:item.r.id,dueDate:item.due,allocations}).state);const paid=(item.period?.baselinePaid||0)+MF_SAFETY.sum(state().bank.events.filter(e=>e.type==='expense'&&e.obligationId===item.r.id&&e.dueDate===item.due).map(e=>e.amount));savePeriod(item,{paid,status:paid>=item.total?'pagada':'parcial',eventKind:'pago discriminado'});});}
function renderAgenda(target){target.append(el('h2','Vencimientos y pagos'),table(['Vencimiento','Obligación','Facturado / estimado','Pagado','Estado','Acciones'],agendaRows().map(item=>[item.due,item.r.name,money(item.total),money(item.paid),item.paid>=item.total?'Pagada':item.paid?'Parcial':'Pendiente',actions(button('Detalle de conceptos',()=>detailDue(item),'secondary'),button('Facturar',()=>invoiceDue(item),'secondary'),button('Registrar pago',()=>payDue(item),'secondary'))])));}

function ensureBeneficiary(value,categoryId){
 const name=value.trim();
 if(!name)throw Error('Indica el beneficiario');
 const catalogs=read('catalogs'),index=catalogs.people.findIndex(item=>(item.name||item).toLocaleLowerCase()===name.toLocaleLowerCase());
 const existing=catalogs.people[index];
 if(existing?.active===false)throw Error('El beneficiario está inactivo. Reactívalo desde el catálogo.');
 if(existing?.id)return existing;
 if(!existing?.id&&(!categoryId||!catalogs.categories.some(x=>x.id===categoryId&&x.active!==false&&!x.parent)))throw Error('Selecciona un grupo vigente para el nuevo beneficiario');
 const beneficiary={id:uid(),name:existing?.name||existing||name,active:true,categoryId:existing?.categoryId||categoryId};
 if(index===-1)catalogs.people.push(beneficiary);else catalogs.people[index]=beneficiary;
 save('catalogs',catalogs);
 return beneficiary;
}
function catalog(kind){const c=read('catalogs'),titles={categories:'Categoría',people:'Beneficiario',bills:'Concepto de obligación'};form('Agregar '+titles[kind],[field('name','Nombre'),...(kind==='people'?[field('categoryId','Grupo del beneficiario','select','',[['','Seleccionar grupo'],...beneficiaryGroups(c)])]:[]),...(kind==='categories'?[field('type','Clase de categoría','select','Gasto',[['Gasto','Gasto'],['Ingreso','Ingreso']]),{...field('parent','Categoría principal (vacío para crear principal)','select','',[['','Es categoría principal'],...c.categories.filter(x=>!x.parent&&x.active!==false).map(x=>[x.id,x.type+' · '+x.name])]),required:false}]:[])],d=>{const name=d.name.trim(),parent=kind==='categories'&&d.parent?c.categories.find(x=>x.id===d.parent):null,type=parent?.type||d.type;if(c[kind].some(x=>(x.name||x).toLocaleLowerCase()===name.toLocaleLowerCase()&&(x.parent||null)===(parent?.id||null)&&(x.type||null)===(type||null)))throw Error('El nombre ya existe en ese grupo');if(kind==='people'&&!d.categoryId)throw Error('Selecciona el grupo del beneficiario');c[kind].push({id:uid(),name,active:true,...(kind==='categories'?{type,parent:parent?.id||null}:{}),...(kind==='people'?{categoryId:d.categoryId}:{})});save('catalogs',c);});}

function budget(){form('Nuevo presupuesto',[field('category','Categoría','select','',categoryOptions()),field('month','Mes','month',today().slice(0,7)),field('limit','Límite COP','number','')],d=>save('planning',P.addBudget(read('planning'),{...d,id:uid()})));}
function goal(){form('Nueva meta',[field('name','Nombre'),field('accountId','Cuenta','select','',accountOptions()),field('target','Objetivo COP','number','')],d=>save('planning',P.addGoal(read('planning'),{...d,id:uid()})));}
function reserve(){form('Nueva reserva',[field('name','Nombre'),field('accountId','Cuenta','select','',accountOptions()),field('amount','Importe COP','number',''),{...field('goalId','Meta opcional','select','',[['','Sin meta'],...read('planning').goals.map(g=>[g.id,g.name])]),required:false}],d=>save('planning',P.reserve(read('planning'),{...d,id:uid()},balances())));}
const pages=[['home','Inicio'],['movements','Movimientos'],['planning','Planificación'],['accounts','Cuentas'],['credit','Tarjetas y préstamos'],['schedules','Obligaciones y suscripciones'],['catalogs','Categorías y beneficiarios'],['reports','Indicadores'],['calendar','Calendario'],['forecast','Flujo proyectado']];
const webNavigation=[['home','Inicio','home'],['movements','Movimientos','movements'],['planning','Planes','planning'],['accounts','Cuentas','accounts'],['credit','Tarjetas y préstamos','credit'],['schedules','Obligaciones','schedules'],['beneficiaries','Beneficiarios','catalogs'],['categories','Categorías','catalogs'],['goals','Metas y reservas','planning'],['reports','Indicadores','reports'],['exports','Reportes','reports']];
const mobilePrimary=new Set(['home','movements','planning']);
function menuIcon(kind){
 const paths={portfolio:'<ellipse cx="9" cy="7" rx="5" ry="2.5"/><path d="M4 7v8c0 1.5 2.2 2.5 5 2.5s5-1 5-2.5V7M4 11c0 1.5 2.2 2.5 5 2.5s5-1 5-2.5m2-2a5 2.5 0 0 1 5 2.5v5c0 1.5-2.2 2.5-5 2.5"/>' ,obligations:'<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5m-18 4 9 5 9-5"/>',home:'<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',movements:'<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 9h8m-8 5h8m-5-8-3 3 3 3m2 0 3 3-3 3"/>',planning:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3v3m6-3v3m-6 7 2 2 4-4"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',credit:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',schedules:'<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 10h16"/>',accounts:'<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18m-4 5h2"/>',catalogs:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8m-8 5h8"/>',reports:'<path d="M4 20V11m5 9V5m5 15v-8m5 8V8"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.7 2.7 0 0 1 5.3 1c0 2-2.8 2-2.8 4m0 3v.5"/>'};
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');svg.innerHTML=paths[kind]||paths.more;return svg;
}
function mobileNavigationButton(id,label,iconName){const b=button('',()=>navigate(id));b.dataset.view=id;b.classList.add('mobile-navigation-button');b.append(menuIcon(iconName||id),el('span',label));return b;}
const nativeMore={open:false};
for(const [id,title] of pages)if(window.MF_NATIVE&&mobilePrimary.has(id))$('navigation').append(mobileNavigationButton(id,id==='planning'?'Planes':title,id));
if(!window.MF_NATIVE){
 for(const [id,title,iconName] of webNavigation){const b=button(title,()=>navigate(id));b.dataset.view=id;b.prepend(menuIcon(iconName));$('navigation').append(b);}
 const more=document.createElement('details');more.className='desktop-more';const summary=document.createElement('summary');summary.textContent='Más';more.append(summary);
 for(const [id,title,iconName] of [['calendar','Calendario','schedules'],['forecast','Flujo proyectado','reports'],['notifications','Notificaciones','schedules'],['help','Ayuda','help']]){const b=button(title,()=>navigate(id));b.dataset.view=id;b.prepend(menuIcon(iconName));more.append(b);}
 $('navigation').append(more);
 const settings=button('Configuración',()=>navigate('preferences'));settings.dataset.view='preferences';settings.classList.add('sidebar-settings');settings.prepend(menuIcon('settings'));$('navigation').append(settings);
}
if(window.MF_NATIVE)$('navigation').append(mobileNavigationButton('more','Más','more'));
function renderMobileMore(target){
 target.dataset.screen='more';target.append(el('p','Consulta tus opciones y configuraciones.','muted'));
 const groups=[['Tus finanzas',[['accounts','Cuentas','accounts'],['credit','Tarjetas y préstamos','credit'],['schedules','Obligaciones y suscripciones','schedules'],['beneficiaries','Beneficiarios','catalogs'],['categories','Categorías','catalogs'],['planning','Metas y reservas','planning'],['reports','Indicadores y gráficos','reports']]],['Herramientas',[['notifications','Notificaciones','schedules'],['reports','Reportes','reports'],['preferences','Configuración','settings'],['help','Ayuda y asistentes','help'],['about','Acerca de','help']]]];
 for(const [name,items] of groups){target.append(el('h2',name));const section=el('section',undefined,'mobile-more-list');for(const [id,label,iconName] of items){const b=button('',()=>navigate(id),'mobile-more-item');b.append(menuIcon(iconName),el('span',label),el('span','›','mobile-more-chevron'));section.append(b);}target.append(section);}
}
$('androidMenu').onclick=()=>navigate('more');
function navigate(next){view=next;nativeMore.open=false;$('userMenu').open=false;render();window.scrollTo({top:0,left:0,behavior:'instant'});}
document.querySelectorAll('#userMenu [data-view],#headerQuickActions [data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view));
function renderSecondFactor(target){
 const owner=session(),panel=el('section'),start=button('Configurar o verificar segundo factor',async()=>{
  if(start.disabled)return;
  start.disabled=true;
  try{
   const factor=await api.prepareTotp();
   if(!panel.isConnected||locked||session().epoch!==owner.epoch)return;
   const dialog=el('dialog'),title=el('h2','Segundo factor');
   dialog.setAttribute('aria-label',title.textContent);
   const form=el('form'),label=el('label','Código de seis dígitos'),input=el('input');
   const status=el('p');
   status.setAttribute('role','status');
   input.inputMode='numeric';input.autocomplete='one-time-code';input.pattern='[0-9]{6}';input.required=true;
   label.append(input);
   const submit=el('button','Verificar código');
   const cancel=button('Cancelar',()=>dialog.close(),'secondary');
   if(factor.secret)dialog.append(title,el('p','Agrega esta clave a tu aplicación de autenticación:'),el('code',factor.secret));
   else dialog.append(title);
   form.append(label,submit,cancel,status);
   if(factor.unverified)form.prepend(el('p','Usa la clave que ya guardaste. Si no la tienes, reinicia la configuración.'),button('Reiniciar configuración',async()=>{
    await api.cancelTotpEnrollment(factor.id);
    dialog.close();
   },'secondary'));
   dialog.append(form);
   dialog.addEventListener('close',()=>dialog.remove(),{once:true});
   form.onsubmit=async event=>{
    event.preventDefault();submit.disabled=true;
    try{
     await api.verifyTotp(factor.id,input.value);
     if(dialog.open)dialog.close();
     if(panel.isConnected&&!locked){render();tell('Segundo factor verificado');}
    }catch(error){status.textContent=error.message;}
    finally{input.value='';submit.disabled=false;}
   };
   document.body.append(dialog);dialog.showModal();
  }finally{start.disabled=false;}
 },'secondary');
 panel.append(el('h2','Autenticación de dos factores'),start);
 target.append(panel);
}
const installationKey='mf_personal_installation_credential';
function renderEmergencyRecovery(target){
 const section=el('section');
 section.append(el('h2','Recuperación de emergencia'),button('Generar código de emergencia',async()=>{
  if(!await confirmInside('Generar código de emergencia','Guárdalo fuera de este dispositivo. Reemplazará cualquier código de emergencia anterior. ¿Confirmas?'))return;
  const {epoch}=session();
  const code=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
  if(await api.issueEmergencyRecovery(code)!==true)throw Error('No se confirmó el código de emergencia');
  if(!section.isConnected||locked||session().epoch!==epoch)return;
  const dialog=el('dialog');
  dialog.setAttribute('aria-label','Código de emergencia');
  dialog.append(el('h2','Código de emergencia'),el('p','Guárdalo en un lugar seguro. Se muestra una sola vez.'),
   el('code',code),button('Cerrar',()=>dialog.close(),'secondary'));
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
 },'secondary'));
 target.append(section);
}
function renderPersistentDevices(target){
 const panel=el('section');
 panel.append(el('h2','Dispositivos autorizados'));
 if(!storage.getItem(installationKey))panel.append(button('Autorizar este dispositivo',()=>form(
  'Autorizar dispositivo',[{...field('label','Nombre del equipo'),maxLength:80}],async data=>{
   const credential=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
   if(!await api.bindPersonalDevice(credential,data.label,window.MF_NATIVE?'android':'web'))throw Error('No se confirmó el dispositivo');
   storage.setItem(installationKey,credential);
   render();
   return 'Dispositivo autorizado.';
  }),'secondary'));
 panel.append(button('Consultar dispositivos',async()=>{
  const {epoch}=session(),rows=await api.listPersonalDevices();
  if(!panel.isConnected||session().epoch!==epoch)return;
  const list=el('ul');
  for(const row of rows){
   const item=el('li',row.label+' · '+row.platform+' · '+(row.revoked?'Revocado':row.current?'Actual':'Autorizado'));
   if(!row.revoked&&!row.current)item.append(button('Revocar dispositivo',async()=>{
    if(!await confirmInside('Revocar dispositivo','Sus sesiones vinculadas perderán el acceso. ¿Confirmas?'))return;
    if(!panel.isConnected||session().epoch!==epoch)return;
    if(!await api.revokePersonalDevice(row.id))throw Error('No se confirmó la revocación');
    render();
    tell('Dispositivo revocado');
   },'secondary'));
   list.append(item);
  }
  panel.querySelector('ul')?.remove();
  panel.append(list);
 },'secondary'));
 target.append(panel);
}
function renderTestAdministration(target){
 if(window.MF_NATIVE)return;
 const owner=session().owner;
 const panel=el('section');
 const current=()=>panel.isConnected&&ready&&!locked&&session().owner===owner;
 async function load(){
  panel.replaceChildren(el('h2','Usuario permanente de pruebas'));
  let test;
  try{test=await api.adminTestStatus();}
  catch{
   if(current())panel.append(el('p','No se pudo consultar el usuario de pruebas. Verifica el segundo factor y vuelve a intentar.'),button('Reintentar',load,'secondary'));
   return;
  }
  if(!current())return;
  if(!test?.configured){panel.append(el('p','Aún no hay una identidad de pruebas configurada.'));return;}
  if(!['active','suspended'].includes(test.status)){
   panel.append(el('p','El estado de la identidad requiere revisión.'));
   return;
  }
  const activate=test.status==='suspended';
  panel.append(el('p',activate?'Suspendido':'Activo'));
  const action=button(activate?'Habilitar usuario de pruebas':'Suspender usuario de pruebas',async()=>{
   if(!current())return;
   action.disabled=true;
   try{
    const confirmed=await confirmInside(activate?'Habilitar identidad de pruebas':'Suspender identidad de pruebas',
     activate?'La identidad de pruebas podrá iniciar una sesión nueva. ¿Continuar?':'Se revocarán las sesiones de la identidad de pruebas. Sus datos se conservarán. ¿Continuar?');
    if(!current()||!confirmed){action.disabled=false;return;}
    if(await api.adminSetTestActive(activate)!==true)throw Error('No se confirmó el cambio.');
    if(current())await load();
   }catch{
    if(current()){
     action.disabled=false;
     tell('No se confirmó el cambio. Actualiza la consulta antes de reintentar.',true);
    }
   }
  },'secondary');
  panel.append(action,button('Actualizar estado',load,'secondary'));
 }
 void api.isPlatformAdmin().then(admin=>{
  if(admin!==true||!target.isConnected||view!=='security'||!ready||locked||session().owner!==owner)return;
  target.append(panel);
  const accessPanel=el('section');
  accessPanel.append(el('h2','Invitaciones privadas'),button('Enviar invitación',()=>form('Invitación privada',[field('email','Correo de la persona invitada','email')],async data=>{
   if((await api.sendPrivateInvitation(data.email))?.sent!==true)throw Error('El envío no se confirmó');
   tell('Invitación enviada');
  }),'secondary'));
  target.append(accessPanel);
  return load();
 }).catch(()=>{});
}
function render(){if(!ready||locked)return;if(window.MF_NATIVE)void consumeNativeRoute();const target=$('content');target.replaceChildren();$('pageTitle').textContent=pages.find(p=>p[0]===view)?.[1]||({profile:'Mi perfil',backups:'Respaldos',preferences:'Preferencias',security:'Seguridad y acceso',notifications:'Notificaciones',help:'Centro de ayuda',about:'Acerca de',search:'Buscar información',exports:'Reportes',goals:'Metas y reservas',status:'Estado de funcionamiento',setup:'Configuración inicial',templates:'Plantillas',reconciliations:'Conciliaciones', 'monthly-close':'Cierre mensual','finance-simulator':'Simulador de financiación',more:'Más',beneficiaries:'Beneficiarios',categories:'Categorías'}[view]||'MisFinanzas');for(const b of document.querySelectorAll('#navigation button'))b.setAttribute('aria-current',(b.dataset.view===view||(window.MF_NATIVE&&b.dataset.view==='more'&&!mobilePrimary.has(view)))?'page':'false');
 if(window.MF_NATIVE){$('androidTitle').textContent=view==='home'?'MisFinanzas':$('pageTitle').textContent;$('androidTitle').closest('header').dataset.screen=view;}
 const s=state(),bs=balances(),cat=read('catalogs'),plan=read('planning'),month=today().slice(0,7),total=E.totals(s,month),accountName=id=>s.bank.accounts[id]?.name||'—';
 const pageHelp=button('Ayuda de esta pantalla',()=>{const topic=MF_HELP_CONTENT.topics.find(t=>t.module===view);if(topic)MF_HELP.contextual('',{topicId:topic.id});else navigate('help');},'secondary module-help');target.append(pageHelp);if(opsUI().renderPage(view,target))return;if(view!=='home')opsUI().renderExtra(view,target);if(view==='status'){renderOperationalStatus(target);return;}if(view==='help'){MF_HELP.render(target,{navigate});return;}
 if(view==='more'&&window.MF_NATIVE){renderMobileMore(target);return;}if(view==='home'){renderDashboard(target);opsUI().renderExtra(view,target);
 }else if(view==='reports'){renderReports(target);
 }else if(view==='accounts'){renderAccounts(target);
 }else if(view==='movements'){renderMovements(target);
 }else if(view==='credit'){target.append(actions(button('Nueva tarjeta',addCard),button('Nuevo préstamo recibido',addLoan)));target.append(el('h2','Tarjetas de crédito'));const cards=el('div',undefined,'cards');for(const c of s.debt.cards){const d=el('section',undefined,'card'),owed=MF49_LEDGER.cardBalance(c),dates=read('preferences').creditDates?.[c.id];if(window.MF_NATIVE){cards.append(renderAndroidCreditCard(c,owed,dates));continue;}d.append(el('h2',c.name),el('p','Deuda: '+money(owed)),el('p','Cupo: '+(c.limit===null?'Sin límite':money(c.limit))+' · Disponible: '+(c.limit===null?'—':money(c.limit-owed))),el('p',dates?'Corte: día '+dates.cutDay+' · Pago: día '+dates.payDay:'Fechas de corte y pago sin configurar'),actions(button('Compra',()=>purchase(c)),button('Editar tarjeta',()=>editCard(c),'secondary'),button('Intereses y cuota de manejo',()=>opsUI().creditTerms(c),'secondary'),button('Pagar cuota',()=>payDebt(c,'card_payment'),'secondary'),button('Corte y pago',()=>creditDates(c),'secondary'),button('Unificar saldo',()=>unifyCard(c),'secondary')),table(['Compra','Cuotas restantes','Pendiente'],c.purchases.filter(p=>p.active).map(p=>[p.name,p.terms-p.paid,money(MF49_LEDGER.outstanding(p))])));cards.append(d);}if(s.debt.loans.length)target.append(el('h2','Préstamos recibidos · dinero que debo pagar'));for(const l of s.debt.loans){const d=el('section',undefined,'card');d.append(el('h2',l.name),el('p','Tipo: Préstamo recibido (deuda a mi cargo)'),el('p','Capital pendiente: '+money(l.principal)),el('p',l.closed?'Préstamo cerrado':'Cuotas: '+l.paidTerms+' de '+l.terms),actions(button('Registrar pago',()=>payDebt(l,'loan_payment')),button('Editar préstamo',()=>editReceivedLoan(l),'secondary'),button('Intereses y condiciones',()=>opsUI().creditTerms(l),'secondary')));cards.append(d);}target.append(cards);
 }else if(view==='schedules'){target.append(actions(button('Agregar obligación o suscripción',()=>addSchedule())),el('p','Las programaciones generan recordatorios; nunca registran movimientos automáticamente.'),table(['Nombre','Cuenta de origen','Periodicidad','Próximo vencimiento','Importe','Acciones'],read('reminders').map(r=>[r.name,state().bank.accounts[r.accountId]?.name||'Asignar cuenta',r.type+(r.type==='custom'?' '+r.every+' '+r.unit:''),MF_SCHEDULE_ENGINE.nextDue(MF_SCHEDULE_ENGINE.fromReminder(r),today())||'Sin vencimientos',money(r.amount),actions(button('Editar',()=>addSchedule(r),'secondary'),button(r.paused?'Reanudar':'Pausar',()=>{save('reminders',read('reminders').map(x=>x.id===r.id?{...x,paused:!x.paused}:x));render();},'secondary'),button('Cancelar',async()=>{if(await confirmInside('Cancelar programación','Se conservará su historial. ¿Continuar?')){save('reminders',read('reminders').map(x=>x.id===r.id?{...x,cancelled:true}:x));render();}},'secondary'))])));
 renderAgenda(target);
 }else if(view==='planning'||view==='goals'){target.append(actions(button('Presupuesto',budget),button('Meta',goal),button('Reserva',reserve)),el('h2','Presupuestos'),table(['Categoría','Mes','Límite','Gastado'],plan.budgets.map(b=>[b.category,b.month,money(b.limit),money(P.spent(E.reportingEvents(s),b.month,b.category))])),el('h2','Metas'),table(['Meta','Cuenta','Objetivo','Reservado'],plan.goals.map(g=>[g.name,accountName(g.accountId),money(g.target),money(MF_SAFETY.sum(plan.reservations.filter(r=>r.goalId===g.id).map(r=>r.amount)))])),el('h2','Reservas'),table(['Reserva','Cuenta','Importe','Acciones'],plan.reservations.map(r=>[r.name,accountName(r.accountId),money(r.amount),button('Liberar',()=>{save('planning',P.release(read('planning'),r.id));render();},'secondary')])));
 }else if(view==='beneficiaries'){renderCatalogs(target,cat,'people');
 }else if(view==='categories'){renderCatalogs(target,cat,'categories');
 }else if(view==='catalogs'){renderCatalogs(target,cat);
 }else if(view==='profile'){const user=session().user;target.append(el('p','Nombre: '+(user.name||'Sin configurar')),el('p','Correo: '+user.email),el('p','El nombre y avatar se comparten en web y Android.'),button('Editar mi perfil',()=>form('Mi perfil',[field('name','Nombre completo','text',user.name),field('avatarColor','Color del avatar','select',user.avatarColor,[['#087f8c','Turquesa'],['#12304f','Azul oscuro'],['#4b6280','Azul grisáceo']])],async d=>{await api.updateProfile(d.name,d.avatarColor);identityHeader();})),el('p','El avatar usa tus iniciales; no publica fotografías ni cambia el ícono de MisFinanzas.'));
 }else if(view==='preferences'){target.append(el('p','Personaliza tu aplicación desde las secciones del menú de usuario.'),button('Configurar notificaciones',()=>{view='notifications';render();}),button('Configurar respaldos',()=>{view='backups';render();}),button('Seguridad y acceso',()=>{view='security';render();}));
 }else if(view==='security'){renderBiometricSettings(target);renderSecondFactor(target);renderPersistentDevices(target);renderEmergencyRecovery(target);renderTestAdministration(target);const devices=el('section');devices.append(el('h2','Sesiones y dispositivos'),button('Consultar sesiones',async()=>{const owner=session().owner;try{const rows=await api.personalSessionInventory();if(!devices.isConnected||session().owner!==owner)return;if(!Array.isArray(rows))throw Error('Respuesta inválida');const list=el('div');for(const r of rows){const item=el('div');item.append(el('p',(r.label||'Sesión sin nombre')+' · '+(r.platform||'Plataforma sin identificar')+' · '+(r.revoked?'Revocada':r.current?'Actual':'Registrada')),el('p','Inicio: '+(r.createdAt?new Date(r.createdAt).toLocaleString('es-CO'):'Sin verificar')));if(!r.current&&!r.revoked)item.append(button('Revocar sesión',async()=>{if(!confirm('¿Revocar esta sesión? Se requiere segundo factor verificado.'))return;try{if(await api.revokePersonalSession(r.sessionId)!==true)throw Error('Revocación no confirmada');render();tell('Revocación registrada en el servidor.');}catch(e){tell('No se confirmó la revocación. Verifica tu segundo factor y conexión.');}},'secondary'));list.append(item);}devices.replaceChildren(el('h2','Sesiones y dispositivos'),list,button('Actualizar lista',()=>render(),'secondary'));}catch(e){if(devices.isConnected)devices.append(el('p','Inventario de sesiones no disponible.'));}},'secondary'),button('Nombrar esta sesión',()=>form('Identificar sesión',[field('label','Nombre del equipo','text','')],async d=>{if(await api.labelCurrentSession(d.label,window.MF_NATIVE?'android':'web')!==true)throw Error('No se confirmó el nombre');return 'Nombre registrado';}),'secondary'));target.append(devices);const pref=read('preferences');target.append(el('p','Acceso con tu correo y contraseña vigente. Cambiar de pestaña no bloquea la aplicación.'),el('p','Bloqueo por inactividad: '+(pref.idleMinutes||15)+' minutos.'),button('Configurar bloqueo',()=>form('Bloqueo por inactividad',[field('idleMinutes','Bloquear tras inactividad','select',pref.idleMinutes||15,[[5,'5 minutos'],[10,'10 minutos'],[15,'15 minutos'],[30,'30 minutos']])],d=>save('preferences',{...pref,idleMinutes:Number(d.idleMinutes)}))),button('Bloquear aplicación',lock,'secondary'));
 }else if(view==='backups'){personalDriveActions(target);const prefs=read('preferences');const statusPanel=el('section');statusPanel.append(el('h2','Estado de protección personal'),el('p','Consulta el último uso, cambio y respaldo confirmado.'),button('Consultar estado personal',async()=>{const owner=session().owner;try{const r=await api.personalBackupStatus();if(!statusPanel.isConnected||session().owner!==owner)return;const date=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('es-CO'):'Sin verificar';statusPanel.replaceChildren(el('h2','Estado de protección personal'),el('p','Último uso: '+date(r?.lastActivity)),el('p','Último cambio registrado: '+date(r?.lastChange)),el('p','Último respaldo confirmado: '+date(r?.lastVerifiedBackup)),el('p',r?.status==='pending'?'Cambios pendientes de respaldo':r?.status==='current'?'Revisión registrada respaldada':'Seguimiento aún no disponible'));}catch(e){if(statusPanel.isConnected)statusPanel.append(el('p','Estado personal no verificable en este momento.'));}},'secondary'));target.append(statusPanel);target.append(el('h2','Respaldo automático'),el('p','Programación: '+({daily:'Diaria',weekly:'Semanal',monthly:'Mensual'}[prefs.backupSettings?.frequency||'daily'])+' a las '+String(prefs.backupSettings?.hour??2).padStart(2,'0')+':00, hora de Colombia. Respaldo financiero cifrado en Google Drive, incluyendo public y mf_next.'),el('p','Retención: '+(prefs.backupSettings?.retentionEnabled?'Papelera recuperable después de '+prefs.backupSettings.retentionDays+' días; se conservan al menos dos copias verificadas.':'Conservar todas las copias.')),el('p','El programador remoto consulta esta configuración cada hora. No requiere mantener la aplicación abierta ni cambia permisos o claves.'),button('Configurar respaldo automático',remoteBackupSettings));target.append(el('h2','Copia personal en este dispositivo'),el('p','Última descarga solicitada: '+(prefs.lastBackupAt?new Date(prefs.lastBackupAt).toLocaleString('es-CO'):'Sin registro en este dispositivo')),el('p','Recordatorio: '+((prefs.backupReminderDays??7)===0?'Desactivado':'cada '+(prefs.backupReminderDays??7)+' días')),button('Descargar copia cifrada',async()=>{await backup();save('preferences',{...read('preferences'),lastBackupAt:new Date().toISOString()});render();}),button('Configurar recordatorio',backupSettings,'secondary'),button('Recuperar copia personal cifrada',restorePersonalBackup,'secondary'),button('Verificar respaldo remoto',async()=>{await MF_STATUS.check(storage);navigate('status');},'secondary'));const reminder=backupReminder();if(reminder)target.append(reminder);
 }else if(view==='notifications'){if(window.MF_NATIVE){target.append(button(storage.getItem('mf_native_reminders_enabled')==='true'?'Desvincular notificaciones de este Android':'Activar notificaciones en este Android',async()=>{const enabled=storage.getItem('mf_native_reminders_enabled')==='true';if(enabled){const info=await nativeRequest('stateStatus');if(info.status?.device)await api.nativeNotificationRegister(info.status.device,null,false);}storage.setItem('mf_native_reminders_enabled',String(!enabled));nativeRegisteredEpoch=null;if(!enabled)await nativeRequest('enable');await nativeReminderRefresh();render();},'secondary'),button('Consultar estado Android',async()=>{const {status}=await nativeRequest('stateStatus');tell('Permiso: '+(status.permission?'concedido':'deshabilitado')+' · Sincronización nativa: '+(status.lastSync?new Date(status.lastSync).toLocaleString('es-CO'):'sin confirmar')+' · Acciones pendientes: '+(status.pending||0)+(status.error?' · Hubo un error de conexión.':''));},'secondary'),button('Permisos, sonido y vibración de Android',()=>nativeRequest('notificationSettings'),'secondary'),button('Enviar notificación de prueba',()=>{if(storage.getItem('mf_native_reminders_enabled')!=='true')throw Error('Activa los avisos en este Android primero');nativeNoticeTest();},'secondary'),el('p','Android puede retrasar avisos por batería, falta de conexión o cierre forzado. Leer o descartar un aviso no registra pagos.'));}const pref=read('preferences'),now=Date.now(),records=read('notifications').filter(n=>notificationView==='scheduled'?!MF_NOTIFICATION_STATE.control(n)&&!n.sourceInactive&&!n.cancelled&&!n.resolved&&n.reminderAt&&Date.parse(n.reminderAt)>now:MF_NOTIFICATION_STATE.visible(n,pref.notificationDays,now));target.append(button(notificationView==='scheduled'?'Ver bandeja actual':'Ver recordatorios reprogramados',()=>{notificationView=notificationView==='scheduled'?'active':'scheduled';render();},'secondary'),button('Configurar notificaciones',notificationSettings),el('p','Leídas: se ocultan a los '+pref.notificationDays+' días desde la lectura. No leídas sin atención pendiente:30días. Alertas críticas activas: hasta su resolución.'));if(!records.length)target.append(el('p','No tienes notificaciones pendientes.','empty'));else target.append(table(['Notificación','Estado','Acción'],records.map(n=>[n.title,n.read?'Leída':'Sin leer',notificationActions(n)])));
 }else if(view==='about'){const c=el('section',undefined,'card'),image=el('img');image.src='brand-icon.png';image.alt='Ícono original de MisFinanzas';image.className='logo';c.append(image,el('h2','MisFinanzas'),el('p','Creado por: Eduardo Neisa Cortés'));target.append(c);
 }else if(view==='help'){target.append(el('p','Crea tus cuentas, registra ingresos y gastos y consulta sus resultados en el panorama. Los pagos de deuda descuentan efectivo una sola vez. Las reservas no crean gastos y las programaciones no generan movimientos.'),el('p','Los cambios se protegen cifrados en este dispositivo y se sincronizan al disponer de conexión. Si aparece un conflicto se conservan ambas versiones; no sobrescribas datos sin revisarlos.'),button('Descargar copia cifrada',backup));}
}
async function backup(){const raw=vault.exportEncrypted();if(!vault.verifyEncryptedBackup(raw))throw Error('No se pudo comprobar la copia');return MF_DOWNLOAD.save('MisFinanzas_respaldo_'+today()+'.json','application/json',new TextEncoder().encode(raw));}
function personalDriveActions(target){
 const controls=el('section');
 controls.append(el('h2','Drive personal'));
 if(!window.MF_NATIVE)controls.append(button('Conectar Drive personal',async()=>{
  const result=await api.personalDrive('connect');
  const url=new URL(result.url);
  if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth')throw Error('Respuesta de conexión inválida');
  location.assign(url.href);
 },'secondary'));
 controls.append(button('Recuperar respaldo de Drive',restorePersonalDrive,'secondary'));
 controls.append(button('Respaldar cambios en Drive',async()=>{
  await syncWork;
  if(dirty.size)throw Error('Sincroniza primero los cambios pendientes.');
  const result=await api.personalDrive('backup');
  if(result?.status==='unchanged')tell('No hay cambios sincronizados pendientes de respaldo.');
  else if(result?.status==='verified')tell('Respaldo personal verificado en Drive.');
  else throw Error('El respaldo no se confirmó.');
 },'secondary'));
 target.append(controls);
}
function recoveryScope(){
 return field('scope','Alcance','select','catalogs',[['catalogs','Catálogos'],['planning','Planificación'],['reminders','Obligaciones y suscripciones'],['preferences','Preferencias'],['book','Libro financiero íntegro'],['all','Todos los alcances compatibles']]);
}
async function applyPersonalRecovery(scope,load){
 const owner=await api.verifySession();await syncWork;const values=await load(owner),current=store.read(),prepared=MF_BACKUP_RECOVERY.prepare({values,scope,current:current.state,read,engine:E,validators,dirty,revision:current.revision}),expected=vault.exportEncrypted();if(!await confirmInside('Confirmar recuperación','Se verificó cifrado, integridad y titular. Alcances: '+prepared.names.join(', ')+'. Se conservará una copia preventiva antes de aplicar. No se reemplaza historial actual ni credenciales. ¿Confirmas?'))return;const stillCurrent=()=>ready&&!locked&&session().epoch===owner.epoch;
 if(!stillCurrent())throw Error('La sesión cambió durante la recuperación');
 await backup();
 if(!stillCurrent())throw Error('La sesión cambió durante la recuperación');
 vault.applyValidatedBackup(prepared.changes,expected);for(const name of prepared.names)dirty.add(name);await queueSync();reconcileNotifications();return 'Copia recuperada; se conservó el historial y se solicitó su sincronización.';
}
function restorePersonalBackup(){
 form('Recuperar copia personal cifrada',[
  field('file','Copia cifrada MisFinanzas','file',''),recoveryScope(),
  {...field('currentPassword','Contraseña vigente, solo si la copia lo requiere','password',''),required:false}
 ],async d=>{
  if(!d.file||typeof d.file.text!=='function'||d.file.size>8*1024*1024)throw Error('Selecciona una copia cifrada válida de hasta 8 MiB');
  return applyPersonalRecovery(d.scope,async()=>vault.previewEncryptedBackup(await d.file.text(),d.currentPassword));
 });
}
function restorePersonalDrive(){
 form('Recuperar respaldo verificado de Drive',[recoveryScope()],d=>applyPersonalRecovery(d.scope,async owner=>{
  const result=await api.personalDrive('restore'),snapshot=result?.snapshot;
  if(snapshot?.owner!==owner.user.id||!snapshot.modules)throw Error('La copia no corresponde a esta cuenta');
  const values={};
  for(const [name,key] of Object.entries(KEYS))if(Object.hasOwn(snapshot.modules,name))values[key]=JSON.stringify(snapshot.modules[name]);
  if(Object.hasOwn(snapshot.modules,'book')){
   values.misfinanzas_unified_ledger_v1=JSON.stringify({format:1,state:snapshot.modules.book});
  }
  return values;
 }));
}
async function initialize(newLocalKey){await transitionReady;storage=vault.storage;window.MF_VAULT_CONTEXT=vault;window.MF_APP_ENGINE=E;window.MF_BOOK_SESSION=Object.freeze({...api,ensureOwner:async()=>{await vault.bindOwner(session().owner);return session();}});
 store=new MF_UNIFIED_LEDGER.Store({storage,engine:E,locks:navigator.locks,onChange:()=>{if(!hydrating)mark('book');}});window.MF_APP_STORE=store;
 const receipt=await api.releaseStatus();if(receipt?.phase==='cleaned'&&session().owner.endsWith(':'+receipt.final_owner)){window.MF_RELEASE_LOCKED=true;window.MF_RELEASE_TRANSITION.resume(receipt);return;}try{await vault.bindOwner(session().owner);}catch(e){if(receipt?.phase==='cleaned'&&session().owner.endsWith(':'+receipt.final_owner)){window.MF_RELEASE_LOCKED=true;window.MF_RELEASE_TRANSITION.resume(receipt);return;}if(!window.MF_RELEASE_TRANSITION?.finalReceipt(receipt)||!session().owner.endsWith(':'+receipt.final_owner))throw e;if(!confirm('Se conservará una copia cifrada de pruebas y se abrirá la información definitiva. ¿Continuar?'))throw Error('Cambio cancelado');await vault.switchReleaseOwner(session().owner,receipt,{confirmed:true});}
 if(newLocalKey)await vault.changePassphrase(newLocalKey);
 const installation=storage.getItem(installationKey);
 if(installation&&!await api.bindPersonalDevice(installation))throw Error('El dispositivo ya no está autorizado');
 bookSync=new MF_BOOK_SYNC.Sync({store,storage,engine:E,transport,session,allowWrites:true});moduleSync=new MF_MODULE_SYNC.Sync({storage,transport,sessionId:()=>session().owner,sessionEpoch:()=>session().epoch,allowWrites:true,validators});notificationSync=new MF_NOTIFICATION_STATE.SharedSync({storage,transport,owner:()=>session().owner,epoch:()=>session().epoch,validate:validators.notifications,allowWrites:true});const originalModulePush=moduleSync.push.bind(moduleSync),originalModulePull=moduleSync.pull.bind(moduleSync);moduleSync.push=(name,...args)=>name==='notifications'?notificationSync.push():originalModulePush(name,...args);moduleSync.pull=(name,...args)=>name==='notifications'?notificationSync.pull():originalModulePull(name,...args);
 dirty.clear();for(const x of JSON.parse(storage.getItem('mf_integrated_pending')||'[]'))dirty.add(x);hydrating=true;
 try{await recoverRestoredCatalog();if(!dirty.has('book'))await bookSync.pull({replaceLocal:true});for(const name of Object.keys(KEYS)){if(name==='notifications'||!dirty.has(name))await moduleSync.pull(name,{replaceLocal:true});if(storage.getItem(KEYS[name])===null)storage.setItem(KEYS[name],JSON.stringify(defaults[name]()));}}finally{hydrating=false;}
 if(JSON.parse(storage.getItem('mf_notification_pending_intents')||'[]').length){dirty.add('notifications');storage.setItem('mf_integrated_pending',JSON.stringify([...dirty]));}ready=true;window.MF_RELEASE_LOCKED=receipt?.test_mode===true&&receipt.phase!=='testing';identityHeader();$('application').hidden=false;$('access').hidden=true;activity=Date.now();if(!window.MF_RELEASE_LOCKED)reconcileNotifications();render();void queueSync();void nativeReminderRefresh();window.dispatchEvent(new Event('mf:auth-ready'));
}
function confirmLoginSecondFactor({verify,recover}){
 return new Promise((resolve,reject)=>{
  const dialog=el('dialog'),form=el('form'),input=el('input'),label=el('label','Código de tu aplicación de autenticación');
  const status=el('p'),submit=el('button','Verificar código'),secret=el('code');
  let verified=false,verifyCode=verify,recoveryEntry=!verify;
  const title=el('h2','Verificar segundo factor');
  const switchMode=button('Usar código de emergencia',()=>{
   recoveryEntry=true;
   input.value='';input.type='password';input.pattern='[a-f0-9]{64}';input.inputMode='text';input.autocomplete='off';
   label.firstChild.textContent='Código de emergencia';
   submit.textContent='Recuperar acceso';
   switchMode.hidden=true;
  },'secondary');
  dialog.setAttribute('aria-label','Verificar segundo factor');
  status.setAttribute('role','status');
  input.required=true;input.inputMode='numeric';input.autocomplete='one-time-code';input.pattern='[0-9]{6}';
  label.append(input);
  secret.hidden=true;
  form.append(secret,label,submit,switchMode,button('Cancelar',()=>dialog.close(),'secondary'),status);
  dialog.append(title,form);
  if(recoveryEntry)switchMode.click();
  form.onsubmit=async event=>{
   event.preventDefault();
   if(submit.disabled)return;
   submit.disabled=true;
   try{
    if(recoveryEntry){
     const next=await recover(input.value);
     if(!dialog.open)return;
     secret.textContent=next.secret||'';secret.hidden=!next.secret;
     verifyCode=next.verify;recoveryEntry=false;
     input.type='text';input.pattern='[0-9]{6}';input.inputMode='numeric';input.autocomplete='one-time-code';
     label.firstChild.textContent='Código del nuevo autenticador';
     title.textContent=next.secret?'Agrega la clave al nuevo autenticador':'Verifica el autenticador de reemplazo';
     submit.textContent='Verificar código';
     status.textContent='';
     return;
    }
    await verifyCode(input.value);verified=true;if(dialog.open)dialog.close();
   }
   catch(error){status.textContent=error.message;}
   finally{input.value='';submit.disabled=false;}
  };
  dialog.addEventListener('close',()=>{
   dialog.remove();
   if(verified)resolve();
   else reject(Error('Verificación del segundo factor cancelada'));
  },{once:true});
  document.body.append(dialog);dialog.showModal();
 });
}
async function enterWithCurrentPassword(email,password){
 ready=false;if(await recoverTabSession(email,password)){passwordAuthenticated=true;recoveredRows=null;await initialize();return;}await api.login(email,password,confirmLoginSecondFactor,()=>confirmInside('Sesión en otro dispositivo','Si continúas, se cerrará la sesión anterior. Los movimientos que aún estén pendientes seguirán cifrados en ese dispositivo. ¿Cerrar la sesión anterior y continuar?', 'Sesión en otro dispositivo', 'Cerrar y continuar'));await clearBiometric();passwordAuthenticated=true;
 if(vault.unlocked)vault.lock();
 const opened=await openCurrentAccess({api,vault,password,validators,checkBook:state=>E.check(state)});
 recoveredRows=opened.rows||null;await initialize();retainTabSession();
 if(opened.recovered){$('connection').textContent='Información compartida recuperada. La copia cifrada anterior se conserva intacta, incluidos posibles cambios no enviados.';}
}
$('loginForm').onsubmit=async event=>{event.preventDefault();if(closingSession||authenticating)return;authenticating=true;$('signIn').disabled=true;$('accessStatus').textContent='Abriendo tu información.';const password=$('password').value;try{await enterWithCurrentPassword($('email').value.trim(),password);if(ready&&invitedEmail===session().user.email){invitedEmail=undefined;navigate('setup');}$('accessStatus').textContent='';}catch(e){ready=false;vault.lock();$('application').hidden=true;$('access').hidden=false;$('accessStatus').textContent=(e?.message||'No se pudo completar el acceso.')+' Si el problema persiste, recarga la aplicación antes de reintentar.';if(ready===false){$('loginForm').hidden=false;}}finally{resetPassword($('password'));$('signIn').disabled=false;authenticating=false;}};
$('recover').onclick=async()=>{try{const email=$('email').value.trim();if(!$('email').checkValidity()||!email)throw Error('Indica primero tu correo');await api.recover(email);$('accessStatus').textContent='Si el correo está registrado, recibirás instrucciones de recuperación.';}catch(e){$('accessStatus').textContent=e.message;}};
function wipeDialogs(){$('userMenu').open=false;nativeMore.open=false;for(const dialog of document.querySelectorAll('dialog'))if(dialog.open)dialog.close();for(const input of document.querySelectorAll('input[type=password], .password-entry input'))resetPassword(input);$('editFields').replaceChildren();}
async function lock(){if(!ready||locked)return;locked=true;vault.lock();wipeDialogs();$('content').replaceChildren();$('application').hidden=true;resetPassword($('unlockKey'));$('unlockError').textContent='';$('lockDialog').showModal();}
$('lockApp').onclick=()=>void lock();window.MF_PRIVATE_LOCK=()=>void lock();$('lockDialog').addEventListener('cancel',e=>e.preventDefault());
$('unlockForm').onsubmit=async e=>{e.preventDefault();if(closingSession||authenticating)return;authenticating=true;const password=$('unlockKey').value;const email=session().user.email;try{await enterWithCurrentPassword(email,password);locked=false;activity=Date.now();render();$('lockDialog').close();$('application').hidden=false;}catch(error){$('unlockError').textContent=error.message;}finally{resetPassword($('unlockKey'));authenticating=false;}};
async function signOut(){if(closingSession||authenticating)return;closingSession=true;let message='Sesión cerrada.';$('loginForm').hidden=true;$('accessStatus').textContent='Cerrando sesión…';try{await syncWork;}catch{}await clearBiometric();try{await api.logout();}catch{message='Sesión local cerrada; no se confirmó la revocación remota.';}finally{ready=false;locked=false;passwordAuthenticated=false;view='home';vault.lock();wipeDialogs();$('content').replaceChildren();closingSession=false;$('loginForm').hidden=false;$('access').hidden=false;$('accessStatus').textContent=message;window.dispatchEvent(new Event('mf:auth-closed'));}}
$('signOut').onclick=signOut;
$('lockSignOut').onclick=signOut;
window.MF_RELEASE_COMPLETED=async()=>{closingSession=true;$('loginForm').hidden=true;ready=false;locked=false;wipeDialogs();vault.lock();$('content').replaceChildren();$('application').hidden=true;$('access').hidden=false;$('email').value='';$('accessStatus').textContent='Transición completada. Inicia sesión con tu cuenta definitiva. La copia cifrada de pruebas se conservará separada y no se volverá a sincronizar.';try{await api.logout();}catch{}finally{closingSession=false;$('loginForm').hidden=false;}window.dispatchEvent(new Event('mf:auth-closed'));};
for(const name of ['pointerdown','keydown','touchstart'])window.addEventListener(name,()=>activity=Date.now(),{passive:true});
setInterval(()=>{if(ready&&!locked&&Date.now()-activity>(read('preferences').idleMinutes||15)*60000)void lock();},15000);
async function refreshShared(){if(!ready||locked||refreshingShared||busy||$('editDialog').open||window.MF_RELEASE_LOCKED||navigator.onLine===false)return;refreshingShared=true;try{await api.verifySession();await recoverRestoredCatalog();await queueSync().catch(()=>{});hydrating=true;if(!dirty.has('book'))await bookSync.pull({replaceLocal:true});for(const name of Object.keys(KEYS))if(!dirty.has(name))await moduleSync.pull(name,{replaceLocal:true});reconcileNotifications();render();void nativeReminderRefresh();}catch(e){$('connection').textContent='Se conserva la información local. '+e.message;if(e.name==='BookSyncConflict'||e.name==='SyncConflict')$('connection').append(button('Conservar copia y recuperar información compartida',resolveConflict,'secondary'));}finally{hydrating=false;refreshingShared=false;}}
async function resolveConflict(){if(!confirm('Se descargará una copia cifrada de los cambios locales antes de recuperar la información compartida. Los cambios locales pendientes no se enviarán automáticamente. ¿Continuar?'))return;await backup();hydrating=true;try{await bookSync.pull({replaceLocal:true});dirty.delete('book');for(const name of Object.keys(KEYS)){await moduleSync.pull(name,{replaceLocal:true});dirty.delete(name);}storage.setItem('mf_integrated_pending',JSON.stringify([...dirty]));render();$('connection').textContent='Información compartida recuperada; la copia local previa se conserva.';}finally{hydrating=false;}}
window.addEventListener('online',()=>void refreshShared());window.addEventListener('offline',()=>{$('connection').textContent='Sin conexión. Los cambios se conservan cifrados y pendientes de envío.';});document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshShared();});setInterval(()=>{if(!document.hidden)void refreshShared();},60000);
window.addEventListener('pagehide',()=>{vault.lock();});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
const nativePending=new Map();let nativeRegisteredEpoch=null,nativeRegistering=null,nativeStateEnabled=false,nativeRouting=false;
window.MF_DEVICE_REQUEST=(type,extra)=>nativeRequest(type,extra);function nativeRequest(type,extra={}){if(!window.MF_NATIVE)return Promise.reject(Error('Esta opción requiere Android'));return new Promise((resolve,reject)=>{const id=uid(),timer=setTimeout(()=>{nativePending.delete(id);reject(Error('Android no respondió. Puedes seguir usando los avisos internos.'));},type==='downloadFinish'?180000:20000);nativePending.set(id,{resolve,reject,timer});MF_NATIVE.postMessage(JSON.stringify({id,type,...extra}));});}
function renderOperationalStatus(target){const info=JSON.parse(storage.getItem('mf_operational_evidence')||'{}'),prefs=read('preferences'),next=MF_STATUS.next(prefs.backupSettings);target.append(el('p','Conexión: '+(navigator.onLine===false?'Sin red':'Red disponible; no equivale a sincronización confirmada')),el('p','Última sincronización confirmada: '+(storage.getItem('mf_last_confirmed_sync')||'Sin evidencia en este dispositivo')),el('p','Módulos con cambios pendientes: '+dirty.size),el('p','Acciones de avisos pendientes: '+(JSON.parse(storage.getItem('mf_notification_pending_intents')||'[]').length)),el('p','Último respaldo remoto exitoso: '+(info.backupSuccess?.at||'Sin verificar')),el('p','Ventana de respaldo programada: '+(next||'Sin determinar')+'; no confirma su ejecución'),el('p','Versión instalada: 2.7.6 · Publicada verificada: '+(info.publishedVersion||'Sin consultar')),el('p','Último fallo de respaldo comprobado: '+(info.backupFailure?.at||'Sin evidencia de fallo')),button('Actualizar evidencia de respaldo y versión',async()=>{await MF_STATUS.check(storage);render();}),button('Consultar ayuda de sincronización',()=>MF_HELP.contextual('',{topicId:'estado'}),'secondary'));}
if(window.MF_NATIVE)MF_NATIVE.onmessage=e=>{try{const result=JSON.parse(e.data),pending=nativePending.get(result.id);if(!pending)return;clearTimeout(pending.timer);nativePending.delete(result.id);result.error?pending.reject(Error(result.error)):pending.resolve(result);}catch{}};
async function nativeReminderRefresh(){if(!window.MF_NATIVE||!ready||locked)return;const enabled=storage.getItem('mf_native_reminders_enabled')==='true';if(!enabled){nativeStateEnabled=false;await nativeRequest('clearState').catch(()=>{});return;}try{if(nativeRegistering)return await nativeRegistering;const epoch=session().epoch;if(nativeRegisteredEpoch!==epoch){nativeRegistering=(async()=>{await api.verifySession();const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(session().owner)),owner=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');const {registration}=await nativeRequest('prepareState',{owner});const registered=await api.nativeNotificationRegister(registration.device,registration.token,true);await nativeRequest('activateState',{lastSeq:registered.lastSeq,publicKey:config.publicKey});registration.token='';nativeRegisteredEpoch=epoch;nativeStateEnabled=true;})();try{await nativeRegistering;}finally{nativeRegistering=null;}}await nativeRequest('syncState');await consumeNativeRoute();}catch(e){tell('Notificaciones internas disponibles. No se sincronizaron los avisos Android: '+e.message,true);}}
async function consumeNativeRoute(){if(!window.MF_NATIVE||!ready||locked||nativeRouting)return;nativeRouting=true;try{const route=await nativeRequest('noticeRoute');if(!route.notificationHash)return;let selected;for(const n of read('notifications')){if(MF_NOTIFICATION_STATE.control(n))continue;const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(n.id))),hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');if(hash===route.notificationHash){selected=n;break;}}if(selected&&!selected.read)notificationAction(selected,'read');const destination=['schedules','credit','planning','calendar','forecast','backups','status','notifications'].includes(selected?.module)?selected.module:'notifications';navigate(destination);if(selected)tell(selected.title+' — Aviso leído. Esto no registra pagos ni atiende la obligación.');}finally{nativeRouting=false;}}
window.addEventListener('mf:native-notice',()=>void consumeNativeRoute());
function nativeNoticeTest(){const rows=read('notifications');rows.push({id:'test:'+uid(),title:'Notificación de prueba de MisFinanzas',nativeType:'test',module:'notifications',read:false,readAt:null,createdAt:new Date().toISOString()});save('notifications',rows);queueSync().then(()=>nativeReminderRefresh()).then(()=>tell('Prueba guardada y solicitada a Android. Verifica la recepción; el sistema puede retrasarla.')).catch(e=>tell(e.message,true));}
for(const [v,label]of [['search','Buscar información'],['setup','Configuración inicial'],['exports','Exportar información'],['status','Estado de funcionamiento']])$('userMenu').querySelector('.menu').append(button(label,()=>navigate(v),'secondary'));
const accessHelp=el('a','Consultar ayuda sin iniciar sesión');accessHelp.href='help-offline.html';$('access').append(accessHelp);if('serviceWorker'in navigator&&location.hostname!=='appassets.androidplatform.net')navigator.serviceWorker.register('help-sw.js').catch(()=>{});
let invitedEmail;
function handleInvitationLink(){
 if(new URLSearchParams(location.hash.slice(1)).get('type')!=='invite')return;
 const fragment=location.hash;
 history.replaceState(null,'',location.pathname+location.search);
 if(ready){tell('Cierra sesión y vuelve a abrir la invitación.',true);return;}
 form('Aceptar invitación privada',[
  field('newPassword','Nueva contraseña','password',''),
  field('confirmPassword','Confirmar nueva contraseña','password','')
 ],async data=>{
  if(data.newPassword!==data.confirmPassword)throw Error('Las contraseñas no coinciden');
  invitedEmail=await api.acceptInvitation(fragment,data.newPassword);
  $('email').value=invitedEmail;
  $('accessStatus').textContent='Invitación aceptada. Inicia sesión para configurar tus finanzas.';
 });
}
window.addEventListener('hashchange',handleInvitationLink);
handleInvitationLink();
function handleRecoveryLink(){if(new URLSearchParams(location.hash.replace(/^#/,'' )).get('type')!=='recovery')return;const fragment=location.hash;history.replaceState(null,'',location.pathname+location.search);form('Recuperar contraseña',[field('newPassword','Nueva contraseña','password',''),field('confirmPassword','Confirmar nueva contraseña','password','')],async d=>{if(d.newPassword!==d.confirmPassword)throw Error('Las contraseñas no coinciden');await api.recoverPassword(fragment,d.newPassword);closingSession=true;$('loginForm').hidden=true;try{await api.logout();}catch{}finally{closingSession=false;$('loginForm').hidden=false;$('access').hidden=false;}$('editFields').replaceChildren();$('accessStatus').textContent='Contraseña actualizada. Inicia sesión. Se usará únicamente tu contraseña vigente; cualquier copia cifrada anterior se conservará sin borrarla.';});}
window.addEventListener('hashchange',handleRecoveryLink);handleRecoveryLink();
// Install the existing transition only after this document owns the shared session and vault.
window.MF_VAULT_CONTEXT=vault;const transition=document.createElement('script');transition.src='release-transition.js?v=2.7.6';transitionReady=new Promise((resolve,reject)=>{transition.onload=()=>{for(const input of document.querySelectorAll('#mfReleaseDialog input[type=password]'))addPasswordVisibility(input);resolve();};transition.onerror=()=>reject(Error('No se pudo cargar la transición privada. Recarga la aplicación.'));});document.body.append(transition);

if(window.MF_BIO){const access=button('Ingresar con huella',biometricEntry);access.id='bioAccess';access.hidden=true;$('loginForm').querySelector('.actions').append(access);const unlock=button('Desbloquear con huella',biometricEntry);unlock.id='bioUnlock';unlock.hidden=true;$('lockSignOut').before(unlock);bioControls();
 void bioRequest('status').then(d=>{
  bioEnabled=d.enabled===true;
  bioAvailable=d.available===true;
  bioControls();
  if(ready&&view==='security')render();
  if(bioEnabled&&bioAvailable&&!ready&&!$('editDialog').open&&!$('password').value)void biometricEntry();
 }).catch(()=>{});
}

