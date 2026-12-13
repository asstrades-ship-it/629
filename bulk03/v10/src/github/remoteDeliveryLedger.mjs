export function remoteDeliveryLedger({baseUrl,token,fetchFn=fetch}){
 const base=new URL(baseUrl);
 if(base.origin!=='https://delta-monitor-pro-v10.asstrades.workers.dev'||base.username||base.password||typeof token!=='string'||token.length<32)throw Error('INVALID_CONTROL_CONFIG');
 async function call(action,event,extra){
 const r=await fetchFn(new URL('/background/delivery/'+action,base),{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({id:event.id,channel:event.channel,...extra}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('LEDGER_HTTP_'+r.status);
 const d=await r.json();if(d.ok!==true)throw Error('LEDGER_REJECTED');return d;
 }
 return {async claim(event,tf){return (await call('claim',event,{tf})).claimed===true;},async finish(event,success){return (await call('finish',event,{success})).finished===true;}};
}
