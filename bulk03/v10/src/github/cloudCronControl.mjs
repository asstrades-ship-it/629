const schedulesByTf={'5m':'2-59/5 * * * *','15m':'2,17,32,47 * * * *'};
export async function cloudCronControl(env,enabled,{fetchFn=fetch,tf='5m'}={}){
 const cron=schedulesByTf[tf];if(!cron)throw Error('INVALID_TF');
 if(typeof enabled!=='boolean')throw Error('INVALID_CRON_SETTING');
 if(enabled&&env.CLOUD_SCAN_READY!=='true')throw Error('SCANNER_NOT_READY');
 if(!env.CF_CRON_TOKEN)throw Error('CRON_TOKEN_REQUIRED');
 const url='https://api.cloudflare.com/client/v4/accounts/0be91e3375cc677d3efbb96d8f97d4a5/workers/scripts/delta-monitor-pro-v10/schedules';
 async function call(method,body){
  const r=await fetchFn(url,{method,headers:{Authorization:'Bearer '+env.CF_CRON_TOKEN,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error'});
  const data=await r.json();
  if(!r.ok||data.success!==true)throw Error('CRON_API_FAILED');
  return data.result;
 }
 const before=await call('GET');
 if(!Array.isArray(before?.schedules)||before.schedules.some(s=>!Object.values(schedulesByTf).includes(s.cron)))throw Error('UNMANAGED_CRON_PRESENT');
 await call('PUT',enabled?[{cron}]:[]);
 const after=await call('GET');
 if(!Array.isArray(after?.schedules)||after.schedules.length!==(enabled?1:0)||after.schedules.some(s=>s.cron!==cron))throw Error('CRON_READBACK_MISMATCH');
 return {configured:enabled,propagationPending:true};
}
