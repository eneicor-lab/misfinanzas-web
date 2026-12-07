const {test,expect}=require('@playwright/test'),fs=require('fs'),path=require('path');
test('276 integrated changed flows: helpers, financing, planning, exports, recovery and bidirectional notification state',async({page,request,browser})=>{
 test.setTimeout(180000);const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());const routeBackend=async route=>{const u=new URL(route.request().url()),auth=u.pathname.startsWith('/auth/v1/'),response=await route.fetch({url:(auth?'http://127.0.0.1:9999':'http://127.0.0.1:3001')+u.pathname.replace(auth?'/auth/v1':'/rest/v1','')+u.search});await route.fulfill({response});};await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',routeBackend);
 const choose=async(selector,label)=>{const value=await page.locator(selector).locator('option').evaluateAll((options,label)=>options.find(o=>o.label.includes(label))?.value,label);if(!value)throw Error('Missing synthetic account '+label);await page.locator(selector).selectOption(value);};const click=async label=>{if(['Calendario','Flujo proyectado'].includes(label)){const more=page.locator('#navigation .desktop-more');if(await more.count()&&!await more.evaluate(el=>el.open))await more.locator('summary').click();}return page.getByRole('button',{name:label,exact:true}).click();},fill=(key,value)=>page.locator('#field-'+key).fill(String(value)),save=async()=>{await click('Guardar');try{
 const dialog=page.getByRole('dialog',{name:'Confirmar operación',exact:true});
 const form=page.locator('#editDialog');
 await Promise.race([dialog.waitFor({state:'visible'}),form.waitFor({state:'hidden'})]);
 if(await dialog.isVisible())await dialog.getByRole('button',{name:'Aceptar',exact:true}).click();
 await expect(form).not.toBeVisible();
 }catch(error){throw Error('Formulario '+await page.locator('#editTitle').textContent()+': '+await page.locator('#editError').textContent()+' '+await page.locator('#editForm').evaluate(f=>Array.from(f.elements).filter(e=>e.willValidate&&!e.checkValidity()).map(e=>e.name+': '+e.validationMessage).join('; ')));}},menu=async label=>{await page.locator('#userIdentity').click();await page.locator('#userMenu').getByRole('button',{name:label,exact:true}).click();};
 await page.goto('/');await page.locator('#email').fill('synthetic-ui@example.invalid');await page.locator('#password').fill('Synthetic+UI!123456');await click('Iniciar sesión');await expect(page.locator('#application')).toBeVisible();
 let backupPath;if(!process.env.MF_UI_FROM){
 // Existing form and financial engine, with optional wizard and contextual help that does not lose input.
 await click('Cuentas');await click('Nueva cuenta');await fill('name','Cuenta operaciones276');await fill('opening',2000000);await page.getByRole('button',{name:'Ayuda: Saldo inicial COP',exact:true}).click();await expect(page.locator('.context-help')).toBeVisible();await click('Volver al formulario');await expect(page.locator('#field-name')).toHaveValue('Cuenta operaciones276');await click('Usar asistente');await click('Continuar');await expect(page.locator('.guide-summary')).toContainText('Cuenta operaciones276');await click('Anterior');await expect(page.locator('#field-name')).toHaveValue('Cuenta operaciones276');await click('Continuar');await click('Confirmar y guardar');await expect(page.locator('#editDialog')).not.toBeVisible();
 await menu('Respaldos');const backupDownload=page.waitForEvent('download');await click('Descargar copia cifrada');const backup=await backupDownload;backupPath=test.info().outputPath('personal-before.json');await backup.saveAs(backupPath);const envelope=JSON.parse(fs.readFileSync(backupPath));expect(envelope.ciphertext).toBeTruthy();expect(fs.readFileSync(backupPath,'utf8')).not.toContain('Cuenta operaciones276');
 await click('Tarjetas y préstamos');await click('Prestar dinero');await fill('person','Persona ficticia276');await page.locator('#field-categoryId').selectOption({label:'Vivienda y hogar'});await choose('#field-accountId','Cuenta operaciones276');await fill('amount',300000);await fill('terms',3);await fill('interest',10000);await save();await expect(page.locator('#content')).toContainText('Persona ficticia276');
 await expect.poll(()=>page.evaluate(async()=>{
  const book=(await MF_BOOK_SESSION.get('book')).payload;
  const catalogs=(await MF_BOOK_SESSION.get('catalogs')).payload;
  const loan=book.bank.workspace?.receivables.find(row=>row.person==='Persona ficticia276');
  return Boolean(loan?.personId&&catalogs.people.some(person=>person.id===loan.personId));
 })).toBe(true);

 const loanCard=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Persona ficticia276',exact:true})});await loanCard.getByRole('button',{name:'Registrar cobro',exact:true}).click();await fill('principal',100000);await fill('interest',5000);await save();await expect(loanCard).toContainText('200.000');
 const loanNotice=()=>page.evaluate(async()=>{
  const book=await MF_BOOK_SESSION.get('book');
  const entry=book.payload.bank.workspace?.receivables.find(l=>l.person==='Persona ficticia276');
  if(!entry)return null;
  const shared=await MF_BOOK_SESSION.get('notifications');
  return shared?.payload.find(n=>n.id.startsWith('calendar:collection:'+entry.id+':')&&n.dueDate===MF_OPERATIONS.monthDate(entry.firstDue,1))||null;
 });
 await expect.poll(async()=>(await loanNotice())?.sourceInactive).toBe(false);
 const dueBeforePause=(await loanNotice()).dueDate;
 await loanCard.getByRole('button',{name:'Pausar recordatorios',exact:true}).click();
 await expect.poll(async()=>(await loanNotice())?.sourceInactive).toBe(true);
 await expect(loanCard).toContainText('200.000');
 await loanCard.getByRole('button',{name:'Reactivar recordatorios',exact:true}).click();
 await expect.poll(async()=>(await loanNotice())?.sourceInactive).toBe(false);
 expect((await loanNotice()).dueDate).toBe(dueBeforePause);
 await loanCard.getByRole('button',{name:'Regalo, condonación o pérdida',exact:true}).click();
 await page.locator('#field-classification').selectOption('support');
 await fill('reason','Ayuda familiar de prueba aislada');
 await save();
 await expect(loanCard).toContainText('Préstamo cerrado');
 await expect(loanCard).toContainText('Ayuda familiar');
 await loanCard.getByRole('button',{name:'Registrar recuperación posterior al cierre',exact:true}).click();
 await fill('amount',5000);await fill('concept','Recuperación sintética posterior al cierre');await save();
 await expect(loanCard).toContainText('Recuperación sintética posterior al cierre');
 await expect(loanCard).toContainText('Préstamo cerrado');
 await expect.poll(async()=>(await loanNotice())?.sourceInactive).toBe(true);


 await click('Simular financiación');await click('Simular financiación');await fill('principal',100001);await fill('terms',3);await fill('interest',1000);await fill('insurance',500);await save();await expect(page.locator('#content')).toContainText('104.501');
 await click('Calendario');await click('Programar ingreso o gasto');await fill('name','Ingreso futuro ficticio276');await fill('amount',40000);await choose('#field-to','Cuenta operaciones276');await save();await expect(page.locator('#content')).toContainText('Ingreso futuro ficticio276');await click('Flujo proyectado');await expect(page.locator('#content')).toContainText('Saldo inicial real');await expect(page.locator('#content')).toContainText('Ingreso futuro ficticio276');
 await click('Cuentas');await click('Conciliar saldos');await page.locator('#field-targetId').selectOption({label:'Cuenta operaciones276'});await fill('actual',1805000);await fill('reason','Comparación sintética sin ajustar movimientos');await save();await click('Historial de conciliaciones');await expect(page.locator('#content')).toContainText('Sin ajuste automático');
 // A new received principal is cash, not ordinary income; refinancing preserves originals and cash.
 await click('Tarjetas y préstamos');const before=await page.evaluate(()=>({cash:Object.values(MF_APP_STORE.read().state.bank.accounts).reduce((n,a)=>n+MF_BANK.balance(MF_APP_STORE.read().state.bank,a.id),0),income:MF_APP_ENGINE.totals(MF_APP_STORE.read().state).income}));await click('Nuevo préstamo recibido');await fill('name','Recibido276');await fill('original',100000);await fill('principal',100000);await fill('terms',2);await page.locator('#field-funding').selectOption('new');await choose('#field-accountId','Cuenta operaciones276');await fill('firstDue',new Date(Date.now()+86400000).toISOString().slice(0,10));await save();const after=await page.evaluate(()=>({cash:Object.values(MF_APP_STORE.read().state.bank.accounts).reduce((n,a)=>n+MF_BANK.balance(MF_APP_STORE.read().state.bank,a.id),0),income:MF_APP_ENGINE.totals(MF_APP_STORE.read().state).income}));expect(after.cash-before.cash).toBe(100000);expect(after.income).toBe(before.income);
 await click('Consolidar o refinanciar préstamos');const receivedId=await page.evaluate(()=>MF_APP_STORE.read().state.debt.loans.find(l=>l.name==='Recibido276').id);await page.locator('#field-originIds').selectOption(['borrowed',receivedId]);await fill('name','Acuerdo276');await fill('terms',6);await fill('reason','Consolidación sintética acordada conservando históricos');await choose('#field-accountId','Cuenta operaciones276');await save();await expect(page.locator('#content')).toContainText('Acuerdo276');expect(await page.evaluate(()=>MF_APP_STORE.read().state.debt.loans.find(l=>l.name==='Acuerdo276').principal)).toBe(350000);
 const dueDate=await page.evaluate(()=>{
  const book=MF_APP_STORE.read().state,loan=book.debt.loans.find(l=>l.name==='Acuerdo276');
  return book.bank.workspace.contracts.find(row=>row.targetId===loan.id).firstDue;
 });
 const agreement=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Acuerdo276',exact:true})});
 await agreement.getByRole('button',{name:'Registrar pago',exact:true}).click();
 await choose('#field-accountId','Cuenta operaciones276');await fill('dueDate',dueDate);
 await fill('capital',10000);await fill('interest',1200);await fill('insurance',500);
 await fill('management',200);await fill('fees',100);await fill('reason','Abono real de la cuota sintética');await save();
 const posted=await page.evaluate(()=>MF_APP_STORE.read().state.debt.entries.filter(row=>row.kind==='loan_payment').at(-1));
 expect(posted.amount).toBe(12000);expect(posted.feeDetails).toEqual({insurance:500,management:200,other:100});
 expect(posted.forecast.capital).toBe(58333);expect(posted.dueDate).toBe(dueDate);
 await click('Nueva tarjeta');await fill('name','Tarjeta de prueba 276');await fill('limit',200000);await save();
 const card=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Tarjeta de prueba 276',exact:true})});
 await card.getByRole('button',{name:'Compra',exact:true}).click();
 await fill('name','Compra manual 276');await fill('amount',12000);await fill('terms',3);
 await page.locator('#field-method').selectOption('manual');
 await fill('manual','2000, 100\n4000, 50\n6000, 0');
 await page.locator('#field-category').selectOption({index:0});await save();
 await card.getByRole('button',{name:'Pagar cuota',exact:true}).click();
 await choose('#field-accountId','Cuenta operaciones276');await fill('paidTerms',0);await fill('actualCapital',700);
 await fill('interest',100);await fill('reason','Abono parcial de tarjeta sintética');await save();
 const actual=await page.evaluate(()=>MF_APP_STORE.read().state.debt.cards.find(item=>item.name==='Tarjeta de prueba 276').purchases[0]);
 expect(actual.principalPaid).toBe(700);expect(actual.paid).toBe(0);
 const cashBefore=await page.evaluate(()=>Object.keys(MF_APP_STORE.read().state.bank.accounts)
  .map(id=>MF_BANK.balance(MF_APP_STORE.read().state.bank,id)));
 await card.getByRole('button',{name:'Unificar saldo',exact:true}).click();
 await fill('terms',3);await page.locator('#field-method').selectOption('manual');
 await fill('manual','1000, 80\n3000, 30\n7300, 0');
 await fill('reason','Acuerdo documentado sobre el capital pendiente');await save();
 const unified=await page.evaluate(()=>{
  const book=MF_APP_STORE.read().state,item=book.debt.cards.find(card=>card.name==='Tarjeta de prueba 276');
  const active=item.purchases.find(purchase=>purchase.active);
  return {cash:Object.keys(book.bank.accounts).map(id=>MF_BANK.balance(book.bank,id)),originalActive:item.purchases[0].active,
    balance:MF49_LEDGER.cardBalance(item),method:book.bank.workspace.contracts.find(row=>row.targetId===active.id).method};
 });
 expect(unified).toEqual({cash:cashBefore,originalActive:false,balance:11300,method:'manual'});



 }else{await page.evaluate(async()=>{const row=await MF_BOOK_SESSION.get('book'),bank=structuredClone(row.payload.bank);bank.accounts['ops276-fixture']={id:'ops276-fixture',name:'Cuenta operaciones276',kind:'asset',subtype:'bank',opening:2000000};const next=MF_APP_ENGINE.replaceBank(row.payload,bank);await MF_BOOK_SESSION.put('book',row.revision,next);window.dispatchEvent(new Event('online'));});await click('Cuentas');await expect(page.locator('#content')).toContainText('Cuenta operaciones276');await menu('Respaldos');const event=page.waitForEvent('download');await click('Descargar copia cifrada');backupPath=test.info().outputPath('personal-before.json');await(await event).saveAs(backupPath);}
 await click('Movimientos');await click('Ingreso');await fill('amount',1000);await fill('concept','Operación reutilizable276');await choose('#field-to','Cuenta operaciones276');await save();const reusable=page.getByRole('row').filter({hasText:'Operación reutilizable276'});await reusable.getByRole('button',{name:'Guardar plantilla',exact:true}).click();await fill('name','Plantilla276');await save();await reusable.getByRole('button',{name:'Duplicar',exact:true}).click();await expect(page.locator('#field-amount')).toHaveValue('1000');await fill('concept','Duplicación revisada276');await save();await menu('Buscar información');await page.getByRole('searchbox',{name:'Búsqueda global'}).fill('Duplicación revisada276');await expect(page.locator('#content')).toContainText('Duplicación revisada276');await click('Consultar');await expect(page.locator('.context-help')).toContainText('Duplicación revisada276');await click('Cerrar');
 await click('Indicadores');await click('Cierre mensual e históricos');await click('Cerrar mes o registrar revisión');await fill('reason','Cierre sintético de aceptación de operaciones');await save();await expect(page.locator('#content')).toContainText('revisión 1');
 await menu('Exportar información');const excel=page.waitForEvent('download');await click('Descargar Excel');const xlsx=await excel;await xlsx.saveAs(test.info().outputPath('financial.xlsx'));expect(fs.readFileSync(test.info().outputPath('financial.xlsx')).subarray(0,2).toString()).toBe('PK');
 await menu('Ayuda');await page.getByRole('searchbox',{name:'Buscar en la ayuda'}).fill('Coomeva');await expect(page.locator('#content')).toContainText('Obligaciones simples y complejas');const manualEvent=page.waitForEvent('download');await click('Descargar manual de usuario');const manual=await manualEvent;await manual.saveAs(test.info().outputPath('manual.html'));expect(fs.readFileSync(test.info().outputPath('manual.html'),'utf8')).toContain('900.000');
 // Full financial rollback to an old file must not silently remove the new real test history.
 await menu('Respaldos');await click('Recuperar copia personal cifrada');await page.locator('#field-file').setInputFiles(backupPath);await page.locator('#field-scope').selectOption('book');await click('Guardar');await expect(page.locator('#editError')).toContainText('historial actual');await click('Cancelar');
 // Same real owner, browser UI -> native RPC, then native RPC -> browser UI.
 const device='44444444-4444-4444-8444-444444444444',cap='c'.repeat(64);await expect(page.locator('#connection')).toContainText('sincronizada');await page.evaluate(async({device,cap})=>{const row=await MF_BOOK_SESSION.get('notifications');await MF_BOOK_SESSION.put('notifications',row.revision,[...row.payload,{id:'ui-notice-276',title:'Aviso compartido276',read:false,readAt:null,createdAt:new Date().toISOString(),attentionPending:true}]);await MF_BOOK_SESSION.nativeNotificationRegister(device,cap,true);window.dispatchEvent(new Event('online'));},{device,cap});const poll=async actions=>{const r=await request.post('http://127.0.0.1:3001/rpc/native_notification_poll',{headers:{'Content-Profile':'mf_next','Accept-Profile':'mf_next'},data:{p_device:device,p_token:cap,p_revision:0,p_actions:actions||[]}});expect(r.ok()).toBeTruthy();return r.json();};
 await menu('Notificaciones');const row=page.getByRole('row').filter({hasText:'Aviso compartido276'});await row.getByRole('button',{name:'Marcar leída',exact:true}).click();await expect.poll(async()=>{const data=await poll();return data.rows.find(n=>n.id===require('crypto').createHash('sha256').update('ui-notice-276').digest('hex'))?.read;}).toBe(true);
 await poll([{id:'android-unread-ui276',seq:1,notificationHash:require('crypto').createHash('sha256').update('ui-notice-276').digest('hex'),action:'unread',at:new Date().toISOString()}]);await page.evaluate(()=>window.dispatchEvent(new Event('online')));await expect(row.getByRole('button',{name:'Marcar leída',exact:true})).toBeVisible();
 await menu('Estado de funcionamiento');await expect(page.locator('#content')).toContainText('Sin verificar');expect(await page.locator('#content a[href*="github.com"]').count()).toBe(0);
 // Only changed screens are checked at compact widths, without repeating the approved general battery.
 for(const width of [360,768,1366]){await page.setViewportSize({width,height:800});for(const label of ['Calendario','Flujo proyectado']){await click(label);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);}}
 // A new, independent mobile browser session must load the same persistent book.
 const bookSnapshot=await page.evaluate(async()=>await MF_BOOK_SESSION.get('book'));
 expect(bookSnapshot.payload.bank.events.some(event=>event.concept==='Operación reutilizable276')).toBe(true);
 const mobile=await browser.newContext({viewport:{width:393,height:873},isMobile:true,hasTouch:true});
 try{
  const second=await mobile.newPage();
  await second.route('https://yjzgpspxvmimduuemxms.supabase.co/**',routeBackend);
  await second.goto('/');
  await second.locator('#email').fill('synthetic-ui@example.invalid');
  await second.locator('#password').fill('Synthetic+UI!123456');
  await second.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await expect(second.locator('#application')).toBeVisible();
  await second.getByRole('button',{name:'Movimientos',exact:true}).click();
  await expect(second.locator('#content')).toContainText('Operación reutilizable276');
  expect(await second.evaluate(async()=>await MF_BOOK_SESSION.get('book'))).toEqual(bookSnapshot);
  expect(await second.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }finally{await mobile.close();}
 await page.goto('/help-offline.html');await page.evaluate(()=>Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Offline help worker not ready')),8000))]));await page.context().setOffline(true);await page.reload();await page.getByRole('searchbox',{name:'Buscar en la ayuda'}).fill('Coomeva');await expect(page.locator('#help')).toContainText('Obligaciones simples y complejas');await page.context().setOffline(false);
 expect(errors).toEqual([]);
});
