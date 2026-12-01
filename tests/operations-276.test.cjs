const fs=require('fs'),p=require('path'),vm=require('vm'),assert=require('assert/strict');const root=p.resolve(__dirname,'..'),old=fs.existsSync(p.join(root,'../MF_LIBERACION_20261127_G/project/web'))?p.resolve(root,'../MF_LIBERACION_20261127_G/project/web'):p.join(root,'web');for(const [file,base]of [['finance-safety.js',old],['schedule-engine.js',p.join(root,'web')],['domain.js',p.join(root,'web')],['unified-ledger.js',p.join(root,'web')],['operations.js',p.join(root,'web')]])vm.runInThisContext(fs.readFileSync(p.join(base,file),'utf8'),{filename:file});
const E=MF_UNIFIED_LEDGER.createEngine(MF_BANK,MF49_LEDGER,MF_SAFETY),O=MF_OPERATIONS,date=MF_SAFETY.today();let s=E.fresh(MF_BANK.createState([{id:'cash',name:'Origen',kind:'asset',opening:1000000},{id:'dest',name:'Destino',kind:'asset',opening:0}]));const lend={id:'loan',key:'loan',date,person:'Ejemplo ficticio',accountId:'cash',amount:900000,terms:3,firstDue:date,interest:10000};s=O.lend(s,lend,E,MF_BANK);assert.equal(MF_BANK.balance(s.bank,'cash'),100000);assert.equal(E.totals(s).expense,0);assert.equal(O.pending(O.workspace(s),'loan'),900000);assert.deepEqual(O.lend(s,lend,E,MF_BANK),s);assert.throws(()=>O.lend(s,{...lend,amount:900001},E,MF_BANK));
s=O.collect(s,{id:'pay',key:'pay',date,loanId:'loan',accountId:'dest',principal:200000,interest:10000},E,MF_BANK);assert.equal(MF_BANK.balance(s.bank,'dest'),210000);assert.equal(E.totals(s).income,10000);assert.equal(O.pending(O.workspace(s),'loan'),700000);s=O.forgive(s,{id:'loss',key:'loss',date,loanId:'loan',principal:700000,type:'loss',classification:'loss',category:'Ajustes patrimoniales / Cartera',reason:'Pérdida confirmada por titular ficticio'},E,MF_BANK);assert.equal(O.pending(O.workspace(s),'loan'),0);assert.equal(MF_BANK.balance(s.bank,'dest'),210000);assert.equal(E.totals(s).expense,700000);assert.equal(E.reportingEvents(s).find(e=>e.id==='loss:noncash').category,'Ajustes patrimoniales / Cartera');assert.throws(()=>O.collect(s,{id:'bad',key:'bad',date,loanId:'loan',accountId:'dest',principal:1,interest:0},E,MF_BANK));
const recovery={id:'recovery',key:'recovery',date,loanId:'loan',accountId:'dest',amount:90000,concept:'Recuperación de capital dado de baja'};
const recovered=O.recoverClosedLoan(s,recovery,E,MF_BANK);
assert.equal(MF_BANK.balance(recovered.bank,'dest'),300000);
assert.equal(O.pending(O.workspace(recovered),'loan'),0);
assert.equal(O.recoverableCapital(O.workspace(recovered),'loan'),610000);
assert.equal(E.totals(recovered).income,E.totals(s).income);
assert.equal(E.totals(recovered).expense,E.totals(s).expense);
assert.deepEqual(O.workspace(recovered).receivableEvents.slice(0,2),O.workspace(s).receivableEvents);
assert.deepEqual(O.recoverClosedLoan(recovered,recovery,E,MF_BANK),recovered);
assert.throws(()=>O.recoverClosedLoan(recovered,{...recovery,id:'overflow',key:'overflow',amount:610001},E,MF_BANK));
assert.throws(()=>O.recoverClosedLoan(recovered,{...recovery,id:'old',key:'old',date:'2020-01-01'},E,MF_BANK));
console.log('PASS closed loan recovery adds cash, keeps the original loss, remains closed, avoids ordinary income, and rejects excess or pre-closure payment');
const closedSummary=O.receivableSummary(O.workspace(recovered),O.workspace(recovered).receivables[0],date);
assert.equal(closedSummary.pending,0);
assert.equal(closedSummary.received,200000);
assert.equal(closedSummary.losses,700000);
assert.equal(closedSummary.recovery,90000);
const pastBook=E.fresh(MF_BANK.createState([{id:'cash',name:'Origen',kind:'asset',opening:1000000}]));
const overdueBook=O.lend(pastBook,{...lend,date:'2020-01-01',firstDue:'2020-01-02'},E,MF_BANK);
const overdueWorkspace=O.workspace(overdueBook);
const aging=O.receivableSummary(overdueWorkspace,overdueWorkspace.receivables[0],'2020-02-02');
assert.equal(aging.overdue,300000);
assert.equal(aging.overdueDays,31);
console.log('PASS receivable portfolio distinguishes overdue age, ordinary receipts, write-offs and recoveries');
const weekly=O.lend(pastBook,{...lend,date:'2020-01-01',firstDue:'2020-01-02',
 frequency:'weekly',personId:'person-registered',notificationsEnabled:false},E,MF_BANK);
const weeklyRows=O.calendar({book:weekly,reminders:[],preferences:{},from:'2020-01-01',to:'2020-01-31'});
assert.deepEqual(weeklyRows.map(row=>row.date),['2020-01-02','2020-01-09','2020-01-16']);
assert(weeklyRows.every(row=>row.notificationsPaused));
assert.equal(O.workspace(weekly).receivables[0].personId,'person-registered');
assert.equal(O.pending(O.workspace(weekly),'loan'),900000);
console.log('PASS receivable cadence, catalog identifier and paused delivery preserve schedule and money');
const before=structuredClone(s);s=O.reconcile(s,{id:'rec',key:'rec',date,targetId:'cash',actual:95000,kind:'difference',apply:true,reason:'Diferencia real revisada y justificada'},E,MF_BANK);assert.equal(MF_BANK.balance(s.bank,'cash'),95000);assert.equal(E.totals(s).expense,E.totals(before).expense);assert.equal(O.workspace(s).reconciliations[0].difference,-5000);assert.throws(()=>O.saveWorkspace(s,O.fresh(),E));
s=E.addLoan(s,{id:'borrowed',name:'Recibido',original:300000,principal:300000,terms:3,paidTerms:0});s=E.postDebt(s,{id:'agreement',key:'agreement',date,kind:'loan_restructure',loanId:'borrowed',amount:50000,targetPrincipal:250000,confirmed:true,reason:'Acuerdo real sin salida ficticia de efectivo'}).state;assert.equal(s.debt.loans[0].principal,250000);assert.equal(MF_BANK.balance(s.bank,'cash'),95000);E.check(s);
const sim=O.simulate({principal:100001,terms:3,interest:0,insurance:0,management:0});assert.equal(sim.total,100001);assert.equal(sim.rows.reduce((n,x)=>n+x.capital,0),100001);assert.equal(O.monthDate('2028-01-31',1),'2028-02-29');
const annualEquivalent=(1.01**12-1)*100;
const plan=O.simulate({principal:100001,terms:3,method:'fixed',rate:1,firstDue:'2028-01-31'});
const annual=O.simulate({principal:100001,terms:3,method:'fixed',rate:annualEquivalent,unit:'EA',firstDue:'2028-01-31'});
assert.deepEqual(annual.rows,plan.rows);
assert.equal(plan.rows[0].total,plan.rows[1].total);
assert.equal(plan.rows.at(-1).remaining,0);
assert.equal(plan.rows[1].date,'2028-02-29');
assert.equal(plan.rows.reduce((sum,row)=>sum+row.capital,0),100001);
assert.equal(O.simulate({principal:120,terms:2,interest:5,method:'zero'}).total,120);
const manualPlan=O.simulate({principal:120,terms:2,method:'manual',manual:'40, 5\n80, 2',other:3});
assert.equal(manualPlan.total,133);
assert.equal(manualPlan.rows.at(-1).remaining,0);
assert.throws(()=>O.simulate({principal:120,terms:2,method:'manual',manual:'40, 5\n79,2'}),/exactamente/);
assert.throws(()=>O.simulate({principal:120,terms:2,rate:'tasa inválida'}),/tasa efectiva/);
console.log('PASS financial simulation: EA/EM equivalence, fixed payment, zero interest, dated installments, manual plan and rejected undersum');
const forecast=O.forecast(s,[{id:'a',date,type:'transfer',amount:50000,from:'cash',to:'dest'},{id:'b',date,type:'expense',amount:1000000,from:'cash',estimated:true}]);assert.equal(forecast.entries,0);assert.equal(forecast.exits,1000000);assert(forecast.rows[1].insufficient);assert.equal(O.forecast(s,[{id:'a',date,type:'transfer',amount:50000,from:'cash',to:'dest'}]).initial,O.forecast(s,[{id:'a',date,type:'transfer',amount:50000,from:'cash',to:'dest'}]).final);console.log('PASS receivable principal vs income, partial collection, loss without cash, idempotency, justified reconciliation, loan agreement, exact installments and consolidated-transfer projection');


let scheduled=E.fresh(MF_BANK.createState([{id:'scheduled-cash',name:'Cuenta ficticia de cuotas',kind:'asset',opening:200000}]));scheduled=E.addLoan(scheduled,{id:'scheduled-loan',name:'Contrato ficticio',original:100000,principal:100000,terms:2,paidTerms:0});let sw=O.workspace(scheduled);sw.contracts.push({id:'contract-proof',targetId:'scheduled-loan',from:date,firstDue:date,terms:2,paidTermsAtChange:0,accountId:'scheduled-cash',interest:1000});scheduled=O.saveWorkspace(scheduled,sw,E);scheduled=E.postDebt(scheduled,{id:'scheduled-payment',key:'scheduled-payment',date,kind:'loan_payment',loanId:'scheduled-loan',accountId:'scheduled-cash',capital:50000,interest:1000,fees:0,amount:51000,paidTerms:1,confirmed:true,reason:'Pago real ficticio de primera cuota'}).state;const future=O.calendar({book:scheduled,reminders:[],preferences:{},from:date,to:O.monthDate(date,3)}).filter(e=>e.recordId==='scheduled-loan');assert.equal(future.length,1);assert.equal(future[0].amount,51000);assert.equal(future[0].date,O.monthDate(date,1));assert.throws(()=>O.saveWorkspace(scheduled,{...O.workspace(scheduled),contracts:[]},E));console.log('PASS future loan schedule excludes paid installments and preserves immutable dated contracts');
let cards=E.addCard(pastBook,{id:'card',name:'Tarjeta sintética',limit:100000});
for(const [purchaseId,amount] of [['a',12000],['b',6000]])
 cards=E.postDebt(cards,{id:'purchase:'+purchaseId,key:'purchase:'+purchaseId,kind:'card_purchase',cardId:'card',
  purchaseId,name:'Compra ficticia '+purchaseId,amount,terms:3,paid:0,date}).state;
const cardTerms=O.workspace(cards);
cardTerms.contracts.push(
 {id:'card-terms',targetId:'card',from:'2030-01-01',firstDue:'2030-01-01',interestBasis:'effective',rate:1,unit:'EM',management:700,chargeInterval:2},
 {id:'purchase-terms',targetId:'b',from:'2030-01-01',firstDue:'2030-01-01',interestBasis:'effective',rate:0,unit:'EM',management:500},
);
cards=O.saveWorkspace(cards,cardTerms,E);
const cardForecast=O.calendar({book:cards,reminders:[],preferences:{creditDates:{card:{cutDay:6,payDay:15}}},
 from:'2030-01-01',to:'2030-03-31'}).filter(row=>row.id.startsWith('card_payment:'));
assert.deepEqual(cardForecast.map(row=>row.amount),[6820,6080,6740]);
assert.deepEqual(cardForecast.map(row=>[row.capital,row.interest,row.charges]),[[6000,120,700],[6000,80,0],[6000,40,700]]);
console.log('PASS card default rate, particular zero rate and bimonthly product fee charged once across two purchases');
const partial={id:'card-actual',key:'card-actual',kind:'card_payment',cardId:'card',accountId:'cash',date,
 capital:1500,interest:120,fees:30,amount:1650,confirmed:true,
 allocations:[{purchaseId:'a',capital:1500,paidTerms:0,actualPrincipal:true}]};
const cardPaid=E.postDebt(cards,partial).state;
assert.equal(MF49_LEDGER.cardBalance(cardPaid.debt.cards[0]),16500);
assert.equal(MF_BANK.balance(cards.bank,'cash')-MF_BANK.balance(cardPaid.bank,'cash'),1650);
assert.deepEqual(E.postDebt(cardPaid,partial).state,cardPaid);
assert.throws(()=>E.postDebt(cards,{...partial,id:'overpay',key:'overpay',capital:13000,amount:13150,
 allocations:[{purchaseId:'a',capital:13000,paidTerms:1,actualPrincipal:true}]}));
console.log('PASS actual card principal, partial payment, cash and duplicate/rejected payment integrity');
const manualTerms=O.workspace(cardPaid);
manualTerms.contracts.push({id:'manual-a',targetId:'a',from:'2030-01-01',firstDue:'2030-01-01',method:'manual',
 paidTermsAtChange:0,manualRows:[{capital:2000,interest:99},{capital:3500,interest:45},{capital:5000,interest:0}]});
const manualBook=O.saveWorkspace(cardPaid,manualTerms,E);
const manualCard=O.calendar({book:manualBook,reminders:[],preferences:{creditDates:{card:{cutDay:6,payDay:15}}},
 from:'2030-01-01',to:'2030-03-31'}).filter(row=>row.id.startsWith('card_payment:'));
assert.deepEqual(manualCard.map(row=>[row.capital,row.interest]),[[4000,99],[5500,45],[7000,0]]);
assert.equal(manualCard.reduce((total,row)=>total+row.capital,0),16500);
console.log('PASS manual purchase plan after partial collection, actual principal remains the sum of future capital');
const adjustments=O.workspace(manualBook);
adjustments.contracts.push({id:'adjust-installment',kind:'installment_interest',targetId:'a',dueDate:'2030-02-15',interest:125});
const adjustedBook=O.saveWorkspace(manualBook,adjustments,E);
const adjusted=O.calendar({book:adjustedBook,reminders:[],preferences:{creditDates:{card:{cutDay:6,payDay:15}}},
 from:'2030-01-01',to:'2030-03-31'}).filter(row=>row.id.startsWith('card_payment:'));
assert.deepEqual(adjusted.map(row=>[row.capital,row.interest]),[[4000,99],[5500,125],[7000,0]]);
assert.equal(MF49_LEDGER.cardBalance(adjustedBook.debt.cards[0]),16500);
console.log('PASS installment adjustment applies only on the selected due date and preserves debt');
const granted=O.lend(pastBook,{...lend,date:'2020-01-01',firstDue:'2020-01-02',
 frequency:'weekly',method:'manual',manual:'100000, 700\n200000, 400\n600000, 0'},E,MF_BANK);
const collected=O.collect(granted,{id:'manual-collection',key:'manual-collection',date:'2020-01-02',
 dueDate:'2020-01-02',loanId:'loan',accountId:'cash',principal:20000,interest:600},E,MF_BANK);
const receivableRows=O.calendar({book:collected,reminders:[],preferences:{},from:'2020-01-01',to:'2020-01-31'});
assert.deepEqual(receivableRows.map(row=>[row.date,row.capital,row.interest]),
 [['2020-01-02',80000,100],['2020-01-09',200000,400],['2020-01-16',600000,0]]);
assert.equal(O.pending(O.workspace(collected),'loan'),880000);
console.log('PASS granted manual weekly plan, apportioned actual receipt and remaining interest');
const fixedTerms=O.workspace(cardPaid);
fixedTerms.contracts.push({id:'fixed-a',targetId:'a',from:'2030-01-01',firstDue:'2030-01-01',
 method:'fixed',interestBasis:'effective',rate:1,unit:'EM'});
const fixedBook=O.saveWorkspace(cardPaid,fixedTerms,E);
const fixedCalendar=O.calendar({book:fixedBook,reminders:[],preferences:{creditDates:{card:{cutDay:6,payDay:15}}},
 from:'2030-01-01',to:'2030-03-31'}).filter(row=>row.id.startsWith('card_payment:'));
const standalone=O.simulate({principal:10500,terms:3,method:'fixed',rate:1}).rows;
assert.deepEqual(fixedCalendar.map(row=>[row.capital-2000,row.interest]),
 standalone.map(row=>[row.capital,row.interest]));
console.log('PASS fixed card installments retain the original rounding schedule after a partial payment');
if(process.env.OPS_SNAPSHOT){
 const cardOnBook=E.addCard(s,{id:'card',name:'Tarjeta sintética',limit:100000});
 const seeded=E.postDebt(cardOnBook,{id:'purchase:a',key:'purchase:a',kind:'card_purchase',cardId:'card',
  purchaseId:'a',name:'Compra sintética',amount:12000,terms:3,paid:0,date}).state;
 fs.writeFileSync(process.env.OPS_SNAPSHOT,JSON.stringify(E.postDebt(seeded,partial).state));
}
