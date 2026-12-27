import {backgroundStore} from './backgroundStore.mjs';

const interval=300000;
const repository='asstrades-ship-it/629';
export const hybridSlot=now=>Math.floor(now/interval)*interval;
export const hybridEnabled=env=>env.HYBRID_FREE_MODE==='true';
const configured=env=>hybridEnabled(env)&&typeof env.GITHUB_DISPATCH_TOKEN==='string'&&env.GITHUB_DISPATCH_TOKEN.length>=32&&typeof env.CONTROL_TOKEN==='string'&&env.CONTROL_TOKEN.length>=32&&!!env.CONTROL_DB;
const safe=s=>s?.account==='ASSTRADES'&&s.mode==='GITHUB_ACTIVE'&&s.researchOnly===true&&s.autoOrders===false&&s.liveDelivery===false&&['5m','15m'].includes(s.tf);

// Fixed diagnostic labels only: never log request/response bodies, credentials or exceptions.
function classifyDispatch(status){
 if(status>=200&&status<300)return 'ACCEPTED';
 if(status===401)return 'AUTHENTICATION_REJECTED';
 if(status===403)return 'PERMISSION_OR_POLICY_REJECTED';
 if(status===404)return 'REPOSITORY_OR_WORKFLOW_UNAVAILABLE';
 if(status===422)return 'INVALID_DISPATCH_INPUT';
 if(status===429)return 'RATE_LIMITED';
 if(status>=500&&status<600)return 'GITHUB_UPSTREAM_ERROR';
 return 'HTTP_REJECTED';
}
function publishDiagnostic(logFn,slot,manualTest,result){
 // Logging must never affect dispatch success or permit a retry.
 try{logFn(JSON.stringify({event:'629_HYBRID_DISPATCH',slot,manualTest:!!manualTest,
  dispatched:result.dispatched,status:result.status??null,reason:result.reason,diagnostic:result.diagnostic,autoOrders:false}));}catch{}
 return result;
}

// No history requests, indicator computations, image encoding or Telegram on this cron.
export async function dispatchHybrid(event,env,ctx,{fetchFn=fetch,now=Date.now(),manualTest=false,logFn=message=>console.info(message)}={}){
 const task=(async()=>{
  if(!configured(env))return {dispatched:false,reason:'HYBRID_NOT_CONFIGURED'};
  const store=backgroundStore(env.CONTROL_DB);
  if(!safe(await store.read()))return {dispatched:false,reason:'INACTIVE'};
  const slot=hybridSlot(event?.scheduledTime??now);
  if(slot!==hybridSlot(now))return {dispatched:false,reason:'STALE_SLOT'};
  if(!await store.claimEvent('629:hybrid:'+(manualTest?'test-dispatch:':'dispatch:')+slot,now))return {dispatched:false,reason:'DUPLICATE'};
  try{
   const r=await fetchFn('https://api.github.com/repos/'+repository+'/actions/workflows/v10-background-scheduler.yml/dispatches',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+env.GITHUB_DISPATCH_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json','User-Agent':'ASSTRADES-629','X-GitHub-Api-Version':'2022-11-28'},
    body:JSON.stringify({ref:'main',inputs:manualTest?{confirm_telegram_test:'true'}:{hybrid_slot:String(slot)}})});
   return publishDiagnostic(logFn,slot,manualTest,{dispatched:r.ok,status:r.status,reason:r.ok?'ACCEPTED':'DISPATCH_REJECTED',diagnostic:classifyDispatch(r.status)});
  }catch(e){return publishDiagnostic(logFn,slot,manualTest,{dispatched:false,reason:'DISPATCH_NETWORK_FAILURE',diagnostic:e?.name==='TimeoutError'||e?.name==='AbortError'?'TIMEOUT_OR_ABORT':'NETWORK_OR_FETCH_ERROR'});}
 })();
 ctx?.waitUntil?.(task);
 return task;
}

// Authenticated readiness and atomic five-minute claim. The existing D1 event
// primary key enforces at-most-one scan, including simultaneous backup triggers.
export async function hybridApi(request,env,{now=Date.now()}={}){
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
 if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return reply({ok:false},401);
 if(!configured(env))return reply({ok:true,ready:false,autoOrders:false});
 const store=backgroundStore(env.CONTROL_DB);
 const settings=await store.read();
 if(request.method==='GET')return reply({ok:true,ready:true,settings,autoOrders:false});
 if(request.method!=='POST')return reply({ok:false},405);
 let slot,testRun;try{const raw=await request.text();if(raw.length>256)return reply({ok:false},413);({slot,testRun}=JSON.parse(raw));}catch{return reply({ok:false},400);}
 if(testRun!==undefined){if(typeof testRun!=='string'||!/^\d{1,20}$/.test(testRun)||!safe(settings))return reply({ok:true,claimed:false,autoOrders:false});const claimed=await store.claimEvent('629:hybrid:manual-test:'+testRun,now);return reply({ok:true,claimed,settings,autoOrders:false});}
 if(!Number.isSafeInteger(slot)||slot!==hybridSlot(now)||!safe(settings))return reply({ok:true,claimed:false,autoOrders:false});
 const claimed=await store.claimEvent('629:hybrid:scan:'+slot,now);
 return reply({ok:true,claimed,settings,autoOrders:false});
}
