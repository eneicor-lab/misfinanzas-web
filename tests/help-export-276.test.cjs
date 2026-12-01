const assert=require('assert/strict'),fs=require('fs');const H=require('../web/help-content.js'),X=require('../web/financial-export.js');assert.deepEqual(H.coverage().missing,[]);assert(H.search('Coomeva').some(t=>t.req.includes('FIN-01')));assert(H.search('huella').length);assert(H.search('contraseña vigente').length);const csv=X.csv([['Texto','Número'],['=SUM(A1:A2)',-123],['+COMMAND',100],['Nombre;"prueba"',0]]);assert(csv.includes("'=SUM"));assert(csv.includes('"-123"'));const zip=X.xlsx([{name:'Prueba',rows:[['Fecha','Importe','Concepto'],['2026-11-30',123,'=SUM(A1:A2)']]}]);assert.equal(Buffer.from(zip).subarray(0,2).toString(),'PK');const plain=Buffer.from(zip).toString();assert(plain.includes('t="inlineStr"'));assert(plain.includes('<v>123</v>'));assert(!plain.includes('<f>'));if(process.env.RUNNER_TEMP)fs.writeFileSync(process.env.RUNNER_TEMP+'/financial-export.xlsx',zip);console.log('PASS help coverage/local search/single structured source and actual OOXML ZIP/numeric cells/formula-safe CSV');
assert.equal(H.version,require('../package.json').version);
assert.equal(new Set(H.topics.map(topic=>topic.id)).size,H.topics.length);
for(const topic of H.topics){
  assert(topic.req.length&&topic.steps.length&&topic.example.trim()&&topic.faq.length,topic.id);
  for(const [question,answer] of topic.faq)assert(question.trim()&&answer.trim(),topic.id);
}
assert(H.topics.some(topic=>topic.req.includes('AYU-15')));
console.log('PASS versioned help has procedures, examples, questions and traceable requirements');
