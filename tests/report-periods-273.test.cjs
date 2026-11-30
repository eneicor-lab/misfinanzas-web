const assert=require('node:assert/strict'),R=require('../web/report-periods.js');
assert.deepEqual(R.range({mode:'last30'},'2026-11-15'),{start:'2026-10-17',end:'2026-11-15',label:'Últimos 30 días'});
assert.equal(R.range({mode:'month',month:'2026-11'},'2026-11-15').end,'2026-11-30');assert.equal(R.range({mode:'month',month:'2024-02'},'2026-11-15').end,'2024-02-29');
assert.equal(R.range({mode:'quarter',year:2026,quarter:4},'2026-11-15').start,'2026-10-01');assert.equal(R.range({mode:'quarter',year:2026,quarter:4},'2026-11-15').end,'2026-12-31');
assert.equal(R.range({mode:'half',year:2026,half:2},'2026-11-15').start,'2026-07-01');assert.equal(R.range({mode:'year',year:2026},'2026-11-15').start,'2026-01-01');assert.equal(R.range({mode:'all'},'2026-11-15').start,null);
assert.throws(()=>R.range({mode:'custom',start:'2026-11-20',end:'2026-11-01'},'2026-11-15'));assert.throws(()=>R.range({mode:'month',month:'2026-13'},'2026-11-15'));
const e=[{date:'2026-10-17',from:'a'},{date:'2026-11-15',to:'a'},{date:'2026-10-16',from:'a'},{date:'2026-11-16',to:'a'},{date:'2026-11-10',from:'b'}];assert.equal(R.select(e,R.range({mode:'last30'},'2026-11-15'),'a').length,2);
console.log('PASS rolling30 vs calendar month, leap-year end, quarter, semester, year, all history, custom boundaries and account filtering');
