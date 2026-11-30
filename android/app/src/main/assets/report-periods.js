(function(root){'use strict';
const iso=d=>d.toISOString().slice(0,10),date=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))throw Error('Fecha inválida');const d=new Date(s+'T12:00:00Z');if(iso(d)!==s)throw Error('Fecha inválida');return d;};
function range(p,today){const now=date(today),year=Number(p.year||today.slice(0,4));if(!Number.isInteger(year)||year<1900||year>2200)throw Error('Año inválido');let start,end,label;
 if(p.mode==='all')return {start:null,end:null,label:'Todo el historial'};
 if(p.mode==='last30'){end=today;now.setUTCDate(now.getUTCDate()-29);start=iso(now);label='Últimos 30 días';}
 else if(p.mode==='month'){if(!/^\d{4}-\d{2}$/.test(p.month||''))throw Error('Indica el mes calendario');const d=date(p.month+'-01');start=iso(d);end=iso(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0,12)));label='Mes calendario '+p.month;}
 else if(['quarter','half','year'].includes(p.mode)){const count=p.mode==='quarter'?3:p.mode==='half'?6:12,part=p.mode==='quarter'?Number(p.quarter):p.mode==='half'?Number(p.half):1;if(!Number.isInteger(part)||part<1||part>12/count)throw Error('Período inválido');const m=(part-1)*count;start=iso(new Date(Date.UTC(year,m,1,12)));end=iso(new Date(Date.UTC(year,m+count,0,12)));label=(p.mode==='quarter'?'Trimestre '+part:p.mode==='half'?'Semestre '+part:'Año')+' · '+year;}
 else if(p.mode==='custom'){start=iso(date(p.start));end=iso(date(p.end));if(start>end)throw Error('La fecha inicial supera la final');label='Período personalizado';}
 else throw Error('Selecciona un período');return {start,end,label};
}
function select(events,period,account=''){return events.filter(e=>(!period.start||e.date>=period.start)&&(!period.end||e.date<=period.end)&&(!account||e.from===account||e.to===account||e.accountId===account));}
const api={range,select};root.MF_REPORT_PERIODS=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
