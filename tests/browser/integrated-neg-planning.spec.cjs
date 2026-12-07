const {test,expect}=require('@playwright/test');
const {fresh}=require('../make-book-fixture.cjs');

// Current integrated application, not the old component-only app.html harness.
// Both identities and all records are synthetic. No hosted Supabase writes.
test('NEG-05/06/10: authenticated planning, subscriptions, component payment and owner-scoped persistence',async({page})=>{
 test.setTimeout(95000);
 const mobile=test.info().project.name==='mobile';
 if(mobile)await page.addInitScript(()=>{window.MF_NATIVE={postMessage(raw){const {id}=JSON.parse(raw);queueMicrotask(()=>window.MF_NATIVE.onmessage({data:JSON.stringify({id})}));}};});
 const owner='11111111-1111-4111-8111-111111111111';
 const remote={book:{revision:1,payload:structuredClone(fresh)},catalogs:{revision:1,payload:{categories:[{id:'family',name:'Familia',type:'Gasto',parent:null,active:true}],people:[],bills:[]}}};
 await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',route=>{
  const req=route.request(),u=new URL(req.url());let value;
  if(u.pathname==='/auth/v1/token')value={access_token:'synthetic-only',refresh_token:'synthetic-only',expires_in:3600,user:{id:owner,email:'qa@example.invalid',email_confirmed_at:'2026-01-01',updated_at:'2026-01-01'}};
  else if(u.pathname==='/auth/v1/user')value={id:owner,email:'qa@example.invalid',email_confirmed_at:'2026-01-01'};
  else if(u.pathname.endsWith('/current_access_active'))value=true;
  else if(u.pathname.endsWith('/book_sync_contract'))value={version:1,protected:true,enabled:true,authorized:true};
  else if(u.pathname.endsWith('/get_module_state')){const m=remote[u.searchParams.get('p_module')];value=m?[m]:[];}
  else if(u.pathname.endsWith('/put_module_state')){const body=req.postDataJSON(),revision=(remote[body.p_module]?.revision||0)+1;remote[body.p_module]={revision,payload:body.p_payload};value=revision;}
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
 const initial=await page.evaluate(()=>MF_APP_STORE.read().state.bank.events.length);
 const planButton=page.locator('#navigation').getByRole('button',{name:'Planes',exact:true});
 await planButton.click();
 await expect(page.locator('#pageTitle')).toHaveText('Planificación');
 await page.getByRole('button',{name:'Presupuesto',exact:true}).click();
 await page.locator('#field-category').selectOption('Familia');
 await page.locator('#field-month').fill('2027-01');
 await page.locator('#field-limit').fill('5000');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#editDialog')).toBeHidden();
 await expect(page.locator('#content')).toContainText('Familia');
 await page.getByRole('button',{name:'Meta',exact:true}).click();
 await page.locator('#field-name').fill('Fondo QA');
 await page.locator('#field-accountId').selectOption('z');
 await page.locator('#field-target').fill('10000');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#editDialog')).toBeHidden();
 await page.getByRole('button',{name:'Reserva',exact:true}).click();
 await page.locator('#field-name').fill('Reserva QA');
 await page.locator('#field-accountId').selectOption('z');
 await page.locator('#field-amount').fill('3000');
 await page.locator('#field-goalId').selectOption({label:'Fondo QA'});
 await page.locator('#saveRecord').click();
 await expect(page.locator('#editDialog')).toBeHidden();
 await expect(page.locator('#content')).toContainText('Reserva QA');
 expect(await page.evaluate(()=>MF_APP_STORE.read().state.bank.events.length)).toBe(initial);
 if(mobile){
  await page.locator('#navigation').getByRole('button',{name:'Más',exact:true}).click();
  await page.locator('#content').getByRole('button',{name:/^Obligaciones y suscripciones/}).click();
 }else await page.locator('#navigation').getByRole('button',{name:'Obligaciones',exact:true}).click();
 await expect(page.locator('#pageTitle')).toHaveText('Obligaciones y suscripciones');
 async function createSchedule(name,kind,type,amount,parts){
  await page.getByRole('button',{name:'Agregar obligación o suscripción'}).click();
  await page.locator('#field-name').fill(name);
  await page.locator('#field-kind').selectOption(kind);
  await page.locator('#field-type').selectOption(type);
  await page.locator('#field-amount').fill(String(amount));
  await page.locator('#field-accountId').selectOption('z');
  await page.locator('#field-date').fill('2027-01-15');
  if(parts)await page.locator('#field-parts').fill(parts);
  await page.locator('#saveRecord').click();
  await expect(page.locator('#editDialog')).toBeHidden();
  await expect(page.locator('#content')).toContainText(name);
 }
 await createSchedule('Suscripción QA','subscription','semiannual',6000,'');
 await createSchedule('Coomeva QA','obligation','monthly',480000,'Médico | Familia | | 50000\nAporte | Familia | | 370000\nAhorro | Familia | | 60000');
 expect(await page.evaluate(()=>MF_APP_STORE.read().state.bank.events.length)).toBe(initial);
 const row=page.getByRole('row').filter({hasText:'Coomeva QA'}).filter({has:page.getByRole('button',{name:'Registrar pago'})}).first();
 await row.getByRole('button',{name:'Registrar pago'}).click();
 await page.locator('#field-from').selectOption('z');
 await page.locator('#field-part_0').fill('25000');
 await page.locator('#field-part_1').fill('0');
 await page.locator('#field-part_2').fill('0');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#editDialog')).toBeHidden();
 await expect(page.locator('#content')).toContainText('Parcial');
 const posted=await page.evaluate(()=>{const es=MF_APP_STORE.read().state.bank.events.filter(e=>e.concept==='Coomeva QA');return es.map(e=>({type:e.type,amount:e.amount,parts:(e.allocations||[]).map(a=>a.amount)}));});
 expect(posted).toEqual([{type:'expense',amount:25000,parts:[25000]}]);
 expect(await page.evaluate(()=>MF_APP_STORE.read().state.bank.events.length)).toBe(initial+1);
 await expect.poll(()=>remote.planning?.payload?.goals?.some(g=>g.name==='Fondo QA')).toBe(true);
 await expect.poll(()=>remote.reminders?.payload?.some(x=>x.name==='Suscripción QA'&&x.type==='semiannual')).toBe(true);
 await expect.poll(()=>remote.book?.payload?.bank?.events?.some(x=>x.concept==='Coomeva QA')).toBe(true);
});
