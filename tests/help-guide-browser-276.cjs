const assert = require('node:assert/strict');
const {chromium} = require('@playwright/test');

(async () => {
  const browser = await chromium.launch(process.env.MF_CHROMIUM
    ? {executablePath:process.env.MF_CHROMIUM}
    : {});
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}});
    const requests = [];
    page.on('request',request=>requests.push(request.url()));
    await page.setContent('<main id="help"></main><dialog open><form id="fixture"><div id="fields"></div><button id="saveRecord" type="submit">Guardar</button></form></dialog>');
    for(const name of ['help-content','help-center','guided-assistant']){
      await page.addScriptTag({path:'web/'+name+'.js'});
    }
    await page.evaluate(()=>{
      const host=document.querySelector('#help');
      MF_HELP.render(host,{navigate:module=>host.dataset.destination=module,module:'home'});
    });
    await page.getByText('Inicio: tu tablero financiero',{exact:true}).click();
    await page.getByRole('button',{name:'Abrir módulo'}).click();
    assert.equal(await page.locator('#help').getAttribute('data-destination'),'home');
    await page.evaluate(()=>MF_HELP.contextual('opening',{}));
    assert.match(await page.locator('.context-help').innerText(),/saldo/i);
    await page.getByRole('button',{name:'Volver al formulario'}).click();
    for(const width of [360,1366]){
      await page.setViewportSize({width,height:800});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    for(const title of ['Configurar respaldo automático','Configurar notificaciones','Nuevo préstamo','Nueva obligación','Seguridad y acceso','Conciliación']){
      await page.evaluate(title=>{
        const form=document.querySelector('#fixture');
        const fields=document.querySelector('#fields');
        fields.innerHTML=Array.from({length:4},(_,i)=>'<div><input required name="field'+i+'" value="prueba"></div>').join('');
        window.submitted=0;
        form.onsubmit=e=>{e.preventDefault();window.submitted++};
        MF_GUIDE.attach({form,container:fields,storage:null,key:title,title});
      },title);
      await page.getByRole('button',{name:'Usar asistente'}).click();
      await page.getByRole('button',{name:'Continuar'}).click();
      await page.getByRole('button',{name:'Continuar'}).click();
      assert.equal(await page.evaluate(()=>window.submitted),0);
      await page.getByRole('button',{name:'Confirmar y guardar'}).click();
      assert.equal(await page.evaluate(()=>window.submitted),1);
    }
    assert.deepEqual(requests,[]);
    console.log('PASS contextual and module help, responsive width, local-only resources, grouped guided confirmation');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
