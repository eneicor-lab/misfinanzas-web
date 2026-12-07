const {test,expect}=require('@playwright/test');

test('real isolated Auth: reload, cancel handoff, then receive one Android movement on web',async({page,browser})=>{
 test.setTimeout(120000);
 let webPasswordGrants=0;
 const mobileContext=await browser.newContext({viewport:{width:412,height:915},isMobile:true});
 await mobileContext.addInitScript(()=>{
  window.MF_NATIVE={postMessage(raw){
   const {id}=JSON.parse(raw);
   queueMicrotask(()=>window.MF_NATIVE.onmessage({data:JSON.stringify({id})}));
  }};
 });
 const mobile=await mobileContext.newPage();

 async function attach(client){
  await client.setExtraHTTPHeaders({'X-MisFinanzas-Component-QA':'integrated-access-verification'});
  await client.route('https://yjzgpspxvmimduuemxms.supabase.co/**',async route=>{
   const url=new URL(route.request().url());
   const auth=url.pathname.startsWith('/auth/v1/');
   const rest=url.pathname.startsWith('/rest/v1/');
   if(!auth&&!rest)return route.abort();
   if(client===page&&url.searchParams.get('grant_type')==='password')webPasswordGrants++;
   const base=auth?'http://127.0.0.1:9999':'http://127.0.0.1:3001';
   const path=url.pathname.replace(auth?'/auth/v1':'/rest/v1','');
   await route.fulfill({response:await route.fetch({url:base+path+url.search})});
  });
  await client.goto('/');
 }
 async function submit(client){
  await client.locator('#email').fill('synthetic-ui@example.invalid',{timeout:10000});
  await client.locator('#password').fill('Synthetic+UI!123456');
  await client.locator('#signIn').click();
 }
 const occupied=client=>client.getByRole('dialog',{name:'Sesión en otro dispositivo'});
 const content=client=>client.locator('#application');
 const synchronized=client=>expect(client.locator('#connection')).toContainText('Información sincronizada', {timeout:15000});

 await attach(page);
 await submit(page);
 await expect(content(page)).toBeVisible();
 await page.locator('#navigation').getByRole('button',{name:'Cuentas',exact:true}).click();
 await page.getByRole('button',{name:'Nueva cuenta',exact:true}).click();
 await page.locator('#field-name').fill('Cuenta sintética de relevo');
 await page.locator('#field-opening').fill('10000');
 await page.locator('#saveRecord').click();
 await expect(page.locator('#editDialog')).toBeHidden();
 await synchronized(page);
 await page.reload();
 await submit(page);
 await expect(content(page)).toBeVisible();
 expect(webPasswordGrants).toBe(1);

 await attach(mobile);
 await submit(mobile);
 await occupied(mobile).getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(mobile.locator('#accessStatus')).toContainText('La sesión anterior sigue activa');
 await expect(content(page)).toBeVisible();
 await submit(mobile);
 await occupied(mobile).getByRole('button',{name:'Cerrar y continuar',exact:true}).click();
 await expect(content(mobile)).toBeVisible();

 await mobile.locator('#navigation').getByRole('button',{name:'Movimientos',exact:true}).click();
 await mobile.getByRole('button',{name:'Nuevo movimiento',exact:true}).click();
 await mobile.getByRole('button',{name:'Ingreso',exact:true}).click();
 await mobile.locator('#field-concept').fill('Movimiento sintético de relevo');
 await mobile.locator('#field-amount').fill('1200');
 await mobile.locator('#saveRecord').click();
 await expect(mobile.locator('#editDialog')).toBeHidden();
 await synchronized(mobile);

 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(page.locator('#access')).toBeVisible();
 await submit(page);
 await occupied(page).getByRole('button',{name:'Cerrar y continuar',exact:true}).click();
 await expect(content(page)).toBeVisible();
 await page.locator('#navigation').getByRole('button',{name:'Movimientos',exact:true}).click();
 await expect(page.locator('#content').getByText(/Movimiento sintético de relevo/)).toHaveCount(1);
 await mobileContext.close();
});
