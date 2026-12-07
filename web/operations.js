/* Personal operations reuse the bank ledger; forecasts and drafts never post by themselves. */
(function(root){'use strict';
const clone=x=>structuredClone(x),max=999999999999,fail=m=>{throw Error(m)},money=(v,positive=false)=>{if(!Number.isSafeInteger(v)||v<(positive?1:0)||v>max)fail('Importe COP inválido');return v;},text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=180;
const fresh=()=>({version:1,receivables:[],receivableEvents:[],reconciliations:[],expected:[],templates:[],contracts:[],closes:[],audit:[],wizardProgress:{},notificationRules:{}});
function workspace(book){return book.bank.workspace?clone(book.bank.workspace):fresh();}
function pending(w,id){const l=w.receivables.find(x=>x.id===id);if(!l)fail('Préstamo no encontrado');return l.original-w.receivableEvents.filter(x=>x.loanId===id).reduce((n,x)=>n+x.principal,0);}
function validate(book){const w=book.bank.workspace;if(!w)return;const lists=['receivables','receivableEvents','reconciliations','expected','templates','contracts','closes','audit'];if(w.version!==1||lists.some(k=>!Array.isArray(w[k])||w[k].length>10000))fail('Gestión financiera inválida');for(const k of lists)if(w[k].some(x=>!text(x.id))||new Set(w[k].map(x=>x.id)).size!==w[k].length)fail('Identificador de gestión repetido');for(const l of w.receivables){money(l.original,true);if(!text(l.person)||!book.bank.accounts[l.accountId]||!Number.isInteger(l.terms)||l.terms<1||l.terms>600)fail('Contrato de préstamo inválido');const origin=book.bank.events.find(e=>e.id===l.cashId);if(!origin||origin.type!=='expense'||origin.from!==l.accountId||origin.amount!==l.original||origin.financialClass!=='receivable_principal')fail('Préstamo sin salida de dinero única');money(pending(w,l.id));money(recoverableCapital(w,l.id));}for(const e of w.receivableEvents){const l=w.receivables.find(x=>x.id===e.loanId);if(!l||!['receipt','gift','loss','correction','recovery'].includes(e.type))fail('Histórico de cobro inválido');money(e.principal);money(e.interest||0);if(e.type==='receipt'){const principal=book.bank.events.find(x=>x.id===e.id+':capital');if(e.principal&&(!principal||principal.to!==e.accountId||principal.amount!==e.principal||principal.financialClass!=='receivable_principal'))fail('Capital cobrado no coincide');const interest=book.bank.events.find(x=>x.id===e.id+':interest');if(e.interest&&(!interest||interest.to!==e.accountId||interest.amount!==e.interest||interest.category!=='Intereses recibidos'))fail('Interés cobrado no coincide');}else if(e.type==='recovery'){
 const cash=book.bank.events.find(row=>row.id===e.id+':recovery');
 money(e.amount,true);
 if(e.principal!==0||e.interest!==0||!text(e.concept)||!cash||cash.type!=='income'||cash.date!==e.date||cash.to!==e.accountId||
    cash.amount!==e.amount||cash.receivableId!==l.id||cash.financialClass!=='receivable_recovery')
    fail('La recuperación posterior al cierre no coincide con su abono');
 }else if(!text(e.reason)||e.reason.trim().length<15)fail('Explica la baja del capital');}for(const r of w.reconciliations){money(r.registered);money(r.actual);if(r.difference!==r.actual-r.registered||!text(r.reason))fail('Conciliación inconsistente');}for(const e of w.expected){money(e.amount,true);if(!['income','expense','transfer','collection'].includes(e.type))fail('Proyección inválida');}return w;}
// PostgreSQL jsonb can return object properties in a different order.
const historicalJson=value=>JSON.stringify(value,(_,entry)=>entry&&typeof entry==='object'&&!Array.isArray(entry)
 ?Object.fromEntries(Object.keys(entry).sort().map(key=>[key,entry[key]])):entry);
function appendOnly(before,after){if(!before)return;if(!after)fail('No se puede eliminar el historial de gestión');for(const k of ['receivableEvents','reconciliations','audit','closes','contracts'])for(const old of before[k]||[]){const next=after[k]?.find(x=>x.id===old.id);if(historicalJson(next)!==historicalJson(old))fail('Los registros financieros y de auditoría no se reescriben');}for(const old of before.receivables||[]){const next=after.receivables?.find(x=>x.id===old.id);if(!next||['original','accountId','cashId','person','date'].some(k=>next[k]!==old[k]))fail('La base del préstamo se conserva');for(const v of old.versions||[])if(historicalJson(v)!==historicalJson(next.versions?.find(n=>n.id===v.id)))fail('Las condiciones históricas no se reescriben');}}
function operation(book,p,engine,bank,apply){const w=workspace(book),old=w.audit.find(x=>x.key===p.key);if(!text(p.id)||!text(p.key))fail('Identificador de operación requerido');if(!root.MF_SAFETY.dateOK(p.date)||p.date>root.MF_SAFETY.today())fail('La operación requiere una fecha válida no futura');if(old){if(historicalJson(old.request)!==historicalJson(p))fail('Identificador reutilizado con otros datos');return clone(book);}const b=clone(book.bank);b.workspace=w;apply(b,w);b.workspace.audit.push({id:p.id,key:p.key,date:p.date,request:clone(p)});return engine.replaceBank(book,b);}
function lend(book, p, engine, bank) {
    return operation(book, p, engine, bank, (b, w) => {
        money(p.amount, true);
        if (!b.accounts[p.accountId] || b.accounts[p.accountId].hidden) fail('Selecciona una cuenta visible');
        if (!text(p.person) || !Number.isInteger(p.terms) || p.terms < 1 || p.terms > 600)
            fail('Revisa beneficiario y cuotas');
        if (!root.MF_SAFETY.dateOK(p.firstDue) || p.firstDue < p.date)
            fail('El primer cobro no puede preceder al desembolso');
        const frequency = p.frequency || 'monthly';
        const firstDue = p.firstDue;
        const financing=receivableFinancing(p,p.amount,p.terms,frequency);
        if (frequency !== 'monthly') root.MF_SCHEDULE_ENGINE.fromReminder({id:p.id,date:firstDue,type:frequency});
        const cashId = p.id + ':capital';
        const next = bank.post(b, {
            id:cashId,key:p.key+':capital',type:'expense',date:p.date,from:p.accountId,amount:p.amount,
            concept:(p.concept || 'Préstamo a '+p.person).slice(0,100),thirdParty:p.person,
            financialClass:'receivable_principal',receivableId:p.id,
        });
        Object.assign(b, next.state);
        b.workspace.receivables.push({
            id:p.id,original:p.amount,accountId:p.accountId,cashId,person:p.person,personId:p.personId||null,
            concept:p.concept||'',observations:p.observations||'',date:p.date,terms:p.terms,firstDue,frequency,
            notificationsEnabled:p.notificationsEnabled!==false,interestPerInstallment:money(p.interest||0),
            ...financing,versions:[],
        });
    });
}

function collect(book,p,engine,bank){return operation(book,p,engine,bank,(b,w)=>{money(p.principal);money(p.interest||0);if(!p.principal&&!p.interest)fail('Indica un cobro');if(p.principal>pending(w,p.loanId))fail('El capital supera el saldo pendiente');if(!b.accounts[p.accountId]||b.accounts[p.accountId].hidden)fail('Selecciona destino visible');const person=w.receivables.find(x=>x.id===p.loanId).person;for(const [suffix,amount,classification,category]of [['capital',p.principal,'receivable_principal','Capital de préstamo'],['interest',p.interest||0,'receivable_interest','Intereses recibidos']])if(amount){const next=bank.post(b,{id:p.id+':'+suffix,key:p.key+':'+suffix,type:'income',date:p.date,to:p.accountId,amount,concept:('Cobro a '+person).slice(0,100),thirdParty:person,financialClass:classification,category,receivableId:p.loanId});Object.assign(b,next.state);}b.workspace.receivableEvents.push({...p,type:'receipt'});});}
function forgive(book, p, engine, bank) {
    return operation(book, p, engine, bank, (_b, w) => {
        money(p.principal, true);
        if (!['gift','loss'].includes(p.type) || !text(p.reason) || p.reason.trim().length < 15 ||
            p.principal > pending(w,p.loanId)) fail('Revisa motivo y capital a dar de baja');
        if (p.classification && (!['condonation','gift','support','loss','other'].includes(p.classification) ||
            (p.classification === 'loss') !== (p.type === 'loss')))
            fail('La clasificación patrimonial no coincide con el tratamiento');
        if (p.category && !text(p.category) || p.classification === 'other' && !p.category)
            fail('Selecciona una categoría patrimonial válida');
        w.receivableEvents.push({...p,interest:0});
    });
}

function recoverableCapital(w, loanId) {
    const events = w.receivableEvents.filter(event => event.loanId === loanId);
    const writtenOff = events.filter(event => ['gift', 'loss'].includes(event.type))
        .reduce((sum, event) => sum + event.principal, 0);
    const recovered = events.filter(event => event.type === 'recovery')
        .reduce((sum, event) => sum + event.amount, 0);
    return writtenOff - recovered;
}

function recoverClosedLoan(book, p, engine, bank) {
    return operation(book, p, engine, bank, (b, w) => {
        const amount = money(p.amount, true);
        if (pending(w, p.loanId) || amount > recoverableCapital(w, p.loanId))
            fail('La recuperación debe corresponder al capital dado de baja de un préstamo cerrado');
        if (!b.accounts[p.accountId] || b.accounts[p.accountId].hidden || !text(p.concept))
            fail('Selecciona una cuenta receptora e indica el concepto');
        const closingDate = w.receivableEvents.filter(event => event.loanId === p.loanId && event.type !== 'recovery')
            .reduce((latest, event) => event.date > latest ? event.date : latest, '');
        if (p.date < closingDate) fail('La fecha no puede ser anterior al cierre registrado');
        const loan = w.receivables.find(row => row.id === p.loanId);
        const next = bank.post(b, {
            id: p.id + ':recovery', key: p.key + ':recovery', type: 'income',
            date: p.date, to: p.accountId, amount, concept: p.concept,
            thirdParty: loan.person, financialClass: 'receivable_recovery',
            category: 'Recuperaciones de capital dado de baja', receivableId: loan.id,
        });
        Object.assign(b, next.state);
        b.workspace.receivableEvents.push({...p, type: 'recovery', principal: 0, interest: 0});
    });
}

function saveWorkspace(book,next,engine){appendOnly(book.bank.workspace,next);const b=clone(book.bank);b.workspace=clone(next);return engine.replaceBank(book,b);}
function reconcile(book,p,engine,bank){return operation(book,p,engine,bank,(b,w)=>{money(p.actual);const a=b.accounts[p.targetId];const loan=book.debt.loans.find(x=>x.id===p.targetId),card=book.debt.cards.find(x=>x.id===p.targetId);let registered;if(a)registered=bank.balance(b,a.id);else if(loan)registered=loan.principal;else if(card)registered=root.MF49_LEDGER.cardBalance(card);else registered=pending(w,p.targetId);const difference=p.actual-registered;if(!text(p.reason)||p.reason.trim().length<15)fail('Explica la diferencia o la comprobación');if(p.apply&&(!a||p.kind!=='difference'))fail('Revisa movimientos/cargos o utiliza el acuerdo del producto antes de ajustar deuda');let cashId=null;if(p.apply&&difference){cashId=p.id+':adjustment';const next=bank.post(b,{id:cashId,key:p.key+':adjustment',date:p.date,type:difference>0?'income':'expense',...(difference>0?{to:a.id}:{from:a.id}),amount:Math.abs(difference),concept:p.reason.slice(0,100),financialClass:'reconciliation',reconciliationId:p.id});Object.assign(b,next.state);}b.workspace.reconciliations.push({...p,registered,difference,cashId});});}
function monthlyRate(rate, unit) {
    const value = typeof rate === 'number' ? rate : Number(String(rate).trim().replace(',', '.'));
    if (!Number.isFinite(value) || value < 0 || value > 100 || !['EM', 'EA'].includes(unit))
        fail('Usa una tasa efectiva entre 0 y 100 % e indica si es mensual o anual');
    return unit === 'EA' ? Math.expm1(Math.log1p(value / 100) / 12) : value / 100;
}

function simulate({
    principal, terms, interest = 0, insurance = 0, management = 0, other = 0,
    rate = 0, unit = 'EM', method = 'constant', manual = '', firstDue = '',
}) {
    money(principal, true);
    if (!Number.isInteger(terms) || terms < 1 || terms > 600 ||
        !['constant', 'fixed', 'zero', 'manual'].includes(method)) fail('Revisa el plazo y el método');
    [interest, insurance, management, other].forEach(value => money(value));
    const effectiveRate = monthlyRate(rate, unit);
    const fixedPayment = effectiveRate
        ? Math.round(principal * effectiveRate / -Math.expm1(-terms * Math.log1p(effectiveRate)))
        : 0;
    let adjustments = [];
    if (method === 'manual') {
        adjustments = String(manual).trim().split(/\r?\n/).map(line => {
            if (!/^\s*\d+\s*,\s*\d+\s*$/.test(line)) fail('Escribe capital e interés en COP, separados por coma, en cada línea');
            return line.split(',').map(value => money(Number(value)));
        });
        if (adjustments.length !== terms || adjustments.reduce((sum, [capital]) => sum + capital, 0) !== principal)
            fail('El plan manual debe tener una línea por cuota y sumar exactamente el capital financiado');
    }
    let remaining = principal;
    const rows = [];
    for (let index = 0; index < terms; index++) {
        let capital = Math.floor(principal * (index + 1) / terms) - Math.floor(principal * index / terms);
        let cost = effectiveRate ? Math.round(remaining * effectiveRate) : interest;
        if (method === 'fixed' && effectiveRate)
            capital = index === terms - 1 ? remaining : Math.min(remaining, Math.max(0, fixedPayment - cost));
        if (method === 'zero') cost = 0;
        if (method === 'manual') [capital, cost] = adjustments[index];
        remaining -= capital;
        rows.push({installment: index + 1, date: firstDue ? monthDate(firstDue, index) : null,
            capital, interest: cost, insurance, management, other,
            total: capital + cost + insurance + management + other, remaining});
    }
    return {rows, principal, method, effectiveRate, interest: rows.reduce((sum, row) => sum + row.interest, 0),
        charges: terms * (insurance + management + other), total: rows.reduce((sum, row) => sum + row.total, 0)};
}

function monthDate(first,index){const d=new Date(first+'T12:00:00Z');if(!Number.isFinite(+d))fail('Fecha inválida');const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+index);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);}
function receivableFinancing(input,principal,terms,frequency='monthly') {
    const method=input.method||'constant';
    const rate=input.rate||0;
    const unit=input.unit||'EM';
    const periods={weekly:52,monthly:12,bimonthly:6,quarterly:4,semiannual:2,yearly:1};
    const effective=Math.expm1(Math.log1p(monthlyRate(rate,unit))*12/(periods[frequency]||12))*100;
    const manual=input.manual||'';
    const plan=simulate({principal,terms,method,rate:method==='manual'?0:effective,unit:'EM',manual,
        interest:effective?0:input.interestPerInstallment??input.interest??0});
    return {method,rate,unit,manual,planRows:plan.rows.map(({capital,interest})=>({capital,interest}))};
}

function receivableSchedule(w, loan, asOf = root.MF_SAFETY.today()) {
    const events = w.receivableEvents.filter(event => event.loanId === loan.id);
    let remaining = pending(w, loan.id);
    if (!remaining) return [];
    const versions = [{...loan, from: loan.date, principalAtChange: loan.original}, ...(loan.versions || [])]
        .sort((a, b) => a.from.localeCompare(b.from));
    let active = 0;
    for (let i = 0; i < versions.length; i++)
        if (versions[i].from <= asOf) active = i;
    const rows = [];
    for (let i = active; i < versions.length && remaining > 0; i++) {
        const version = versions[i];
        const next = versions[i + 1];
        const terms = version.terms || loan.terms;
        const first = version.firstDue || loan.firstDue;
        const principal = i === active ? (version.principalAtChange || loan.original) : remaining;
        const frequency = version.frequency || loan.frequency || 'monthly';
        const schedule = frequency === 'monthly' ? null
            : root.MF_SCHEDULE_ENGINE.fromReminder({id:loan.id,date:first,type:frequency});
        const planned=version.planRows||receivableFinancing(version,principal,terms,frequency).planRows;
        const plan=planned.map((row,index)=>({...row,installment:index+1,date:monthDate(first,index)}));
        const receipts = events.filter(event => event.type === 'receipt');
        let unallocated = i === active
            ? receipts.filter(event => !event.dueDate && event.date >= version.from)
                .reduce((sum, event) => sum + event.principal, 0)
            : 0;
        for (const instalment of plan) {
            const date = schedule ? root.MF_SCHEDULE_ENGINE.occurrenceAt(schedule,instalment.installment-1) : instalment.date;
            if (date < version.from || next && date >= next.from) continue;
            const paid = receipts.filter(event => event.dueDate === date)
                .reduce((sum, event) => sum + event.principal, 0);
            let capital = Math.max(0, instalment.capital - paid);
            const allocated = Math.min(capital, unallocated);
            unallocated -= allocated;
            capital = Math.min(remaining, capital - allocated);
            remaining -= capital;
            if (!capital) continue;
            const receivedInterest=receipts.filter(event=>event.dueDate===date).reduce((sum,event)=>sum+(event.interest||0),0);
            const interest=Math.max(0,instalment.interest-receivedInterest);
            rows.push({id: 'collection:' + loan.id + ':' + date, recordId: loan.id, date,
                name: 'Cobro: ' + loan.person, type: 'collection', amount: capital + interest,
                capital, interest, to: version.collectionAccount || loan.accountId,
                estimated: true, module: 'credit', notificationsPaused: w.notificationRules?.[loan.id]?.paused ?? loan.notificationsEnabled === false});
        }
    }
    return rows;
}

function receivableSummary(w, loan, asOf = root.MF_SAFETY.today()) {
    const events = w.receivableEvents.filter(event => event.loanId === loan.id);
    const count = rows => rows.reduce((totals, row) => ({
        capital: totals.capital + row.principal,
        interest: totals.interest + (row.interest || 0),
    }), {capital: 0, interest: 0});
    const receipts = count(events.filter(event => event.type === 'receipt'));
    const overdue = receivableSchedule(w, loan, asOf).filter(row => row.date < asOf);
    const active = [...(loan.versions || [])].filter(version => version.from <= asOf)
        .sort((a, b) => b.from.localeCompare(a.from))[0];
    const agreementPaid = active?.agreementTarget
        ? count(events.filter(event => event.type === 'receipt' && event.date >= active.from)).capital
        : 0;
    return {
        pending: pending(w, loan.id), received: receipts.capital, interestReceived: receipts.interest,
        gifts: count(events.filter(event => event.type === 'gift')).capital,
        losses: count(events.filter(event => event.type === 'loss')).capital,
        recovery: events.filter(event => event.type === 'recovery').reduce((sum, event) => sum + event.amount, 0),
        overdue: overdue.reduce((sum, row) => sum + row.capital, 0),
        overdueDays: overdue.length ? Math.round((Date.parse(asOf) - Date.parse(overdue[0].date)) / 86400000) : 0,
        rescheduled: Boolean(active),
        graceUntil: active?.graceUntil && asOf <= active.graceUntil ? active.graceUntil : null,
        agreement: active?.agreementTarget ? {
            target: active.agreementTarget, paid: agreementPaid, fulfilled: agreementPaid >= active.agreementTarget,
        } : null,
    };
}

function contractOn(contracts, id, date) {
    return contracts.reduce((latest, row) => row.kind!=='installment_interest' && row.targetId === id && row.from <= date &&
        (!latest || row.from >= latest.from) ? row : latest, null);
}

function installmentInterest(contracts,targetId,date,projected) {
    return contracts.findLast(row=>row.kind==='installment_interest'&&row.targetId===targetId&&row.dueDate===date)?.interest ?? projected;
}

function chargeForDate(contract, date, includeManagement = true) {
    if (!contract) return 0;
    const first = contract.firstDue || contract.from;
    const interval = contract.chargeInterval || 1;
    const months = (Number(date.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
        Number(date.slice(5, 7)) - Number(first.slice(5, 7));
    return months >= 0 && months % interval === 0
        ? (includeManagement ? contract.management || 0 : 0) + (contract.insurance || 0) + (contract.other || 0)
        : 0;
}

function contractInterest(contract, outstanding) {
    return contract?.interestBasis === 'effective'
        ? Math.round(outstanding * monthlyRate(contract.rate, contract.unit))
        : contract?.interest || 0;
}

function calendar({book,reminders,preferences,from,to,agenda}){const w=workspace(book),rows=[],seen=new Set(),add=e=>{if(e.date>=from&&e.date<=to&&!seen.has(e.id)){seen.add(e.id);rows.push(e);}};if(agenda){for(const row of agenda)if(!row.r.cancelled&&!row.r.paused&&row.total>row.paid)add({id:'obligation:'+row.r.id+':'+row.due,recordId:row.r.id,date:row.due,name:row.r.name,type:'expense',amount:row.total-row.paid,from:row.r.accountId||null,estimated:row.period?.billed==null,module:'schedules'});}else for(const r of reminders.filter(r=>!r.cancelled&&!r.paused))for(const date of root.MF_SCHEDULE_ENGINE.dueDates(root.MF_SCHEDULE_ENGINE.fromReminder(r),from,to,1000)){const version=root.MF_OBLIGATION_PARTS.version(r,date)||{total:r.amount},period=preferences.periods?.find(p=>p.id==='due:'+r.id+':'+date),total=period?.billed??period?.estimated??version.total,paid=(period?.baselinePaid||0)+book.bank.events.filter(e=>e.obligationId===r.id&&e.dueDate===date).reduce((n,e)=>n+e.amount,0);if(total>paid)add({id:'obligation:'+r.id+':'+date,recordId:r.id,date,name:r.name,type:'expense',amount:total-paid,from:r.accountId||null,estimated:period?.billed==null,module:'schedules'});}
for(const e of w.expected.filter(x=>!x.cancelled)){const dates=e.frequency==='monthly'?Array.from({length:e.terms||120},(_,i)=>monthDate(e.date,i)):[e.date];for(const date of dates){if(book.bank.events.some(x=>x.expectedId===e.id&&x.expectedDate===date))continue;add({...e,id:'expected:'+e.id+':'+date,recordId:e.id,date,name:e.name||e.concept,module:'calendar',estimated:e.confirmed!==true});}}
for(const l of w.receivables)for(const entry of receivableSchedule(w,l))add(entry);
for (const card of book.debt.cards) {
    const dates = preferences.creditDates?.[card.id];
    if (!dates) continue;
    const start = from.slice(0, 7) + '-01';
    const projectedPlans = new Map();
    const pendingByPurchase = new Map(card.purchases.map(purchase => [purchase.id, root.MF_SAFETY.outstanding(purchase)]));
    for (let index = 0; index < 600; index++) {
        const first = monthDate(start, index);
        if (first > to) break;
        for (const [type, day] of [['cut', dates.cutDay], ['card_payment', dates.payDay]]) {
            const lastDay = new Date(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0).getDate();
            const date = first.slice(0, 8) + String(Math.min(day, lastDay)).padStart(2, '0');
            const product = contractOn(w.contracts, card.id, date);
            let capital = 0, interest = 0, charges = 0;
            if (type === 'card_payment') {
                for (const purchase of card.purchases.filter(p => p.active && p.paid + index < p.terms)) {
                    const paidBefore = root.MF_SAFETY.allocated(purchase.amount, purchase.paid + index, purchase.terms);
                    const paidAfter = root.MF_SAFETY.allocated(purchase.amount, purchase.paid + index + 1, purchase.terms);
                    const individual = contractOn(w.contracts, purchase.id, date);
                    const rateContract = individual?.interestBasis === 'inherit' || !individual
                        ? (product?.interestBasis === 'effective' ? product : null)
                        : individual;
                    const pending = pendingByPurchase.get(purchase.id);
                    if (!pending) continue;
                    const terms = purchase.terms - purchase.paid - index;
                    const method = individual?.method || 'constant';
                    let allocated = Math.min(pending, paidAfter - paidBefore);
                    const manual=method==='manual'&&date>=individual.firstDue
                        ? individual.manualRows?.[purchase.paid+index-individual.paidTermsAtChange] : null;
                    if (manual) {
                        allocated=terms===1 ? pending : Math.min(pending,manual.capital);
                    } else if (Object.hasOwn(purchase,'principalPaid') || method !== 'constant') {
                        const key=JSON.stringify([individual?.id,rateContract?.id,method]);
                        let plan=projectedPlans.get(purchase.id);
                        if(!plan||plan.key!==key){
                            const simulation=simulate({principal:pending,terms,method:method==='manual'?'constant':method,
                                rate:rateContract?.interestBasis==='effective'?rateContract.rate:0,
                                unit:rateContract?.unit||'EM'});
                            plan={key,rows:simulation.rows,next:0};
                            projectedPlans.set(purchase.id,plan);
                        }
                        allocated=plan.rows[plan.next++].capital;
                    }
                    pendingByPurchase.set(purchase.id,pending-allocated);
                    capital += allocated;
                    interest += installmentInterest(w.contracts,purchase.id,date,manual?.interest ?? (method==='zero' ? 0 : contractInterest(rateContract,pending)));
                    charges += chargeForDate(individual, date, false);
                }
                if (product?.interestBasis !== 'effective') interest += product?.interest || 0;
                charges += chargeForDate(product, date);
                if (!capital && !interest && !charges) continue;
            }
            add({id:type+':'+card.id+':'+date,recordId:card.id,date,
                name:(type==='cut'?'Corte: ':'Pago tarjeta: ')+card.name,type:type==='cut'?'cut':'expense',
                capital,interest,charges,amount:capital+interest+charges,from:product?.accountId||null,
                estimated:true,module:'credit'});
        }
    }
}
for (const loan of book.debt.loans.filter(row => !row.closed)) {
    const versions = w.contracts.filter(contract => contract.kind!=='installment_interest' && contract.targetId === loan.id && contract.firstDue && contract.from <= to)
        .sort((a, b) => a.from.localeCompare(b.from));
    let active = 0;
    versions.forEach((version, index) => { if (version.from <= root.MF_SAFETY.today()) active = index; });
    let remaining = loan.principal;
    for (let index = active; index < versions.length && remaining > 0; index++) {
        const contract = versions[index];
        const paidAtChange = contract.paidTermsAtChange || 0;
        const paidSince = Math.max(0, loan.paidTerms - paidAtChange);
        const terms = Math.max(1, (contract.terms || loan.terms - paidAtChange) - paidSince);
        const firstDue = monthDate(contract.firstDue, paidSince);
        const plan = simulate({principal: remaining, terms, firstDue,
            rate: contract.interestBasis === 'effective' ? contract.rate : 0,
            unit: contract.unit || 'EM', interest: contract.interestBasis === 'effective' ? 0 : contract.interest || 0,
            method: contract.method==='manual'?'constant':contract.method||'constant'});
        for (const row of plan.rows) {
            if (versions[index + 1] && row.date >= versions[index + 1].from) break;
            const manual=contract.method==='manual' ? contract.manualRows?.[paidSince+row.installment-1] : null;
            if (!remaining) break;
            if (manual) {
                row.capital=row.installment===terms ? remaining : Math.min(remaining,manual.capital);
                row.interest=manual.interest;
            }
            remaining -= row.capital;
            row.interest=installmentInterest(w.contracts,loan.id,row.date,row.interest);
            const charges = chargeForDate(contract,row.date);
            add({id:'loan:'+loan.id+':'+row.date,recordId:loan.id,date:row.date,name:'Cuota: '+loan.name,
                type:'expense',capital:row.capital,interest:row.interest,charges,
                amount:row.capital+row.interest+charges,from:contract.accountId||null,estimated:true,module:'credit'});
        }
    }
}

return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));}
function forecast(book,events,{accountId='',includeEstimated=true}={}){const accounts=Object.values(book.bank.accounts).filter(a=>!a.hidden&&(!accountId||a.id===accountId)),ids=new Set(accounts.map(a=>a.id)),balances=Object.fromEntries(accounts.map(a=>[a.id,root.MF_BANK.balance(book.bank,a.id)]));let initial=Object.values(balances).reduce((n,v)=>n+v,0),balance=initial,minimum=initial,entries=0,exits=0;const rows=[];for(const e of events){if(e.type==='cut'||!includeEstimated&&e.estimated)continue;const out=ids.has(e.from)?e.amount:0,incoming=ids.has(e.to)?e.amount:0;if(!out&&!incoming)continue;if(out)balances[e.from]-=out;if(incoming)balances[e.to]+=incoming;const internal=out&&incoming&&!accountId;balance+=incoming-out;if(!internal){entries+=incoming;exits+=out;}minimum=Math.min(minimum,balance);rows.push({...e,incoming,out,balance,insufficient:out&&balances[e.from]<0,accountBalance:out?balances[e.from]:balances[e.to]});}return{initial,entries,exits,final:balance,minimum,rows,unassigned:events.filter(e=>e.type!=='cut'&&!e.from&&!e.to)};}
function search(book,modules,q,{audit=false}={}){const norm=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),term=norm(q).trim();if(!term)return[];const hidden=new Set(Object.values(book.bank.accounts).filter(a=>a.hidden).map(a=>a.id)),allowed=x=>audit||![x.id,x.from,x.to,x.accountId].some(id=>hidden.has(id)),w=workspace(book),groups={Cuentas:Object.values(book.bank.accounts),Movimientos:book.bank.events,Tarjetas:book.debt.cards,Préstamos:book.debt.loans,'Préstamos otorgados':w.receivables,Obligaciones:modules.reminders,Metas:modules.planning.goals,Categorías:modules.catalogs.categories,Beneficiarios:modules.catalogs.people};return Object.entries(groups).flatMap(([group,rows])=>(rows||[]).filter(allowed).filter(x=>norm([x.name,x.concept,x.person,x.category,x.amount].filter(v=>v!==undefined).join(' ')).includes(term)).map(x=>({group,id:x.id,label:x.name||x.concept||x.person,record:x})));}
root.MF_OPERATIONS={fresh,workspace,validate,appendOnly,pending,lend,collect,forgive,recoverableCapital,recoverClosedLoan,saveWorkspace,reconcile,simulate,monthDate,receivableFinancing,receivableSummary,calendar,forecast,search};if(typeof module==='object'&&module.exports)module.exports=root.MF_OPERATIONS;
})(typeof window!=='undefined'?window:globalThis);
