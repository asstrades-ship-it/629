// Bounded integration test only. No public fetch handler, production D1 or delivery inputs.
const interval=300000;
const endpoint='https://api.github.com/repos/asstrades-ship-it/629/actions/workflows/v10-background-scheduler.yml/dispatches';
export async function tick(event,env,{now=Date.now,post=fetch}={}){
 const t=event.scheduledTime, first=Number(env.CI_FIRST_SLOT);
 const slot=Math.floor(t/interval)*interval;
 if(event.cron!=='2-59/5 * * * *'||!Number.isSafeInteger(t)||t-slot!==120000||
    !Number.isSafeInteger(first)||first%interval||slot<first||slot>first+interval*2||
    now()<t||now()>=slot+interval)return 'STALE_OR_OUTSIDE_TEST';
 if(!env.CI_DISPATCH_TOKEN||!env.CI_ONLY_DB||env.CONTROL_DB)return 'UNAUTHORIZED';
 // Isolated test DB only. Never retry an ambiguous dispatch or backfill a stale entry.
 const result=await env.CI_ONLY_DB.prepare('INSERT OR IGNORE INTO ci_slots(slot) VALUES (?)').bind(slot).run();
 if(!result.success||result.meta?.changes!==1)return 'UNCLAIMED';
 if(now()>=slot+interval)return 'EXPIRED';
 const inputs={validation_slot:String(slot),confirm_telegram_test:false,confirm_push_test:false};
 try{
  const response=await post(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+env.CI_DISPATCH_TOKEN,'Content-Type':'application/json','User-Agent':'629-isolated-ci',Accept:'application/vnd.github+json'},
   body:JSON.stringify({ref:'bulk-update-01',inputs})});
  return response.status===204||response.status===200?'ACCEPTED':'REJECTED';
 }catch{return 'UNKNOWN'}
}
export default {async scheduled(event,env){
 const outcome=await tick(event,env);
 if(outcome!=='ACCEPTED')throw Error(outcome);
}};
