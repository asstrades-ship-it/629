import {backgroundControlApi} from '../github/backgroundControlApi.mjs';
import {cloudScheduled} from '../github/cloudScheduled.mjs';
const paths=new Set(['/background/settings','/background/claim','/background/notifications','/background/device-session','/background/cron','/background/readiness']);
const origin='https://asstrades-ship-it.github.io';
export function withV13Controls(existing){
 return {...existing,async fetch(request,env,ctx){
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
