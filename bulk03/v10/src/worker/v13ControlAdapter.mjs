import {loadCompletedCandles} from '../github/combinedPreview.mjs';
import {backgroundControlApi} from '../github/backgroundControlApi.mjs';
import {cloudScheduled} from '../github/cloudScheduled.mjs';
const paths=new Set(['/background/settings','/background/claim','/background/notifications','/background/device-session','/background/cron','/background/readiness']);
const origin='https://asstrades-ship-it.github.io';
export function withV13Controls(existing){
 return {...existing,async fetch(request,env,ctx){
  if(new URL(request.url).pathname==='/background/connectivity'){
   const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
   if(request.method!=='POST')return reply({ok:false},405);
   if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return reply({ok:false},401);
   const tf=new URL(request.url).searchParams.get('tf')||'5m';
   if(!['5m','15m'].includes(tf))return reply({ok:false},400);
   try{const rows=await loadCompletedCandles(tf);return reply({ok:true,account:'ASSTRADES',market:'BTCUSD',tf,count:rows.length,lastOpen:rows.at(-1).ts,diagnosticOnly:true});}
   catch(e){const reason=/^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY)$/.test(e.message)?e.message:'FETCH_FAILED';return reply({ok:false,tf,reason,diagnosticOnly:true},503);}
  }
  if(!paths.has(new URL(request.url).pathname))return existing.fetch(request,env,ctx);
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Cache-Control':'no-store','Vary':'Origin'};
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  const r=await backgroundControlApi(request,env);
  const h=new Headers(r.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);
  return new Response(r.body,{status:r.status,headers:h});
 },async scheduled(event,env,ctx){
  if(env.CLOUD_SCAN_READY!=='true'||env.CLOUD_DELIVERY_READY!=='true'||env.CLOUD_CRON_READY!=='true')return;
  return cloudScheduled(event,env,ctx);
 }};
}
