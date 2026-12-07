const {test,expect}=require('@playwright/test');
const {fresh}=require('../make-book-fixture.cjs');
test('Acceptance: internal hide dialog, beneficiary classification, TC in expenses and loan distinction',async({page})=>{
 test.setTimeout(65000);
 const mobile=test.info().project.name==='mobile';
 if(mobile)await page.addInitScript(()=>{window.MF_NATIVE={postMessage(raw){const {id}=JSON.parse(raw);queueMicrotask(()=>window.MF_NATIVE.onmessage({data:JSON.stringify({id})}));}};});
 const data={book:{revision:1,payload:structuredClone(fresh)},catalogs:{revision:1,payload:{categories:[{id:'family',name:'Familia',type:'Gasto',parent:null,active:true}],people:[],bills:[]}}};
 const owner='11111111-1111-4111-8111-111111111111';
 await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',route=>{
  const req=route.request(),u=new URL(req.url());let value;
  if(u.pathname==='/auth/v1/token')value={access_token:'synthetic-only',refresh_token:'synthetic-only',expires_in:3600,user:{id:owner,email:'qa@example.invalid',email_confirmed_at:'2026-01-01',updated_at:'2026-01-01'}};
  else if(u.pathname==='/auth/v1/user')value={id:owner,email:'qa@example.invalid',email_confirmed_at:'2026-01-01',updated_at:'2026-01-01'};
  else if(u.pathname.endsWith('/current_access_active'))value=true;
  else if(u.pathname.endsWith('/book_sync_contract'))value={version:1,protected:true,enabled:true,authorized:true};
  else if(u.pathname.endsWith('/get_module_state')){const m=data[u.searchParams.get('p_module')];value=m?[m]:[];}
  else if(u.pathname.endsWith('/put_module_state')){const body=req.postDataJSON();const current=data[body.p_module]?.revision||0;data[body.p_module]={revision:current+1,payload:body.p_payload};value=current+1;}
  else if(u.pathname.endsWith('/release_status'))value={phase:'testing',test_mode:true,can_launch:true,test_owner:owner};
  else if(u.pathname==='/auth/v1/logout')value={};
  else return route.fulfill({status:404,json:{message:'Unexpected synthetic request'}});
  return route.fulfill({status:200,json:value});
 });
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 await page.goto('/');
 await page.locator('#email').fill('qa@example.invalid');
 await page.locator('#password').fill('Synthetic+QA!12345');
 await page.locator('#signIn').click();
 await expect(page.locator('#application')).toBeVisible();
 const header=page.locator('#application > header .identity');
 if(!mobile){
  await expect(header.locator('.brand-symbol')).toBeVisible();
  await expect(header.getByText('MisFinanzas',{exact:false})).toBeVisible();
 }else{
  await expect(page.locator('#androidTitle')).toBeVisible();
  await expect(page.locator('#androidTitle')).toHaveText('MisFinanzas');
  await expect(page.locator('#userIdentity .user-avatar')).toBeVisible();
 }
 await page.screenshot({path:'evidence/inicio-'+test.info().project.name+'.png',fullPage:true});

 async function navigate(view,label){
  if(mobile){
   await page.locator('#navigation').getByRole('button',{name:'Más',exact:true}).click();
   await page.locator('#content').getByRole('button',{name:new RegExp('^'+label)}).click();
  }else await page.locator('#navigation').getByRole('button',{name:label,exact:true}).click();
  await expect(page.locator('#pageTitle')).toHaveText(view);
 }
 await navigate('Beneficiarios','Beneficiarios');
 await page.getByRole('button',{name:'Agregar beneficiario'}).click();
 await page.locator('#field-name').fill('Hija sintética');
 await page.locator('#field-categoryId').selectOption('family');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#content')).toContainText('Familia');
 await navigate('Tarjetas y préstamos','Tarjetas y préstamos');
 await expect(page.locator('#content')).toContainText('Préstamos otorgados');
 const original=await page.evaluate(()=>JSON.stringify(MF_APP_STORE.read().state.bank.events));
 await page.getByRole('button',{name:'Prestar dinero',exact:true}).click();
 await page.locator('#field-person').fill('Hija sintética');
 await page.locator('#field-categoryId').selectOption('family');
 await page.locator('#field-amount').fill('1000');
 await page.locator('#saveRecord').click();
 const confirmLoan=page.getByRole('dialog',{name:'Confirmar operación'});
 await expect(confirmLoan).toContainText('salida real del capital');
 await confirmLoan.getByRole('button',{name:'Cancelar'}).click();
 await expect(confirmLoan).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.stringify(MF_APP_STORE.read().state.bank.events))).toBe(original);
 const cancel=page.locator('#editDialog').getByRole('button',{name:'Cancelar',exact:true});
 if(await cancel.isVisible())await cancel.click();

 await page.getByRole('button',{name:'Nueva tarjeta',exact:true}).click();
 await page.locator('#field-name').fill('TC sintética');
 await page.locator('#field-limit').fill('90000');
 await page.locator('#saveRecord').click();
 if(mobile)await page.locator('.android-credit-card summary').filter({hasText:'Configuración'}).click();
 await expect(page.getByRole('button',{name:'Editar tarjeta'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Intereses y cuota de manejo'})).toBeVisible();
 if(mobile)await page.locator('#navigation').getByRole('button',{name:'Movimientos',exact:true}).click();
 else await page.locator('#navigation').getByRole('button',{name:'Movimientos',exact:true}).click();
 if(mobile)await page.getByRole('button',{name:'Nuevo movimiento',exact:true}).click();
 await page.getByRole('button',{name:'Gasto',exact:true}).click();
 await page.locator('#field-from').selectOption({label:'Tarjeta de crédito · TC sintética'});
 await page.locator('#field-concept').fill('Compra TC sintética');
 await page.locator('#field-amount').fill('10000');
 await page.locator('#field-terms').fill('2');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#editDialog')).toBeHidden();
 const ledger=await page.evaluate(()=>{
  const state=MF_APP_STORE.read().state;
  return {
   cardPurchases:state.debt.entries.filter(e=>e.kind==='card_purchase'&&e.name==='Compra TC sintética').length,
   bankDebits:state.bank.events.filter(e=>e.concept==='Compra TC sintética').length,
   cardBalance:state.debt.cards.find(c=>c.name==='TC sintética')?.purchases.reduce((sum,p)=>sum+p.amount,0)
  };
 });
 expect(ledger).toEqual({cardPurchases:1,bankDebits:0,cardBalance:10000});
 await navigate('Tarjetas y préstamos','Tarjetas y préstamos');
 if(mobile)await page.locator('.android-credit-card summary').filter({hasText:'Cuotas'}).click();
 await expect(page.locator('#content')).toContainText('Compra TC sintética');
 await expect(page.locator('#content')).toContainText('10.000');
 if(mobile)await page.locator('.android-credit-card summary').filter({hasText:'Configuración'}).click();
 await page.getByRole('button',{name:'Editar tarjeta',exact:true}).click();
 await page.locator('#field-name').fill('TC sintética editada');
 await page.locator('#field-limit').fill('120000');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#editDialog')).toBeHidden();
 const edited=await page.evaluate(()=>{
  const s=MF_APP_STORE.read().state;
  const c=s.debt.cards.find(c=>c.name==='TC sintética editada');
  return {limit:c?.limit,capital:c?.purchases.reduce((n,p)=>n+p.amount,0),entries:s.debt.entries.filter(e=>e.kind==='card_purchase'&&e.name==='Compra TC sintética').length};
 });
 expect(edited).toEqual({limit:120000,capital:10000,entries:1});
 await navigate('Cuentas','Cuentas');
 await page.getByRole('button',{name:'Ocultar',exact:true}).first().click();
 await expect(page.locator('dialog.mf-inline-confirm')).toBeVisible();
 await page.locator('dialog.mf-inline-confirm').getByRole('button',{name:'Cancelar'}).click();
 await expect(page.locator('dialog.mf-inline-confirm')).toHaveCount(0);
 const capture=async name=>{
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:'evidence/modulo-'+name+'-'+test.info().project.name+'.png',fullPage:true});
 };
 await capture('cuentas');
 for(const [view,label,slug] of [
  ['Tarjetas y préstamos','Tarjetas y préstamos','creditos'],
  ['Obligaciones y suscripciones',mobile?'Obligaciones y suscripciones':'Obligaciones','obligaciones'],
  ['Beneficiarios','Beneficiarios','beneficiarios'],
  ['Categorías','Categorías','categorias'],
  ['Indicadores',mobile?'Indicadores y gráficos':'Indicadores','indicadores'],
 ]){
  await navigate(view,label);
  await capture(slug);
 }
 await page.locator('#navigation').getByRole('button',{name:'Movimientos',exact:true}).click();
 if(mobile)await page.getByRole('button',{name:'Nuevo movimiento',exact:true}).click();
 await page.getByRole('button',{name:'Transferencia',exact:true}).click();
 await page.locator('#field-from').selectOption('z');
 await page.locator('#field-to').selectOption('a');
 await page.locator('#field-amount').fill('200');
 await page.locator('#field-concept').fill('Transferencia sintética de aceptación');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#content')).toContainText('Transferencia sintética de aceptación');
 if(mobile){
  await page.getByRole('button',{name:'Gastos',exact:true}).click();
  await expect(page.locator('.android-movement-list')).not.toContainText('Transferencia sintética de aceptación');
  await page.getByRole('button',{name:'Transferencias',exact:true}).click();
  const search=page.getByRole('searchbox',{name:'Buscar movimiento'});
  await search.fill('sin resultado');
  await expect(page.locator('.android-movement-list')).toContainText('No hay movimientos');
  await search.fill('sintética de aceptación');
  await expect(page.locator('.android-movement-list')).toContainText('Transferencia sintética de aceptación');
 }
 await capture('movimientos');
 await page.locator('#navigation').getByRole('button',{name:'Planes',exact:true}).click();
 await capture('planes');
 await page.locator('#userIdentity').click();
 await page.locator('#userMenu').getByRole('button',{name:'Notificaciones',exact:true}).click();
 await capture('notificaciones');
});

test('Suspended identity cannot open financial application',async({page})=>{
 const owner='22222222-2222-4222-8222-222222222222';
 let checks=0,financialRequests=0;
 await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/auth/v1/token')return route.fulfill({json:{access_token:'synthetic-only',refresh_token:'synthetic-only',expires_in:3600,user:{id:owner,email:'suspended@example.invalid',email_confirmed_at:'2026-01-01'}}});
  if(u.pathname==='/auth/v1/user')return route.fulfill({json:{id:owner,email:'suspended@example.invalid',email_confirmed_at:'2026-01-01',factors:[]}});
  if(u.pathname.endsWith('/current_access_active')){checks++;return route.fulfill({json:false});}
  if(u.pathname.endsWith('/emergency_recovery_pending'))return route.fulfill({json:false});
  if(u.pathname.includes('/rest/v1/'))financialRequests++;
  return route.fulfill({status:403,json:{message:'Denied'}});
 });
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 await page.goto('/');
 await page.locator('#email').fill('suspended@example.invalid');
 await page.locator('#password').fill('Synthetic+QA!12345');
 await page.locator('#signIn').click();
 await expect.poll(()=>checks).toBeGreaterThan(0);
 await expect(page.locator('#application')).toBeHidden();
 expect(financialRequests).toBe(0);
});

test('Active session rejects operations after suspension',async({page})=>{
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  let active=true,closed=0,reads=0;
  const user={id:'33333333-3333-4333-8333-333333333333',email:'qa@example.invalid',email_confirmed_at:'2026-01-01'};
  const client=MF_SESSION_CLIENT.create({base:'https://synthetic.supabase.co',key:window.MF_SAFETY.publicKey('sb_publishable_synthetic_12345678901234567890')?'sb_publishable_synthetic_12345678901234567890': 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.synthetic',onClose:()=>closed++,fetch:async(url)=>{
   const p=new URL(url).pathname;
   let value;
   if(p==='/auth/v1/token')value={access_token:'synthetic',refresh_token:'synthetic',expires_in:3600,user};
   else if(p.endsWith('/current_access_active'))value=active;
   else if(p==='/auth/v1/user')value=user;
   else if(p.endsWith('/get_module_state')){reads++;value=[];}
   else throw Error('Unexpected synthetic endpoint');
   return new Response(JSON.stringify(value),{status:200});
  }});
  await client.login(user.email,'synthetic');
  await client.get('book');
  active=false;
  let denied=false;
  try{await client.get('book');}catch(e){denied=e.status===403;}
  let cleared=false;
  try{client.session();}catch{cleared=true;}
  return {denied,cleared,closed,reads};
 });
 expect(result).toEqual({denied:true,cleared:true,closed:1,reads:1});
});

 test('Personal backup status uses authenticated owner scope and rejects suspension',async({page})=>{
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 await page.goto('/');
 const result=await page.evaluate(async()=>{
 let active=true,calls=0,scoped=false;
 const user={id:'44444444-4444-4444-8444-444444444444',email:'qa@example.invalid',email_confirmed_at:'2026-01-01'};
 const client=MF_SESSION_CLIENT.create({base:'https://synthetic.supabase.co',key:'sb_publishable_synthetic_12345678901234567890',fetch:async(url,options)=>{
 const p=new URL(url);let value;
 if(p.pathname==='/auth/v1/token')value={access_token:'synthetic',refresh_token:'synthetic',expires_in:3600,user};
 else if(p.pathname==='/auth/v1/user')value=user;
 else if(p.pathname.endsWith('/current_access_active'))value=active;
 else if(p.pathname.endsWith('/personal_backup_status')){calls++;scoped=options.headers.Authorization==='Bearer synthetic'&&options.headers['Accept-Profile']==='mf_next'&&!p.search&&!options.body;value={status:'pending',dataRevision:16,backedRevision:15};}
 else throw Error('Unexpected synthetic endpoint');
 return new Response(JSON.stringify(value),{status:200});
 }});
 await client.login(user.email,'synthetic');const status=await client.personalBackupStatus();active=false;let denied=false;try{await client.personalBackupStatus();}catch(e){denied=e.status===403;}return {status,calls,scoped,denied};
 });
 expect(result).toEqual({status:{status:'pending',dataRevision:16,backedRevision:15},calls:1,scoped:true,denied:true});
 });

for(const admin of [false,true])test(`Permanent test account controls: administrator=${admin}`,async({page})=>{
 const native=test.info().project.name==='mobile';
 if(native)await page.addInitScript(()=>{window.MF_NATIVE={postMessage(raw){const {id}=JSON.parse(raw);queueMicrotask(()=>window.MF_NATIVE.onmessage({data:JSON.stringify({id})}));}};});
 const owner='11111111-1111-4111-8111-111111111111';
 let state='active';
 let reads=0;
 const mutations=[];
 await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',route=>{
  const request=route.request();
  const url=new URL(request.url());
  const part=url.pathname.split('/').at(-1);
  const user={id:owner,email:'qa@example.invalid',email_confirmed_at:'2026-01-01'};
  const responses={
   token:{access_token:'synthetic-only',refresh_token:'synthetic-only',expires_in:3600,user},
   user,current_access_active:true,
   book_sync_contract:{version:1,protected:true,enabled:true,authorized:true},
   get_module_state:url.searchParams.get('p_module')==='book'?[{revision:1,payload:structuredClone(fresh)}]:[],
   release_status:{phase:'testing',test_mode:true,can_launch:true,test_owner:owner},
   is_platform_admin:admin
  };
  if(part==='admin_test_status'){reads++;return route.fulfill({json:{configured:true,status:state}});}
  if(part==='admin_set_test_active'){
   const payload=request.postDataJSON();
   mutations.push(payload);
   state=payload.p_active?'active':'suspended';
   return route.fulfill({json:true});
  }
  if(Object.hasOwn(responses,part))return route.fulfill({json:responses[part]});
  return route.fulfill({status:404,json:{message:'Unexpected synthetic request'}});
 });
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 await page.goto('/');
 await page.locator('#email').fill('qa@example.invalid');
 await page.locator('#password').fill('Synthetic+QA!12345');
 await page.locator('#signIn').click();
 await expect(page.locator('#application')).toBeVisible();
 await page.locator('#userIdentity').click();
 await page.locator('#userMenu').getByRole('button',{name:'Seguridad y acceso'}).click();
 await expect(page.locator('#pageTitle')).toHaveText('Seguridad y acceso');
 if(!admin||native){
  await expect(page.getByRole('heading',{name:'Usuario permanente de pruebas'})).toHaveCount(0);
  expect(reads).toBe(0);
  expect(mutations).toEqual([]);
 }else{
  await page.getByRole('button',{name:'Suspender usuario de pruebas'}).click();
  await page.getByRole('dialog',{name:'Suspender identidad de pruebas'}).getByRole('button',{name:'Cancelar'}).click();
  expect(mutations).toEqual([]);
  await page.getByRole('button',{name:'Suspender usuario de pruebas'}).click();
  await page.getByRole('dialog',{name:'Suspender identidad de pruebas'}).getByRole('button',{name:'Aceptar'}).click();
  await page.getByRole('button',{name:'Habilitar usuario de pruebas'}).click();
  await page.getByRole('dialog',{name:'Habilitar identidad de pruebas'}).getByRole('button',{name:'Aceptar'}).click();
  await expect(page.getByRole('button',{name:'Suspender usuario de pruebas'})).toBeVisible();
  expect(mutations).toEqual([{p_active:false},{p_active:true}]);
 }
});

test('Initial setup saves progress, restores it on reopening and finalizes explicitly',async({page})=>{
 const owner='11111111-1111-4111-8111-111111111111';
 const user={id:owner,email:'qa@example.invalid',email_confirmed_at:'2026-01-01'};
 let progress={revision:0,completedSteps:[],finishedAt:null};
 await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',route=>{
  const request=route.request();
  const url=new URL(request.url());
  const method=url.pathname.split('/').at(-1);
  if(method==='save_personal_onboarding'){
   const value=request.postDataJSON();
   expect(value.p_revision).toBe(progress.revision);
   progress={revision:progress.revision+1,completedSteps:value.p_steps,finishedAt:value.p_finish?'2026-12-06T00:00:00Z':null};
   return route.fulfill({json:progress});
  }
  const responses={token:{access_token:'synthetic-only',refresh_token:'synthetic-only',expires_in:3600,user},
   user,current_access_active:true,book_sync_contract:{version:1,protected:true,enabled:true,authorized:true},
   get_module_state:url.searchParams.get('p_module')==='book'?[{revision:1,payload:structuredClone(fresh)}]:[],
   release_status:{phase:'testing',test_mode:true,test_owner:owner},get_personal_onboarding:progress};
  return Object.hasOwn(responses,method)?route.fulfill({json:responses[method]}):route.fulfill({status:404,json:{message:'Unexpected synthetic request'}});
 });
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 async function open(){
  await page.goto('/');
  await page.locator('#email').fill('qa@example.invalid');
  await page.locator('#password').fill('Synthetic+QA!12345');
  await page.locator('#signIn').click();
  await expect(page.locator('#application')).toBeVisible();
  await page.locator('#userIdentity').click();
  await page.locator('#userMenu').getByRole('button',{name:'Configuración inicial',exact:true}).click();
 }
 await open();
 const accounts=page.locator('#content section.card').filter({has:page.getByRole('heading',{name:'Cuentas y saldos iniciales'})});
 await accounts.getByRole('button',{name:'Marcar revisado'}).click();
 await expect(accounts.getByRole('button',{name:'Marcar pendiente'})).toBeVisible();
 expect(progress.completedSteps).toEqual(['accounts']);
 await open();
 await expect(accounts.getByRole('button',{name:'Marcar pendiente'})).toBeVisible();
 await page.getByRole('button',{name:'Finalizar configuración'}).click();
 await expect(page.locator('#content')).toContainText('Configuración inicial finalizada');
 expect(progress.revision).toBe(2);
});

test('Inicio includes the estimated card payment without posting a debit',async({page})=>{
 const {book}=require('../make-book-fixture.cjs');
 const owner='11111111-1111-4111-8111-111111111111';
 const user={id:owner,email:'qa@example.invalid',email_confirmed_at:'2026-01-01'};
 const modules={
  book:{revision:1,payload:book},
  preferences:{revision:1,payload:{version:1,notificationDays:3,idleMinutes:15,periods:[],
   creditDates:{card:{cutDay:15,payDay:1}}}},
 };
 let moduleWrites=0;
 await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/auth/v1/token')return route.fulfill({json:{access_token:'synthetic',refresh_token:'synthetic',user}});
  if(url.pathname==='/auth/v1/user')return route.fulfill({json:user});
  if(url.pathname.endsWith('/current_access_active'))return route.fulfill({json:true});
  if(url.pathname.endsWith('/book_sync_contract'))return route.fulfill({json:{version:1,protected:true,enabled:true,authorized:true}});
  if(url.pathname.endsWith('/release_status'))return route.fulfill({json:{phase:'unavailable'}});
  if(url.pathname.endsWith('/get_module_state')){
   const row=modules[url.searchParams.get('p_module')];
   return route.fulfill({json:row?[row]:[]});
  }
  if(url.pathname.endsWith('/put_module_state')){
   const body=route.request().postDataJSON(),revision=(modules[body.p_module]?.revision||0)+1;
   if(body.p_module==='book')moduleWrites++;
   modules[body.p_module]={revision,payload:body.p_payload};
   return route.fulfill({json:revision});
  }
  return route.fulfill({status:404,json:{message:'Unconfigured synthetic request'}});
 });
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 await page.goto('/');
 await page.locator('#email').fill(user.email);
 await page.locator('#password').fill('Synthetic+QA!12345');
 await page.locator('#signIn').click();
 const payment=page.getByRole('button',{name:/Pago tarjeta: Tarjeta sintética/}).first();
 await expect(payment).toContainText('Estimado');
 await expect(payment).toContainText('1.500');
 await payment.click();
 await expect(page.locator('#pageTitle')).toHaveText('Tarjetas y préstamos');
 expect(moduleWrites).toBe(0);
});
