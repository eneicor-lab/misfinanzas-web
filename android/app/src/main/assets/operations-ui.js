(function(root){'use strict';
function create(C){const O=root.MF_OPERATIONS,{state,read,save,commit,E,el,button,actions,table,form,field,money,today,uid,navigate,render,accountOptions}=C;let searchTerm='',calendarMonth=today().slice(0,7),calendarType='',forecastDays=90,forecastAccount='',simulation=null,exportPeriod='',exportAccount='',exportCategory='',exportPerson='',exportKind='all',exportType='movements',receivablePerson='',receivableStatus='';
 const w=()=>O.workspace(state()),update=fn=>commit(s=>{const next=O.workspace(s);fn(next);return O.saveWorkspace(s,next,E);}),request=d=>({...d,id:uid(),key:uid(),date:d.date||today()}),escape=x=>String(x??''),names=id=>state().bank.accounts[id]?.name||'Sin asignar';
 function select(label,value,options,change){const l=el('label',label),input=el('select');input.setAttribute('aria-label',label);for(const [id,name]of options){const o=el('option',name);o.value=id;input.append(o);}input.value=value;input.onchange=()=>change(input.value);l.append(input);return l;}
 function horizon(){return new Date(Date.parse(today()+'T12:00:00Z')+forecastDays*86400000).toISOString().slice(0,10);}
 function calendarRows(from,to){return O.calendar({book:state(),reminders:read('reminders'),preferences:read('preferences'),from,to,agenda:C.agendaRows({from,to})});}
 const paymentFrequencies=[['weekly','Semanal'],['monthly','Mensual'],['bimonthly','Bimestral'],
  ['quarterly','Trimestral'],['semiannual','Semestral'],['yearly','Anual']];
 function amortizationFields(current={}) {
  return [
   field('method','Método de amortización','select',current.method||'constant',[
    ['constant','Capital constante'],['fixed','Cuota fija'],['zero','Sin intereses'],['manual','Cuotas manuales']
   ]),
   field('rate','Tasa efectiva contractual (%)','text',String(current.rate||0)),
   field('unit','Unidad de tasa','select',current.unit||'EM',[['EM','Efectiva mensual'],['EA','Efectiva anual']]),
   {...field('manual','Capital, interés en COP, una línea por cuota manual','textarea',current.manual||''),required:false,maxLength:20000}
  ];
 }
 function grant() {
  const people=read('catalogs').people.filter(person=>person.active!==false);
  form('Préstamo otorgado',[
   {...field('person','Persona que recibe el préstamo'),suggestions:people.map(person=>person.name||person)},
   field('concept','Concepto','text','Préstamo otorgado'),
   field('categoryId','Grupo del beneficiario','select','',[['','Seleccionar grupo'],...read('catalogs').categories.filter(x=>x.active!==false&&!x.parent).map(x=>[x.id,x.name])]),
   field('accountId','Cuenta de salida','select','',accountOptions()),
   field('date','Fecha de entrega','date',today()),
   field('amount','Capital COP','number',''),
   {...field('terms','Cuotas','number',1),min:1,max:600},
   field('frequency','Periodicidad','select','monthly',paymentFrequencies),
   field('firstDue','Primer cobro','date',today()),
   field('interest','Interés por cuota COP; puede ser cero','number',0),
   ...amortizationFields(),
   field('notificationsEnabled','Recordatorios','select','yes',[['yes','Activados'],['no','Pausados']]),
   {...field('observations','Observaciones','textarea',''),required:false}
  ],async data=>{
   if(data.firstDue<data.date)throw Error('El primer cobro no puede preceder a la entrega');
   if(!await C.confirmInside('Confirmar operación','Se registrará la salida real del capital y una cuenta por cobrar. ¿Confirmas?'))return;
   O.receivableFinancing(data,data.amount,data.terms,data.frequency);
   const person=C.ensureBeneficiary(data.person,data.categoryId);
   await commit(book=>O.lend(book,request({...data,person:person.name,personId:person.id,
    notificationsEnabled:data.notificationsEnabled==='yes'}),E,MF_BANK));
  });
 }

 function collect(loan){form('Registrar cobro del préstamo',[field('accountId','Cuenta de ingreso','select',loan.accountId,accountOptions()),field('date','Fecha real del cobro','date',today()),field('principal','Capital cobrado COP','number',O.pending(w(),loan.id)),field('interest','Interés cobrado COP','number',0),{...field('dueDate','Cuota que cubre (opcional)','date',''),required:false}],async d=>{await commit(s=>O.collect(s,request({...d,loanId:loan.id}),E,MF_BANK));});}
 function forgive(loan) {
  const current=w();
  const summary=O.receivableSummary(current,loan,today());
  const categories=read('catalogs').categories.filter(category=>category.active!==false&&category.type==='Gasto');
  const options=categories.map(category=>{
   const parent=categories.find(item=>item.id===category.parent);
   const label=parent?parent.name+' / '+category.name:category.name;
   return [label,label];
  });
  const fields=[
   field('classification','Motivo de la baja','select','condonation',[
    ['condonation','Condonación'],['gift','Regalo'],['support','Ayuda familiar'],
    ['loss','Pérdida financiera'],['other','Otra clasificación']
   ]),
   {...field('principal','Capital a dar de baja COP','number',summary.pending),min:1,max:summary.pending},
   field('reason','Motivo detallado; mínimo 15 caracteres'),
   field('date','Fecha','date',today())
  ];
  if(options.length)fields.push({...field('category','Categoría patrimonial opcional','select','',options),required:false});
  form('Cerrar o reducir préstamo sin cobro',fields,async data=>{
   if(data.classification==='other'&&!data.category)throw Error('Selecciona la categoría patrimonial');
   const message='Capital original: '+money(loan.original)+'. Capital recuperado: '+money(summary.received)+
    '. Intereses recibidos: '+money(summary.interestReceived)+'. Capital pendiente: '+money(summary.pending)+
    '. Baja el '+data.date+' por '+money(data.principal)+'. Saldo posterior: '+money(summary.pending-data.principal)+
    '. Efecto en efectivo: '+money(0)+'. Los avisos se ajustarán al saldo. ¿Confirmas?';
   if(!await C.confirmInside('Confirmar operación',message))return;
   await commit(book=>O.forgive(book,request({...data,loanId:loan.id,
    type:data.classification==='loss'?'loss':'gift'}),E,MF_BANK));
  });
 }

 function recoverClosedLoan(loan, available) {
  form('Registrar recuperación posterior al cierre',[
   field('accountId','Cuenta receptora','select',loan.accountId,accountOptions()),
   field('date','Fecha real de la recuperación','date',today()),
   {...field('amount','Capital recuperado COP','number',available),min:1,max:available},
   field('concept','Concepto de la recuperación')
  ],data=>commit(book=>O.recoverClosedLoan(book,request({...data,loanId:loan.id}),E,MF_BANK)));
 }
 function receivableTerms(loan) {
  const current=[...(loan.versions||[])].at(-1)||loan;
  const nextDay=new Date(Date.now()+86400000).toISOString().slice(0,10);
  form('Condiciones futuras del préstamo otorgado',[
   field('from','Aplicar desde','date',nextDay),
   field('firstDue','Primer cobro del nuevo plan','date',current.firstDue>nextDay?current.firstDue:nextDay),
   {...field('terms','Cuotas futuras','number',current.terms),min:1,max:600},
   field('frequency','Periodicidad futura','select',current.frequency||loan.frequency||'monthly',paymentFrequencies),
   field('interestPerInstallment','Interés por cuota COP','number',current.interestPerInstallment||0),
   ...amortizationFields(current),
   field('collectionAccount','Cuenta de cobro','select',current.collectionAccount||loan.accountId,accountOptions()),
   field('kind','Tipo de cambio','select','terms',[
    ['terms','Cambio de condiciones'],['agreement','Acuerdo de pago o refinanciación']
   ]),
   {...field('graceUntil','Período de gracia hasta (opcional)','date',''),required:false},
   {...field('agreementTarget','Capital pactado COP, si aplica','number',''),required:false,max:O.pending(w(),loan.id)},
   field('reason','Motivo del cambio')
  ],data=>{
   if(data.from<=today()||data.firstDue<data.from||data.reason.trim().length<15)
    throw Error('Usa una vigencia futura y explica el cambio');
   if(data.graceUntil&&(data.graceUntil<data.from||data.firstDue<=data.graceUntil))
    throw Error('El primer cobro debe quedar después del período de gracia');
   return update(next=>{
    const target=next.receivables.find(item=>item.id===loan.id);
    const principal=O.pending(next,loan.id);
    const agreementTarget=data.kind==='agreement'?(data.agreementTarget||principal):null;
    if(!principal||agreementTarget>principal)throw Error('El capital pactado supera el saldo actual');
    target.versions??=[];
    if(target.versions.some(version=>version.from===data.from))
     throw Error('Ya existe una revisión para esa fecha de vigencia');
    const version={...data,...O.receivableFinancing(data,principal,data.terms,data.frequency),agreementTarget,id:uid(),principalAtChange:principal};
    target.versions.push(version);
    next.audit.push({id:uid(),key:uid(),date:today(),kind:'receivable-terms',request:{loanId:loan.id,...version}});
   });
  });
 }

 function creditTerms(product,purchase) {
  const target=purchase||product;
  const last=w().contracts.filter(version=>version.targetId===target.id&&version.kind!=='installment_interest').at(-1)||{};
  const nextDay=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const kinds=[['fixed-cop','Interés fijo en COP'],['effective','Tasa efectiva particular']];
  if(purchase)kinds.unshift(['inherit','Tasa predeterminada de la tarjeta']);
  const terms=[
   field('from','Vigencia desde','date',nextDay),
   field('firstDue','Primer pago con estas condiciones','date',last.firstDue>nextDay?last.firstDue:nextDay),
   field('accountId','Cuenta prevista de pago','select',last.accountId||'',accountOptions()),
   field('interestBasis',purchase?'Interés de esta compra':'Condición predeterminada de interés','select',
    last.interestBasis||(purchase&&!last.id?'inherit':'fixed-cop'),kinds),
   field('interest','Interés fijo COP por cuota','number',last.interest||0),
   field('rate','Tasa efectiva (%)','text',String(last.rate??0)),
   field('unit','Periodicidad de la tasa','select',last.unit||'EM',[['EM','Efectiva mensual'],['EA','Efectiva anual']]),
   field('insurance','Seguro COP','number',last.insurance||0),
   ...(!purchase?[field('management','Cuota de manejo COP','number',last.management||0)]:[]),
   field('other','Otros cargos COP','number',last.other||0),
   field('chargeInterval','Periodicidad de los cargos','select',String(last.chargeInterval||1),
    [['1','Mensual'],['2','Bimestral'],['3','Trimestral'],['6','Semestral'],['12','Anual']]),
   field('reason','Explicación del cambio')
  ];
  if(purchase||!product.purchases)terms.splice(7,0,field('method','Amortización contractual','select',last.method||'constant',
   [['constant','Capital constante'],['fixed','Cuota fija'],['zero','Sin intereses'],['manual','Cuotas manuales']]),
   {...field('manual','Capital, interés en COP, una línea por cuota manual','textarea',last.manual||''),required:false,maxLength:20000});
  form('Condiciones futuras de financiación',terms,data=>{
   if(data.from<=today()||data.firstDue<data.from||data.reason.trim().length<15)
    throw Error('La vigencia debe ser futura; explica el cambio');
    if(data.interestBasis==='effective')O.simulate({principal:1,terms:1,rate:data.rate,unit:data.unit});
   return update(next=>{
    if(next.contracts.some(version=>version.targetId===target.id&&version.from===data.from))
     throw Error('Ya existe una revisión para esa fecha de vigencia');
    const current=[...state().debt.cards,...state().debt.loans].find(item=>item.id===product.id);
    const purchaseNow=purchase&&current?.purchases.find(item=>item.id===purchase.id&&item.active);
    if(!current||purchase&&!purchaseNow)throw Error('El contrato dejó de estar vigente');
    const principal=purchaseNow?MF49_LEDGER.outstanding(purchaseNow):current.principal||0;
    const paid=purchaseNow?.paid??current.paidTerms??0;
    const manualRows=data.method==='manual' ? O.simulate({principal,terms:target.terms-paid,
      method:'manual',manual:data.manual}).rows.map(({capital,interest})=>({capital,interest})) : null;
    next.contracts.push({...data,...(manualRows?{manualRows}:{}),chargeInterval:Number(data.chargeInterval),id:uid(),targetId:target.id,
     productId:product.id,kind:purchase?'purchase':product.purchases?'card':'loan',
     paidTermsAtChange:paid,principalAtChange:principal});
   });
  });
 }

 function adjustInstallment(product,purchase) {
  const target=purchase||product;
  const begin=today().slice(0,8)+'01';
  const dueOptions=calendarRows(begin,O.monthDate(O.monthDate(today(),0),Math.min(target.terms||12,600)))
   .filter(row=>row.recordId===product.id&&row.type==='expense'&&row.date>=today())
   .slice(0,purchase?Math.max(0,purchase.terms-purchase.paid):600)
   .map(row=>[row.date,row.date]);
  if(!dueOptions.length)throw Error('El producto no tiene cuotas próximas en el calendario');
  form('Ajustar interés de una cuota',[
   field('dueDate','Vencimiento de la cuota','select',dueOptions[0][0],dueOptions),
   field('interest','Interés proyectado de esta cuota COP','number',0),
   field('reason','Motivo del ajuste')
  ],data=>update(next=>{
   if(data.dueDate<today()||!dueOptions.some(([date])=>date===data.dueDate)||data.reason.trim().length<15)
    throw Error('Selecciona una cuota vigente y explica el ajuste');
   next.contracts.push({...data,id:uid(),kind:'installment_interest',targetId:target.id,
    productId:product.id,recordedAt:new Date().toISOString()});
  }));
 }
 function restructure(loan){form('Acuerdo o refinanciación de préstamo',[field('targetPrincipal','Capital pendiente acordado COP','number',loan.principal),field('reason','Motivo detallado del acuerdo')],async d=>{await C.requireOperations();const difference=Math.abs(d.targetPrincipal-loan.principal);if(!difference)throw Error('El capital acordado coincide; para intereses usa Condiciones futuras');if(d.reason.trim().length<15)throw Error('Explica el acuerdo en al menos 15 caracteres');if(!await C.confirmInside('Confirmar operación','No se registrará un cobro ni pago ficticio. El acuerdo y los pagos anteriores quedarán en el historial. ¿Confirmas?'))return;await commit(s=>{const id=uid();return E.postDebt(s,{id,key:id,date:today(),kind:'loan_restructure',loanId:loan.id,amount:difference,targetPrincipal:d.targetPrincipal,reason:d.reason,confirmed:true}).state;});});}
 function consolidateLoans(){const loans=state().debt.loans.filter(l=>!l.closed&&l.principal>0);if(!loans.length)throw Error('No hay préstamos pendientes');form('Consolidar o refinanciar préstamos',[{...field('originIds','Préstamos del acuerdo','select',loans[0].id,loans.map(l=>[l.id,l.name+' — '+money(l.principal)])),multiple:true},field('name','Nombre del nuevo contrato'),{...field('terms','Cuotas del nuevo contrato','number',12),min:1,max:600},field('interest','Interés por cuota COP','number',0),...amortizationFields(),field('insurance','Seguro por cuota COP','number',0),field('management','Cargo por cuota COP','number',0),field('firstDue','Primer pago del nuevo contrato','date',new Date(Date.now()+86400000).toISOString().slice(0,10)),field('accountId','Cuenta prevista de pago','select','',accountOptions()),field('reason','Motivo del acuerdo; mínimo 15 caracteres')],async d=>{await C.requireOperations();const selected=loans.filter(l=>d.originIds.includes(l.id));if(!selected.length||selected.length!==new Set(d.originIds).size||d.reason.trim().length<15||d.firstDue<=today())throw Error('Revisa contratos, fecha y explicación');const principal=selected.reduce((n,l)=>n+l.principal,0),financing=O.receivableFinancing(d,principal,d.terms),cost=financing.planRows.reduce((total,row)=>total+row.capital+row.interest+d.insurance+d.management,0);if(!await C.confirmInside('Confirmar operación','Capital consolidado: '+money(principal)+'. Costo total proyectado: '+money(cost)+'. Se conservarán los contratos y pagos anteriores; no se moverá efectivo. ¿Confirmas el nuevo contrato?'))return;await commit(book=>{let next=book;for(const loan of selected){const id=uid();next=E.postDebt(next,{id,key:id,date:today(),kind:'loan_restructure',loanId:loan.id,targetPrincipal:0,amount:loan.principal,reason:d.reason,confirmed:true}).state;}const id=uid();next=E.addLoan(next,{id,name:d.name,original:principal,principal,terms:d.terms,paidTerms:0});const workspace=O.workspace(next);workspace.contracts.push({id:uid(),targetId:id,productId:id,kind:'loan',from:today(),firstDue:d.firstDue,terms:d.terms,method:financing.method,rate:financing.rate,unit:financing.unit,manual:d.manual,manualRows:d.method==='manual'?financing.planRows:null,interestBasis:Number(String(financing.rate).replace(',','.'))?'effective':'fixed-cop',interest:d.interest,insurance:d.insurance,management:d.management,accountId:d.accountId,originIds:d.originIds,reason:d.reason});workspace.audit.push({id:uid(),key:uid(),date:today(),kind:'refinance',request:{originIds:d.originIds,targetId:id,principal,reason:d.reason}});return O.saveWorkspace(next,workspace,E);});});}
 function reconcile(){const b=state(),products=[...Object.values(b.bank.accounts).filter(a=>!a.hidden).map(a=>[a.id,a.name]),...b.debt.cards.map(c=>[c.id,c.name+' (tarjeta)']),...b.debt.loans.map(l=>[l.id,l.name+' (préstamo)']),...w().receivables.map(l=>[l.id,l.person+' (por cobrar)'])];form('Conciliación financiera',[field('targetId','Cuenta o producto','select','',products),field('date','Fecha de revisión','date',today()),field('actual','Saldo real COP','number',''),field('kind','Causa de la diferencia','select','pending',[['pending','Movimiento pendiente'],['error','Error por revisar'],['charge','Cargo financiero'],['difference','Diferencia real justificada']]),field('reason','Explicación; mínimo 15 caracteres'),field('apply','Tratamiento','select','no',[['no','Solo registrar comparación'],['yes','Aplicar ajuste autorizado al efectivo']])],async d=>{if(d.apply==='yes'&&!await C.confirmInside('Confirmar operación','Solo se ajustará una cuenta de dinero propio por diferencia real justificada. Para cargos reales registra el gasto correspondiente. ¿Confirmas?'))return;await commit(s=>O.reconcile(s,request({...d,apply:d.apply==='yes'}),E,MF_BANK));});}
 function addExpected(existing){form(existing?'Editar programación financiera':'Programar ingreso, gasto o transferencia',[field('name','Concepto','text',existing?.name||''),field('type','Tipo','select',existing?.type||'income',[['income','Ingreso esperado'],['expense','Gasto previsto'],['transfer','Transferencia prevista']]),field('date','Primera fecha','date',existing?.date||today()),field('amount','Valor COP','number',existing?.amount||''),{...field('from','Cuenta de salida','select',existing?.from||'',[['','No corresponde'],...accountOptions()]),required:false},{...field('to','Cuenta de entrada','select',existing?.to||'',[['','No corresponde'],...accountOptions()]),required:false},field('frequency','Frecuencia','select',existing?.frequency||'once',[['once','Única'],['monthly','Mensual']]),{...field('terms','Ocurrencias (mensual)','number',existing?.terms||12),min:1,max:600},field('confirmed','Certeza del importe','select',String(existing?.confirmed||false),[['false','Estimado'],['true','Confirmado; todavía no realizado']])],d=>{if(d.type!=='income'&&!d.from||d.type!=='expense'&&!d.to||d.type==='transfer'&&d.from===d.to)throw Error('Revisa las cuentas de origen y destino');return update(next=>{const row={...d,id:existing?.id||uid(),confirmed:d.confirmed==='true'},index=next.expected.findIndex(e=>e.id===row.id);if(index<0)next.expected.push(row);else next.expected[index]=row;});});}
 function simulationForm() {
  form('Simular financiación — sin movimientos',[
   field('principal','Capital COP','number',''),
   {...field('terms','Cuotas','number',12),min:1,max:600},
   field('firstDue','Primera cuota prevista','date',new Date(Date.now()+86400000).toISOString().slice(0,10)),
   field('method','Método de amortización','select','constant',[
    ['constant','Capital constante'],['fixed','Cuota fija'],['zero','Sin intereses'],['manual','Cuotas manuales']
   ]),
   field('rate','Tasa efectiva (%)','text','0'),
   field('unit','Periodicidad de la tasa','select','EM',[['EM','Efectiva mensual'],['EA','Efectiva anual']]),
   field('interest','Interés fijo por cuota COP','number',0),
   field('insurance','Seguro por cuota COP','number',0),
   field('management','Cuota de manejo por cuota COP','number',0),
   field('other','Otros cargos por cuota COP','number',0),
   {...field('manual','Plan manual: capital, interés en COP, una línea por cuota','textarea',''),required:false,maxLength:20000}
  ],data=>{simulation=O.simulate(data);navigate('finance-simulator');});
 }

 function pauseLoanNotifications(loan, paused) {
  return update(next=>{
   const at=new Date().toISOString();
   next.notificationRules??={};
   next.notificationRules[loan.id]={paused,at};
   next.audit.push({id:uid(),key:uid(),date:today(),kind:'receivable-notifications',
    request:{loanId:loan.id,paused,at}});
  });
 }
 function renderLoans(target) {
  const rows=w();
  target.append(el('h2','Préstamos otorgados'),actions(button('Prestar dinero',grant),
   button('Simular financiación',()=>navigate('finance-simulator'),'secondary')));
  if(!rows.receivables.length){
   target.append(el('p','No has registrado préstamos otorgados.','empty'));
   return;
  }
  const people=[...new Set(rows.receivables.map(loan=>loan.person))].sort((a,b)=>a.localeCompare(b,'es'));
  target.append(select('Beneficiario',receivablePerson,[['','Todos'],...people.map(name=>[name,name])],
   value=>{receivablePerson=value;render();}),
   select('Estado de cartera',receivableStatus,[['','Todos'],['open','Vigentes'],['overdue','Vencidos'],
    ['rescheduled','Reprogramados'],['closed','Cerrados']],value=>{receivableStatus=value;render();}));
  const treatment={receipt:'Cobro',gift:'Regalo/condonación',loss:'Pérdida',recovery:'Recuperación posterior al cierre'};
  const classification={condonation:'Condonación',gift:'Regalo',support:'Ayuda familiar',loss:'Pérdida financiera',other:'Otra clasificación'};
  const summaries=rows.receivables.map(loan=>({loan,summary:O.receivableSummary(rows,loan,today())}));
  const filtered=summaries.filter(({loan,summary})=>{
   if(receivablePerson&&loan.person!==receivablePerson)return false;
   return !receivableStatus||({
    open:summary.pending>0,overdue:summary.overdue>0,
    rescheduled:summary.pending>0&&summary.rescheduled,closed:summary.pending===0
   })[receivableStatus];
  });
  const grouped=new Map();
  for(const {loan,summary} of filtered)
   grouped.set(loan.person,(grouped.get(loan.person)||0)+summary.pending);
  if(grouped.size)target.append(table(['Beneficiario','Capital pendiente'],[...grouped].map(([name,total])=>[name,money(total)])));
  else target.append(el('p','No hay préstamos para estos filtros.','empty'));
  for(const {loan,summary} of filtered) {
   const card=el('section',undefined,'card');
   const pending=summary.pending;
   const recoverable=O.recoverableCapital(rows,loan.id);
   const events=rows.receivableEvents.filter(event=>event.loanId===loan.id);
   card.append(el('h3',loan.person),el('p','Capital por cobrar: '+money(pending)),
    el('p','Entregado desde '+names(loan.accountId)+' el '+loan.date),
    table(['Capital cobrado','Interés recibido','Condonado o regalado','Pérdida','Recuperación posterior'],
     [[summary.received,summary.interestReceived,summary.gifts,summary.losses,summary.recovery].map(money)]));
   if(summary.overdue)card.append(el('p','Capital vencido: '+money(summary.overdue)+' · '+summary.overdueDays+' días desde la primera cuota vencida'));
   if(summary.rescheduled&&pending)card.append(el('p','Préstamo reprogramado'));
   if(summary.graceUntil)card.append(el('p','Período de gracia hasta '+summary.graceUntil));
   if(summary.agreement)card.append(el('p',
    (summary.agreement.fulfilled?'Acuerdo de pago cumplido':'Acuerdo de pago pendiente')+
    ' · capital pactado '+money(summary.agreement.target)+' · recibido '+money(summary.agreement.paid)));
   const paused=rows.notificationRules?.[loan.id]?.paused??loan.notificationsEnabled===false;
   if(pending)card.append(actions(button('Registrar cobro',()=>collect(loan)),
    button('Editar condiciones del préstamo otorgado',()=>receivableTerms(loan),'secondary'),
    button('Regalo, condonación o pérdida',()=>forgive(loan),'secondary'),
    button(paused?'Reactivar recordatorios':'Pausar recordatorios',()=>pauseLoanNotifications(loan,!paused),'secondary')));
   else {
    card.append(el('p','Préstamo cerrado'));
    if(recoverable>0)card.append(button('Registrar recuperación posterior al cierre',
     ()=>recoverClosedLoan(loan,recoverable),'secondary'));
   }
   card.append(table(['Fecha','Tratamiento','Capital','Interés','Motivo'],
    events.map(event=>[event.date,classification[event.classification]||treatment[event.type]||event.type,money(event.amount??event.principal),
     money(event.interest||0),event.concept||event.reason||''])));
   if(loan.versions?.length){
    const versions=el('details');
    versions.append(el('summary','Historial de condiciones futuras'),
     table(['Vigencia','Primer cobro','Cuotas','Interés por cuota','Gracia hasta','Capital pactado','Motivo'],
      loan.versions.map(version=>[version.from,version.firstDue,version.terms,
       money(version.interestPerInstallment||0),version.graceUntil||'—',
       version.agreementTarget?money(version.agreementTarget):'—',version.reason])));
    card.append(versions);
   }
   target.append(card);
  }
 }

 function template(event){form('Guardar plantilla de movimiento',[field('name','Nombre de la plantilla')],d=>update(next=>next.templates.push({id:uid(),name:d.name,active:true,type:event.type,from:event.from||'',to:event.to||'',concept:event.concept||'',amount:event.amount,category:event.category||'',thirdParty:event.thirdParty||''})));}
 function templates(target){target.append(el('h2','Plantillas'));for(const t of w().templates)target.append(el('div',t.name+(t.active?'':' · desactivada')),actions(button('Utilizar',()=>{if(!t.active)throw Error('Activa primero la plantilla');C.movement(t.type,t);}),button('Editar',()=>form('Editar plantilla',[field('name','Nombre','text',t.name),field('concept','Concepto','text',t.concept),field('amount','Importe sugerido COP','number',t.amount),field('from','Origen','select',t.from,[['','No corresponde'],...accountOptions()]),field('to','Destino','select',t.to,[['','No corresponde'],...accountOptions()])],d=>update(next=>Object.assign(next.templates.find(x=>x.id===t.id),d))),'secondary'),button(t.active?'Desactivar':'Activar',()=>update(next=>{const item=next.templates.find(x=>x.id===t.id);item.active=!item.active;}),'secondary')));}
 function summaryMonth(month){const b=state(),start=month+'-01',end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10),events=E.reportingEvents(b).filter(e=>e.date>=start&&e.date<=end),accountRows=Object.values(b.bank.accounts).map(a=>{const delta=e=>(e.to===a.id?e.amount:0)-(e.from===a.id?e.amount:0);return{id:a.id,name:a.name,opening:MF_BANK.balance(b.bank,a.id)-b.bank.events.filter(e=>e.date>=start).reduce((n,e)=>n+delta(e),0),closing:MF_BANK.balance(b.bank,a.id)-b.bank.events.filter(e=>e.date>end).reduce((n,e)=>n+delta(e),0)};});return{month,capturedAt:new Date().toISOString(),debtBalanceDate:today(),accounts:accountRows,income:events.filter(e=>e.type==='income').reduce((n,e)=>n+e.amount,0),expenses:events.filter(e=>e.type==='expense').reduce((n,e)=>n+e.amount,0),transfers:b.bank.events.filter(e=>e.type==='transfer'&&e.date>=start&&e.date<=end).map(e=>({id:e.id,amount:e.amount})),debts:{loans:b.debt.loans.map(l=>({id:l.id,name:l.name,principal:l.principal})),cards:b.debt.cards.map(c=>({id:c.id,name:c.name,balance:MF49_LEDGER.cardBalance(c)}))},financialCosts:b.debt.entries.filter(e=>e.date>=start&&e.date<=end).flatMap(e=>(e.journal||[]).filter(j=>['expense_interest','expense_fees'].includes(j.type)).map(j=>({entryId:e.id,type:j.type,amount:j.delta}))),receivables:w().receivables.map(l=>({id:l.id,person:l.person,pending:O.pending(w(),l.id)})),planning:{budgets:read('planning').budgets.filter(b=>b.month===month),goals:read('planning').goals.map(g=>({id:g.id,name:g.name,target:g.target,reserved:read('planning').reservations.filter(r=>r.goalId===g.id).reduce((n,r)=>n+r.amount,0)}))},obligations:C.agendaRows({from:start,to:end}).map(x=>({id:x.id,due:x.due,total:x.total,paid:x.paid,pending:Math.max(0,x.total-x.paid)})),reconciliations:w().reconciliations.filter(x=>x.date>=start&&x.date<=end),eventIds:b.bank.events.filter(e=>e.date<=end).map(e=>e.id)};}
 function closeMonth(){form('Cierre financiero mensual',[field('month','Mes','month',today().slice(0,7)),field('reason','Explicación del cierre o revisión')],async d=>{if(d.month>today().slice(0,7)||d.reason.trim().length<15)throw Error('Revisa mes y explicación');const snapshot=summaryMonth(d.month);if(!await C.confirmInside('Confirmar operación','Se conservará un resumen histórico. Las correcciones posteriores requieren una revisión y no borran este cierre. ¿Confirmas?'))return;await update(next=>next.closes.push({id:uid(),month:d.month,revision:next.closes.filter(c=>c.month===d.month).length+1,at:new Date().toISOString(),reason:d.reason,snapshot}));});}
 function exportSheets(){const b=state(),start=exportPeriod?exportPeriod+'-01':'',end=exportPeriod?new Date(Date.UTC(Number(exportPeriod.slice(0,4)),Number(exportPeriod.slice(5,7)),0)).toISOString().slice(0,10):'',allowed=e=>(!start||e.date>=start&&e.date<=end)&&(!exportAccount||e.from===exportAccount||e.to===exportAccount||e.accountId===exportAccount)&& (exportKind==='all'||e.type===exportKind),visible=e=>![e.from,e.to,e.accountId].some(id=>b.bank.accounts[id]?.hidden),sheets=[];const add=(name,rows)=>sheets.push({name,rows});
 if(exportType==='movements'||exportType==='all')add('Movimientos',[['Fecha','Tipo','Concepto','Origen','Destino','Valor COP','Categoría','Beneficiario','Naturaleza'],...MF_FINANCIAL_EXPORT.filterEvents(b.bank.events.filter(allowed).filter(visible),{category:exportCategory,person:exportPerson}).map(e=>[e.date,e.type,e.concept,names(e.from),names(e.to),e.amount,e.category||'',e.thirdParty||'','Real'])]);
 if(exportType==='balances'||exportType==='all')add('Saldos',[['Cuenta','Clasificación','Saldo COP','Naturaleza'],...Object.values(b.bank.accounts).filter(a=>!a.hidden&&(!exportAccount||a.id===exportAccount)).map(a=>[a.name,a.subtype||a.kind||a.type,MF_BANK.balance(b.bank,a.id),'Real actual'])]);
 if(exportType==='obligations'||exportType==='all')add('Obligaciones',[['Vencimiento','Nombre','Total COP','Pagado COP','Pendiente COP','Cuenta','Naturaleza'],...C.agendaRows({from:start||today(),to:end||horizon()}).filter(x=>!exportAccount||x.r.accountId===exportAccount).map(x=>[x.due,x.r.name,x.total,x.paid,Math.max(0,x.total-x.paid),names(x.r.accountId),'Compromiso'])]);
 if(exportType==='credit'||exportType==='all'){add('Tarjetas',[['Tarjeta','Cupo COP','Deuda COP','Naturaleza'],...b.debt.cards.map(c=>[c.name,c.limit??'',MF49_LEDGER.cardBalance(c),'Real actual'])]);add('Préstamos recibidos',[['Préstamo','Capital pendiente COP','Cuotas','Pagadas','Naturaleza'],...b.debt.loans.map(l=>[l.name,l.principal,l.terms,l.paidTerms,'Real actual'])]);add('Préstamos otorgados',[['Persona','Capital original COP','Por cobrar COP','Cuenta','Naturaleza'],...w().receivables.map(l=>[l.person,l.original,O.pending(w(),l.id),names(l.accountId),'Real actual'])]);}
 if(exportType==='planning'||exportType==='all')add('Presupuestos',[['Mes','Categoría','Límite COP','Gastado COP','Naturaleza'],...read('planning').budgets.filter(x=>!exportPeriod||x.month===exportPeriod).map(x=>[x.month,x.category,x.limit,MF_PLANNING.spent(E.reportingEvents(b),x.month,x.category),'Plan frente a real'])]);
 if(exportType==='indicators'||exportType==='all'){const events=MF_FINANCIAL_EXPORT.filterEvents(E.reportingEvents(b).filter(allowed).filter(visible),{category:exportCategory,person:exportPerson}),income=events.filter(e=>e.type==='income').reduce((n,e)=>n+e.amount,0),expenses=events.filter(e=>e.type==='expense').reduce((n,e)=>n+e.amount,0);add('Indicadores',[['Período','Ingresos COP','Gastos COP','Balance COP','Naturaleza'],[exportPeriod||'Todo',income,expenses,income-expenses,'Real']]);}
 if(exportType==='forecast'||exportType==='all')add('Proyección',[['Fecha','Concepto','Entrada COP','Salida COP','Saldo estimado COP','Naturaleza'],...O.forecast(b,calendarRows(today(),horizon()),{accountId:exportAccount}).rows.map(e=>[e.date,e.name,e.incoming,e.out,e.balance,e.estimated?'Proyección estimada':'Proyección confirmada, no realizada'])]);return sheets;}
 async function download(format){const sheets=exportSheets();if(format==='xlsx')await MF_DOWNLOAD.save('MisFinanzas_'+exportType+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',MF_FINANCIAL_EXPORT.xlsx(sheets));else for(const sheet of sheets)await MF_DOWNLOAD.save('MisFinanzas_'+sheet.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\w.-]/g,'_')+'.csv','text/csv',new TextEncoder().encode(MF_FINANCIAL_EXPORT.csv(sheet.rows)));}
 function resumableSetup(target){
  const panel=el('section');
  target.append(panel);
  const steps=[
   ['profile','Perfil y preferencias',[['Editar perfil',()=>navigate('profile')],['Preferencias',()=>navigate('preferences')]]],
   ['accounts','Cuentas y saldos iniciales',[['Agregar cuenta',C.addAccount]]],
   ['debts','Tarjetas y préstamos',[['Agregar tarjeta',C.addCard],['Préstamo recibido',C.addLoan],['Préstamo otorgado',grant]]],
   ['catalogs','Categorías y beneficiarios',[['Categorías',()=>navigate('catalogs')],['Beneficiarios',()=>navigate('beneficiaries')]]],
   ['obligations','Obligaciones y suscripciones',[['Agregar obligación',C.addSchedule]]],
   ['goals','Presupuesto y metas',[['Planificación',()=>navigate('planning')]]],
   ['notifications','Notificaciones',[['Configurar notificaciones',C.notificationSettings]]],
   ['backup','Copias de seguridad',[['Configurar respaldo',C.remoteBackupSettings]]],
   ['security','Seguridad y huella',[['Seguridad y acceso',()=>navigate('security')]]]
  ];
  const allowed=new Set(steps.map(([id])=>id));
  let busy=false;
  const valid=value=>Number.isInteger(value?.revision)&&value.revision>=0&&Array.isArray(value.completedSteps)&&value.completedSteps.every(id=>allowed.has(id));
  function show(progress){
   if(!panel.isConnected)return;
   panel.replaceChildren(el('p',progress.finishedAt?'Configuración inicial finalizada. Puedes volver a revisar los pasos.':'Revisa los pasos a tu ritmo. Tu progreso se conserva en tu cuenta.'));
   const selected=new Set(progress.completedSteps);
   async function saveProgress(id,finish){
    if(busy||!panel.isConnected)return;
    busy=true;
    if(id){
     if(selected.has(id))selected.delete(id);
     else selected.add(id);
    }
    const controls=Array.from(panel.querySelectorAll('button'));
    controls.forEach(control=>{control.disabled=true;});
    try{
     const next=await C.saveOnboarding(progress.revision,[...selected],finish);
     if(!valid(next))throw Error('Respuesta de configuración inválida');
     show(next);
    }catch{
     if(panel.isConnected){
      panel.replaceChildren(el('p','No se pudo confirmar el cambio. Consulta el progreso guardado antes de volver a intentarlo.'),button('Consultar progreso',load,'secondary'));
     }
    }finally{busy=false;}
   }
   for(const [id,name,links] of steps){
    const row=el('section',undefined,'card');
    const reviewed=selected.has(id);
    row.append(el('h2',name),el('p',reviewed?'Revisado':'Pendiente'),
     actions(...links.map(([label,open])=>button(label,open)),
      button(reviewed?'Marcar pendiente':'Marcar revisado',()=>saveProgress(id,false),'secondary')));
    panel.append(row);
   }
   if(!progress.finishedAt)panel.append(button('Finalizar configuración',()=>saveProgress(null,true),'secondary'));
  }
  async function load(){
   panel.replaceChildren(el('p','Consultando progreso…'));
   try{
    const progress=await C.getOnboarding();
    if(!valid(progress))throw Error('Respuesta de configuración inválida');
    show(progress);
   }catch{
    if(!panel.isConnected)return;
    panel.replaceChildren(el('p','El progreso por cuenta no está disponible. Puedes continuar con la configuración de esta instalación.'),button('Reintentar',load,'secondary'));
    setup(panel);
   }
  }
  void load();
 }
 function setup(target){const progress=read('preferences').setupProgress||{},steps=[['Preferencias generales',()=>navigate('preferences')],['Cuentas y saldos iniciales',C.addAccount],['Tarjetas de crédito',C.addCard],['Préstamos recibidos',C.addLoan],['Préstamos otorgados',grant],['Obligaciones y suscripciones',C.addSchedule],['Presupuesto y metas',()=>navigate('planning')],['Seguridad y huella',()=>navigate('security')],['Notificaciones',C.notificationSettings],['Copias de seguridad',C.remoteBackupSettings]];target.append(el('p','Opcional. Conserva lo que ya tienes configurado; puedes omitir pasos y continuar luego.'));for(const [name,open]of steps){const row=el('section',undefined,'card');row.append(el('h2',name),el('p',progress[name]?.status||'Pendiente'),actions(button('Configurar',open),button('Marcar revisado',()=>{save('preferences',{...read('preferences'),setupProgress:{...progress,[name]:{status:'Revisado',at:new Date().toISOString()}}});render();},'secondary'),button('Omitir por ahora',()=>{save('preferences',{...read('preferences'),setupProgress:{...progress,[name]:{status:'Omitido',at:new Date().toISOString()}}});render();},'secondary')));target.append(row);}}
 function paymentEvidence(target, book) {
  const payments=book.debt.entries.filter(entry=>entry.kind==='card_payment'||entry.kind==='loan_payment');
  if(!payments.length)return;
  const panel=el('details');panel.append(el('summary','Pagos reales y estimaciones conservadas'));
  const products=[...book.debt.cards,...book.debt.loans];
  const rows=payments.map(entry=>{
   const product=products.find(item=>item.id===(entry.cardId||entry.loanId));
   return [entry.date,product?.name||'Producto histórico',entry.dueDate||'—',
    money(entry.capital),money(entry.interest),money(entry.feeDetails?.insurance||0),
    money(entry.feeDetails?.management||0),money(entry.feeDetails?.other??entry.fees),money(entry.amount)];
  });
  panel.append(table(['Fecha real','Producto','Cuota asociada','Capital real','Interés real','Seguro real','Manejo real',
   'Otros cargos reales','Total real'],rows));
  const compared=new Map();
  for(const entry of payments.filter(row=>row.dueDate)){
   const id=entry.cardId||entry.loanId;
   const key=id+':'+entry.dueDate;
   const totals=compared.get(key)||{id,date:entry.dueDate,capital:0,interest:0,charges:0,total:0,forecast:null};
   totals.capital+=entry.capital;totals.interest+=entry.interest;totals.charges+=entry.fees;totals.total+=entry.amount;
   totals.forecast??=entry.forecast||null;
   compared.set(key,totals);
  }
  if(compared.size)panel.append(table(['Producto','Vencimiento','Capital previsto / real','Interés previsto / real',
   'Cargos previstos / reales','Total previsto / real','Real menos previsto'],
   [...compared.values()].map(row=>{
    const pair=(expected,actual)=>(expected===undefined?'Sin estimación':money(expected))+' / '+money(actual);
    return [products.find(item=>item.id===row.id)?.name||'Producto histórico',row.date,
     pair(row.forecast?.capital,row.capital),pair(row.forecast?.interest,row.interest),pair(row.forecast?.charges,row.charges),
     pair(row.forecast?.total,row.total),row.forecast?money(row.total-row.forecast.total):'—'];
   })));
  target.append(panel);
 }
 function renderExtra(view,target){if(view==='credit'){target.append(button('Consolidar o refinanciar préstamos',consolidateLoans,'secondary'));for(const c of state().debt.cards){target.append(button('Condiciones de '+c.name,()=>creditTerms(c),'secondary'));for(const p of c.purchases.filter(p=>p.active))target.append(actions(button('Condiciones: '+p.name,()=>creditTerms(c,p),'secondary'),button('Ajustar cuota: '+p.name,()=>adjustInstallment(c,p),'secondary')));}for(const l of state().debt.loans)target.append(actions(button('Condiciones de '+l.name,()=>creditTerms(l),'secondary'),button('Ajustar cuota: '+l.name,()=>adjustInstallment(l),'secondary'),button('Acuerdo/refinanciación: '+l.name,()=>restructure(l),'secondary')));renderLoans(target);paymentEvidence(target,state());}if(view==='accounts')target.append(button('Conciliar saldos',reconcile,'secondary'),button('Historial de conciliaciones',()=>navigate('reconciliations'),'secondary'));if(view==='movements'){target.append(button('Plantillas y operaciones frecuentes',()=>navigate('templates'),'secondary'));}if(view==='reports')target.append(button('Cierre mensual e históricos',()=>navigate('monthly-close'),'secondary'),button('Exportar análisis',()=>navigate('exports'),'secondary'));if(view==='home'||view==='reports'){const projection=O.forecast(state(),calendarRows(today(),horizon())),card=el('section',undefined,'card');card.append(el('h2','Proyección de dinero propio · '+forecastDays+' días'),el('p','Saldo final estimado: '+money(projection.final)+' · Mínimo estimado: '+money(projection.minimum)),el('small','Estimación distinta del historial seleccionado; no incluye cupos ni cuentas por cobrar como saldo inicial.'));target.append(card);}if(view==='home')target.append(actions(button('Calendario financiero',()=>navigate('calendar'),'secondary'),button('Flujo de caja proyectado',()=>navigate('forecast'),'secondary')));}
 function showRecord(result){const dialog=el('dialog'),record=result.record;dialog.className='context-help';dialog.append(el('h2',result.label||result.group),el('p',result.group));const rows=[];for(const [key,label]of [['name','Nombre'],['concept','Concepto'],['person','Persona'],['date','Fecha'],['category','Categoría'],['thirdParty','Beneficiario'],['amount','Importe COP'],['original','Capital original COP'],['principal','Capital pendiente COP'],['type','Tipo']])if(record[key]!==undefined)rows.push([label,['amount','original','principal'].includes(key)?money(record[key]):record[key]]);if(record.from)rows.push(['Origen',names(record.from)]);if(record.to)rows.push(['Destino',names(record.to)]);if(result.group==='Cuentas')rows.push(['Saldo real',money(MF_BANK.balance(state().bank,record.id))]);if(result.group==='Préstamos otorgados')rows.push(['Capital por cobrar',money(O.pending(w(),record.id))]);dialog.append(table(['Campo','Detalle'],rows),button('Cerrar',()=>dialog.close(),'secondary'));dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();}
 function renderPage(view,target){if(view==='calendar'){const input=el('input');input.type='month';input.value=calendarMonth;input.setAttribute('aria-label','Mes del calendario');input.onchange=()=>{calendarMonth=input.value;render();};target.append(input,select('Tipo de evento',calendarType,[['','Todos'],['income','Ingreso esperado'],['expense','Pago previsto'],['collection','Cobro'],['transfer','Transferencia'],['cut','Corte']],v=>{calendarType=v;render();}),button('Programar ingreso o gasto',()=>addExpected()));const from=calendarMonth+'-01',to=new Date(Date.UTC(Number(calendarMonth.slice(0,4)),Number(calendarMonth.slice(5,7)),0)).toISOString().slice(0,10),rows=calendarRows(from,to).filter(e=>!calendarType||e.type===calendarType);target.append(table(['Fecha','Evento','Tipo','Importe','Naturaleza','Consultar'],rows.map(e=>[e.date,e.name,e.type,money(e.amount),e.estimated?'Proyección estimada':'Proyección confirmada',actions(button('Abrir',()=>navigate(e.module),'secondary'),e.id.startsWith('expected:')?button('Registrar operación real',()=>C.movement(e.type,{...e,concept:e.name,expectedId:e.recordId,expectedDate:e.date}),'secondary'):el('span',''))])));for(const e of w().expected)target.append(actions(button('Editar '+e.name,()=>addExpected(e),'secondary'),button(e.cancelled?'Reactivar':'Cancelar programación',()=>update(next=>{const row=next.expected.find(x=>x.id===e.id);row.cancelled=!row.cancelled;}),'secondary')));
 }else if(view==='forecast'){target.append(select('Horizonte',String(forecastDays),[[30,'30 días'],[90,'90 días'],[180,'180 días'],[365,'Un año']],v=>{forecastDays=Number(v);render();}),select('Cuenta',forecastAccount,[['','Consolidado de dinero propio'],...accountOptions()],v=>{forecastAccount=v;render();}));const result=O.forecast(state(),calendarRows(today(),horizon()),{accountId:forecastAccount}),metrics=el('div',undefined,'cards');for(const [label,value]of [['Saldo inicial real',result.initial],['Entradas previstas',result.entries],['Salidas previstas',result.exits],['Saldo final estimado',result.final],['Mínimo proyectado',result.minimum]]){const card=el('section',undefined,'card');card.append(el('h2',label),el('strong',money(value)));metrics.append(card);}target.append(metrics,el('p','No incluye cupos ni cuentas por cobrar como efectivo actual. Las proyecciones no registran movimientos.'),table(['Fecha','Concepto','Entrada','Salida','Saldo estimado','Alerta'],result.rows.map(e=>[e.date,e.name,money(e.incoming),money(e.out),money(e.balance),e.insufficient?'Fondos insuficientes':''])));if(result.unassigned.length)target.append(el('p',result.unassigned.length+' compromisos sin cuenta asignada: no se incorporan al saldo por cuenta.'));
 }else if(view==='finance-simulator'){target.append(button('Simular financiación',simulationForm),el('p','La simulación no crea deudas ni movimientos. Revisa capital, cuotas y cargos antes de registrar una operación real.'));if(simulation)target.append(el('h2','Costo total: '+money(simulation.total)),el('p','Capital: '+money(simulation.principal)+' · Intereses: '+money(simulation.interest)+' · Cargos: '+money(simulation.charges)),el('p','Tasa efectiva mensual: '+(simulation.effectiveRate*100).toLocaleString('es-CO',{maximumFractionDigits:6})+' %'),table(['Cuota','Fecha prevista','Capital','Interés','Seguro','Manejo','Otros cargos','Total','Pendiente'],simulation.rows.map(r=>[r.installment,r.date||'',money(r.capital),money(r.interest),money(r.insurance),money(r.management),money(r.other),money(r.total),money(r.remaining)])),actions(button('Registrar préstamo otorgado',grant),button('Registrar préstamo recibido',C.addLoan),button('Consultar tarjetas',()=>navigate('credit'),'secondary')));
 }else if(view==='reconciliations'){target.append(button('Nueva conciliación',reconcile),table(['Fecha','Producto','Registrado','Real','Diferencia','Motivo','Ajuste'],w().reconciliations.map(r=>[r.date,names(r.targetId),money(r.registered),money(r.actual),money(r.difference),r.reason,r.cashId?'Aplicado explícitamente':'Sin ajuste automático'])));
 }else if(view==='templates'){templates(target);
 }else if(view==='monthly-close'){target.append(button('Cerrar mes o registrar revisión',closeMonth),el('p','Los cierres conservan su fotografía histórica. Las correcciones posteriores requieren una revisión explícita.'));for(const c of w().closes){const card=el('details'),summary=el('summary',c.month+' · revisión '+c.revision+' · '+c.at);const current=summaryMonth(c.month),fields=['accounts','income','expenses','transfers','obligations','financialCosts','eventIds','debts','receivables','planning'],changed=fields.some(k=>JSON.stringify(current[k])!==JSON.stringify(c.snapshot[k]));card.append(summary,el('p',changed?'Hay diferencias respecto al cierre conservado. Revisa y registra una nueva revisión justificada.':'El resumen financiero coincide con los registros disponibles del período.'),el('p',c.reason),el('p','Deudas y planificación capturadas al '+(c.snapshot.debtBalanceDate||c.at)+'; los movimientos y saldos corresponden al período indicado.'),el('p','Ingresos: '+money(c.snapshot.income)+' · Gastos: '+money(c.snapshot.expenses)),table(['Cuenta','Inicial','Final'],c.snapshot.accounts.map(a=>[a.name,money(a.opening),money(a.closing)])));target.append(card);}
 }else if(view==='search'){const input=el('input');input.type='search';input.value=searchTerm;input.placeholder='Buscar movimientos, cuentas, personas y conceptos';input.setAttribute('aria-label','Búsqueda global');const results=el('div');function query(){searchTerm=input.value;results.replaceChildren();const rows=O.search(state(),{reminders:read('reminders'),planning:read('planning'),catalogs:read('catalogs')},searchTerm);results.append(table(['Grupo','Registro','Acción'],rows.map(r=>[r.group,r.label,button('Consultar',()=>showRecord(r),'secondary')])));}input.oninput=query;target.append(input,results);query();
 }else if(view==='exports'){target.append(el('p','Exportación financiera para análisis. No equivale a un respaldo integral. Los archivos contienen datos privados; guárdalos de forma segura.'),select('Información',exportType,[['movements','Movimientos'],['balances','Saldos'],['obligations','Obligaciones'],['credit','Tarjetas y préstamos'],['planning','Presupuestos'],['indicators','Indicadores'],['forecast','Proyecciones'],['all','Todas las hojas']],v=>{exportType=v;if(v==='credit'){exportAccount='';exportPeriod='';}if(!['movements','indicators','all'].includes(v)){exportCategory='';exportPerson='';}render();}),select('Cuenta',exportAccount,[['','Todas las visibles'],...accountOptions()],v=>{exportAccount=v;render();}),select('Tipo de movimiento',exportKind,[['all','Todos'],['income','Ingreso'],['expense','Gasto'],['transfer','Transferencia']],v=>{exportKind=v;render();}));const month=el('input');month.type='month';month.value=exportPeriod;month.disabled=['balances','credit'].includes(exportType);month.setAttribute('aria-label','Mes de exportación; vacío para todo');month.onchange=()=>{exportPeriod=month.value;};const category=el('input');category.placeholder='Categoría exacta (opcional)';category.setAttribute('aria-label','Categoría de exportación');category.value=exportCategory;category.disabled=!['movements','indicators','all'].includes(exportType);category.oninput=()=>exportCategory=category.value;const person=el('input');person.placeholder='Beneficiario exacto (opcional)';person.setAttribute('aria-label','Beneficiario de exportación');person.value=exportPerson;person.disabled=!['movements','indicators','all'].includes(exportType);person.oninput=()=>exportPerson=person.value;target.append(month,category,person,actions(button('Descargar Excel',()=>download('xlsx')),button('Descargar CSV',()=>download('csv'),'secondary')));
 }else if(view==='setup'){resumableSetup(target);
 }else return false;return true;}
 return{renderPage,renderExtra,template,grant,collect,reconcile,creditTerms,amortizationFields,calendarRows,summaryMonth,exportSheets,update};
}
root.MF_OPERATIONS_UI={create};
})(window);
