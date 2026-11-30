(function(root){'use strict';
function coverage(accounts,balances,rows){const remaining={...balances},out=[];for(const row of [...rows].sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id))){const id=row.r.accountId;if(!accounts[id]){out.push({...row,accountId:null,missing:null,remaining:null});continue;}const needed=Math.max(0,row.total-row.paid),before=remaining[id]||0;remaining[id]=before-needed;out.push({...row,accountId:id,missing:Math.max(0,needed-Math.max(0,before)),remaining:remaining[id]});}return out;}
root.MF_ACCOUNT_COVERAGE={coverage};if(typeof module==='object'&&module.exports)module.exports=root.MF_ACCOUNT_COVERAGE;
})(typeof window!=='undefined'?window:globalThis);
