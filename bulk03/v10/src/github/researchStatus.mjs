export function researchStatus(result,now=Date.now()){
 const ok=result?.ok===true&&result?.scanned===true&&result?.account==='ASSTRADES'&&result?.researchOnly===true&&result?.liveTelegramDispatched===false;
 return {account:'ASSTRADES',source:'GITHUB',status:ok?'SCAN_OK':'WAIT_DATA',checkedAt:new Date(now).toISOString(),researchOnly:true,telegram:false,autoOrders:false,eventCount:ok&&Array.isArray(result.events)?result.events.length:0,results:ok?result.results.map(({market,tf,ok})=>({market,tf,ok})):[]};
}
