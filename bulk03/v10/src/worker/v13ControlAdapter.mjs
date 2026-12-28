import {dispatchHybrid,hybridApi,hybridEnabled} from '../github/hybridDispatch.mjs';
import {snapshotApi} from '../github/snapshotApi.mjs';
import {deliveryApi} from '../github/deliveryApi.mjs';
import {MARKETS} from '../core/constants.mjs';
import {sendReports,sendCurrentStatus} from "../github/manualReports.mjs";
import {cloudTransport} from "../github/cloudTransport.mjs";
import {createDeliverySenders} from "../github/deliverySenders.mjs";
import {loadCompletedCandles} from '../github/combinedPreview.mjs';
import {backgroundControlApi} from '../github/backgroundControlApi.mjs';
import {cloudScheduled} from '../github/cloudScheduled.mjs';
import {backgroundStore} from '../github/backgroundStore.mjs';
const paths=new Set(['/background/monitor','/background/settings','/background/claim','/background/notifications','/background/device-session','/background/controls','/background/lock','/background/cron','/background/readiness']);
const origin='https://asstrades-ship-it.github.io';
// The persisted owner, not the presence of a hybrid binding, determines
// which scanner may run. Never silently change provider or bypass its claim.
export async function scheduledProvider629(event,env,ctx,{
 dispatch=dispatchHybrid,cloud=cloudScheduled,read=()=>backgroundStore(env.CONTROL_DB).read()
}={}){
 if(hybridEnabled(env)){
  let settings;
  try{settings=await read();}catch{return {scanned:false,reason:'CONTROL_UNAVAILABLE',autoOrders:false};}
  if(settings?.mode==='GITHUB_ACTIVE')return dispatch(event,env,ctx);
  if(settings?.mode!=='CLOUD_ACTIVE')return {scanned:false,reason:'INACTIVE',autoOrders:false};
 }
 if(env.CLOUD_SCAN_READY!=='true'||env.CLOUD_DELIVERY_READY!=='true'||env.CLOUD_CRON_READY!=='true')return;
 return cloud(event,env,ctx);
}
export function withV13Controls(existing){
 return {...existing,async fetch(request,env,ctx){
  const path=new URL(request.url).pathname;
  if(path==='/background/hybrid')return hybridApi(request,env);
  if(hybridEnabled(env)){
   if(path==='/background/claim')return Response.json({ok:false,error:'HYBRID_CLAIM_REQUIRED'},{status:409});
   if(path==='/background/snapshot')return snapshotApi(request,env);
   if(path.startsWith('/background/delivery/'))return deliveryApi(request,env);
   if(path==='/background/current-status'&&request.method!=='OPTIONS'){
    const headers={'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store'};
    if(request.method!=='POST'||typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return Response.json({ok:false},{status:401,headers});
    // When the user selects the Cloudflare owner, run its own test path;
    // hybrid dispatch is only appropriate for the GitHub owner.
    let mode;
    try{mode=(await backgroundStore(env.CONTROL_DB).read()).mode;}catch{return Response.json({ok:false,error:'CONTROL_UNAVAILABLE'},{status:503,headers});}
    if(mode==='CLOUD_ACTIVE')return sendCurrentStatus(request,env,headers);
    const result=await dispatchHybrid({scheduledTime:Date.now()},env,ctx,{manualTest:true});
    return Response.json({ok:result.dispatched,queued:result.dispatched,error:result.dispatched?undefined:result.reason,dispatchStatus:result.status??null,diagnostic:result.diagnostic??null},{status:result.dispatched?202:503,headers});
   }
   if(['/background/telegram-report','/background/connectivity'].includes(path)&&request.method!=='OPTIONS')return Response.json({ok:false,error:'HYBRID_RUNNER_REQUIRED'},{status:503,headers:{'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store'}});
  }
    if (["/background/telegram-test","/background/telegram-report","/background/current-status"].includes(new URL(request.url).pathname)) { const headers={"Access-Control-Allow-Origin":"https://asstrades-ship-it.github.io","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type","Cache-Control":"no-store"}; if(request.method==="OPTIONS")return new Response(null,{status:204,headers}); if(request.method!=="POST"||typeof env.CONTROL_TOKEN!=="string"||env.CONTROL_TOKEN.length<32||request.headers.get("Authorization")!=="Bearer "+env.CONTROL_TOKEN)return Response.json({ok:false},{status:401,headers}); if(new URL(request.url).pathname==="/background/current-status")return sendCurrentStatus(request,env,headers); if(new URL(request.url).pathname==="/background/telegram-report")return sendReports(request,env,headers); try {const transport=await cloudTransport(env,{telegram:true,mobile:false});const sender=createDeliverySenders(transport).telegram;if(!sender)throw Error("NOT_CONFIGURED");await sender({channel:"telegram",id:"ASSTRADES-V10:BTCUSD:manual-test",messages:["RESEARCH TEST — NOT A LIVE SIGNAL\nASSTRADES common server sender test. No order placed."]});return Response.json({ok:true,account:"ASSTRADES"},{headers});}catch(e){return Response.json({ok:false,account:"ASSTRADES",reason:e?.name==="TypeError"?"NETWORK_TYPE_ERROR":e?.name==="TimeoutError"?"TIMEOUT":"DELIVERY_FAILED"},{status:503,headers});}}
  if(new URL(request.url).pathname==='/background/connectivity'){
   const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
   if(request.method!=='POST')return reply({ok:false},405);
   if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return reply({ok:false},401);
   const tf=new URL(request.url).searchParams.get('tf')||'5m';
   if(!['5m','15m'].includes(tf))return reply({ok:false},400);
   const market=new URL(request.url).searchParams.get('market')??'BTCUSD';
      if(!MARKETS.includes(market))return reply({ok:false},400);
      try{const rows=await loadCompletedCandles(tf,{market});return reply({ok:true,account:'ASSTRADES',market,tf,count:rows.length,lastOpen:rows.at(-1).ts,diagnosticOnly:true});}
   catch(e){const reason=/^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY)$/.test(e.message)?e.message:'FETCH_FAILED';return reply({ok:false,tf,reason,diagnosticOnly:true},503);}
  }
  if(!paths.has(new URL(request.url).pathname))return existing.fetch(request,env,ctx);
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Cache-Control':'no-store','Vary':'Origin'};
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  const r=await backgroundControlApi(request,env);
  const h=new Headers(r.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);
  return new Response(r.body,{status:r.status,headers:h});
 },async scheduled(event,env,ctx){
  return scheduledProvider629(event,env,ctx);
 }};
}
