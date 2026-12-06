const {test,expect}=require('@playwright/test');
const {fresh}=require('../make-book-fixture.cjs');
test('password visibility and logout from the lock screen on both platforms',async({page})=>{
 test.setTimeout(45000);
 const android=/^(android|mobile)/.test(test.info().project.name);
 if(android)await page.addInitScript(()=>{
  window.MF_NATIVE={postMessage(raw){
   const {id}=JSON.parse(raw);
   queueMicrotask(()=>window.MF_NATIVE.onmessage({data:JSON.stringify({id})}));
  }};
  let enabled=sessionStorage.getItem('fixture:bio')==='true';
  window.MF_BIO={postMessage(raw){
   const request=JSON.parse(raw);
   if(request.action==='enroll'||request.action==='seal'){enabled=true;sessionStorage.setItem('fixture:grant',JSON.stringify(request.grant));}
   if(request.action==='clear'){enabled=false;sessionStorage.removeItem('fixture:grant');}
   sessionStorage.setItem('fixture:bio',String(enabled));
   const response={id:request.id,available:true,enabled};
   if(request.action==='open'){
    sessionStorage.setItem('fixture:opens',String(Number(sessionStorage.getItem('fixture:opens')||0)+1));
    if(sessionStorage.getItem('fixture:opens')==='1')response.error='Usa tu contraseña';else response.grant=JSON.parse(sessionStorage.getItem('fixture:grant'));
   }
   queueMicrotask(()=>window.MF_BIO.onmessage({data:JSON.stringify(response)}));
  }};
 });
 const errors=[];page.on('pageerror',e=>errors.push(e.message));const modules={book:{revision:1,payload:structuredClone(fresh)},catalogs:{revision:1,payload:{categories:[{id:'food',name:'Alimentación'}],people:[],bills:[]}}};const owner='11111111-1111-4111-8111-111111111111';
 await page.route('https://yjzgpspxvmimduuemxms.supabase.co/**',async route=>{const request=route.request(),u=new URL(request.url());let body;
  if(u.pathname==='/auth/v1/token')body={access_token:'synthetic-token',refresh_token:'synthetic-refresh',expires_in:3600,user:{id:owner,email:'synthetic@example.invalid',email_confirmed_at:'2026-01-01',updated_at:'2026-01-01'}};
  else if(u.pathname==='/auth/v1/user')body={id:owner,email:'synthetic@example.invalid',email_confirmed_at:'2026-01-01',updated_at:'2026-01-01'};
  else if(u.pathname.endsWith('/current_access_active'))body=true;
  else if(u.pathname.endsWith('/is_platform_admin'))body=false;
  else if(u.pathname.endsWith('/book_sync_contract'))body={version:1,protected:true,enabled:true,authorized:true};
  else if(u.pathname.endsWith('/get_module_state')){const m=modules[u.searchParams.get('p_module')];body=m?[m]:[];}
  else if(u.pathname.endsWith('/put_module_state')){const d=request.postDataJSON(),prior=modules[d.p_module]?.revision||0;if(prior!==d.p_expected_revision)return route.fulfill({status:409,json:{message:'Synthetic revision conflict'}});body=prior+1;modules[d.p_module]={revision:body,payload:d.p_payload};}
  else if(u.pathname.endsWith('/release_status'))body={test_mode:true,can_launch:true,phase:'testing',test_owner:owner};
  else if(u.pathname==='/auth/v1/logout')body={};else throw Error('Unexpected service request '+u.pathname);
  return route.fulfill({status:200,json:body});
 });
 await page.clock.install();
 // This validates the real integrated login, not the legacy component-only app.html.
 await page.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
 await page.goto('/');
 const password=page.locator('#password');
 const unlock=page.locator('#unlockKey');
 await expect(password).toHaveAttribute('type','password');
 await password.fill('Synthetic+Access!123');
 const login=page.locator('#loginForm');
 await login.getByRole('button',{name:'Mostrar contraseña'}).click();
 await expect(password).toHaveAttribute('type','text');
 await expect(password).toHaveValue('Synthetic+Access!123');
 await login.getByRole('button',{name:'Ocultar contraseña'}).click();
 await expect(password).toHaveAttribute('type','password');
 const signIn=async()=>{
  await page.locator('#email').fill('synthetic@example.invalid');
  await password.fill('Synthetic+Access!123');
  await page.locator('#signIn').click();
  await expect(page.locator('#application')).toBeVisible();
 };
 await signIn();
 await expect(page.locator('.dashboard-metrics h2')).toHaveText(['Patrimonio neto','Cuentas','Obligaciones','Disponible']);
 await expect(page.locator('.metric.hero')).toContainText(/120[.\s]000/);
 await expect(page.getByRole('heading',{name:'Ingresos vs. Gastos'})).toBeVisible();
 require('fs').mkdirSync('evidence',{recursive:true});
 await page.screenshot({path:android?'evidence/android-home-276.png':'evidence/web-home-276.png',fullPage:!android});
 if(!android){
  const shortcuts=page.locator('#headerQuickActions');
  await expect(shortcuts.getByRole('button',{name:'Abrir notificaciones'})).toBeVisible();
  await shortcuts.getByRole('button',{name:'Abrir centro de ayuda'}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Centro de ayuda');
  await shortcuts.getByRole('button',{name:'Configuración'}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Preferencias');
  const sidebar=page.getByRole('navigation',{name:'Navegación principal'});
  await expect(sidebar.getByRole('button',{name:'Beneficiarios',exact:true})).toBeVisible();
  await expect(sidebar.getByRole('button',{name:'Categorías',exact:true})).toBeVisible();
  await expect(sidebar.getByRole('button',{name:'Metas y reservas',exact:true})).toBeVisible();
  await expect(sidebar.getByRole('button',{name:'Reportes',exact:true})).toBeVisible();
  await sidebar.getByRole('button',{name:'Categorías',exact:true}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Categorías');
  await sidebar.getByRole('button',{name:'Beneficiarios',exact:true}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Beneficiarios');
  // Acceptance regression: beneficiary grouping, separated loan directions and one-posting credit purchase.
  await sidebar.getByRole('button',{name:'Beneficiarios',exact:true}).click();
  await page.getByRole('button',{name:'Agregar beneficiario'}).click();
  await page.locator('#field-name').fill('Beneficiario sintético');
  await page.locator('#field-categoryId').selectOption('food');
  await page.locator('#saveRecord').click();
  await expect(page.locator('#content')).toContainText('Beneficiario sintético');
  await expect(page.locator('#content')).toContainText('Alimentación');
  await sidebar.getByRole('button',{name:'Tarjetas y préstamos',exact:true}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Tarjetas y préstamos');
  await expect(page.locator('#content')).toContainText('Préstamos otorgados');
  await page.getByRole('button',{name:'Nueva tarjeta',exact:true}).click();
  await page.locator('#field-name').fill('TC sintética');
  await page.locator('#field-limit').fill('100000');
  await page.locator('#saveRecord').click();
  await expect(page.getByRole('button',{name:'Editar tarjeta',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Intereses y cuota de manejo',exact:true})).toBeVisible();
  await sidebar.getByRole('button',{name:'Movimientos',exact:true}).click();
  await page.getByRole('button',{name:'Gasto',exact:true}).click();
  await expect(page.locator('#field-from')).toHaveAttribute('name','from');
  await page.locator('#field-from').selectOption({label:'Tarjeta de crédito · TC sintética'});
  await page.locator('#field-amount').fill('8000');
  await page.locator('#field-concept').fill('Compra TC única');
  await page.locator('#field-terms').fill('2');
  await page.locator('#saveRecord').click();
  await expect(page.locator('#editDialog')).toBeHidden();
  await sidebar.getByRole('button',{name:'Tarjetas y préstamos',exact:true}).click();
  await expect(page.locator('#content')).toContainText('Compra TC única');
  await expect(page.locator('#content')).toContainText('8.000');
  await sidebar.getByRole('button',{name:'Cuentas',exact:true}).click();
  await page.getByRole('button',{name:'Ocultar',exact:true}).first().click();
  await expect(page.locator('dialog.mf-inline-confirm')).toBeVisible();
  await page.locator('dialog.mf-inline-confirm').getByRole('button',{name:'Cancelar'}).click();
  await expect(page.locator('dialog.mf-inline-confirm')).toHaveCount(0);
  await sidebar.getByRole('button',{name:'Inicio',exact:true}).click();
 }
 if(android){
  const nav=page.getByRole('navigation',{name:'Navegación principal'});
  await expect(nav.getByRole('button',{name:'Cuentas',exact:true})).toBeHidden();
  await nav.getByRole('button',{name:'Más',exact:true}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Más');
  await page.screenshot({path:'evidence/android-more-276.png',fullPage:false});
  await page.locator('#content').getByRole('button',{name:/^Cuentas\b/}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Cuentas');
  await page.screenshot({path:'evidence/android-accounts-276.png',fullPage:false});
  await nav.getByRole('button',{name:'Más',exact:true}).click();
  await page.locator('#content').getByRole('button',{name:/^Beneficiarios\b/}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Beneficiarios');
  await page.screenshot({path:'evidence/android-beneficiaries-276.png',fullPage:false});
  await nav.getByRole('button',{name:'Más',exact:true}).click();
  await page.locator('#content').getByRole('button',{name:/^Categorías\b/}).click();
  await expect(page.locator('#pageTitle')).toHaveText('Categorías');
  await page.screenshot({path:'evidence/android-categories-276.png',fullPage:false});
  await nav.getByRole('button',{name:'Más',exact:true}).click();
  await page.locator('#content').getByRole('button',{name:/^Indicadores y gráficos/}).click();
  await page.screenshot({path:'evidence/android-indicators-276.png',fullPage:false});
  await nav.getByRole('button',{name:'Más',exact:true}).click();
  await page.locator('#content').getByRole('button',{name:/^Obligaciones y suscripciones/}).click();
  await page.screenshot({path:'evidence/android-obligations-276.png',fullPage:false});
  await nav.getByRole('button',{name:'Más',exact:true}).click();
  await page.locator('#content').getByRole('button',{name:/^Notificaciones/}).click();
  await page.screenshot({path:'evidence/android-notifications-276.png',fullPage:false});
  await nav.getByRole('button',{name:'Movimientos',exact:true}).click();
  await page.screenshot({path:'evidence/android-movements-276.png',fullPage:false});
  await nav.getByRole('button',{name:'Inicio',exact:true}).click();
  await page.locator('#userIdentity').click();
  await page.getByRole('button',{name:'Seguridad y acceso',exact:true}).click();
  await page.getByRole('button',{name:'Activar huella',exact:true}).click();
  await expect(page.getByRole('button',{name:'Desactivar huella'})).toBeVisible();
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('fixture:opens'))).toBe('1');
  await expect(page.locator('#bioAccess')).toBeVisible();
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('fixture:opens'))).toBe('2');
  await expect(page.locator('#application')).toBeVisible();
 }
 await page.clock.fastForward(16*60*1000);
 const dialog=page.locator('#lockDialog');
 await expect(dialog).toBeVisible();
 await unlock.fill('Synthetic+Access!123');
 await dialog.getByRole('button',{name:'Mostrar contraseña'}).click();
 await expect(unlock).toHaveAttribute('type','text');
 await dialog.getByRole('button',{name:'Desbloquear',exact:true}).click();
 await expect(page.locator('#application')).toBeVisible();
 await page.locator('#userIdentity').click();
 await page.locator('#lockApp').click();
 await dialog.getByRole('button',{name:'Salir',exact:true}).click();
 await expect(dialog).not.toBeVisible();
 await expect(page.locator('#application')).toBeHidden();
 await expect(page.locator('#access')).toBeVisible();
 await expect(unlock).toHaveValue('');
 await expect(unlock).toHaveAttribute('type','password');
 expect(errors).toEqual([]);
});
