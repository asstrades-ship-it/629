import {deviceAuthorization} from "../github/deviceAuthorization.mjs";
import {sendReports,sendCurrentStatus} from "../github/manualReports.mjs";
import {cloudTransport} from "../github/cloudTransport.mjs";
import {createDeliverySenders} from "../github/deliverySenders.mjs";
import {loadCompletedCandles} from '../github/combinedPreview.mjs';
import {backgroundControlApi} from '../github/backgroundControlApi.mjs';
import {cloudScheduled} from '../github/cloudScheduled.mjs';
const paths=new Set(['/background/monitor','/background/settings','/background/claim','/background/notifications','/background/device-session','/background/controls','/background/lock','/background/cron','/background/readiness']);
const origin='https://asstrades-ship-it.github.io';
export function withV13Controls(existing){
 return {...existing,async fetch(request,env,ctx){
    if (new URL(request.url).pathname === "/background/mobile-test") {
      const headers = {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type","Cache-Control":"no-store"};
      const reply=(body,status=200)=>Response.json(body,{status,headers});
      if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
      if(request.method!=="POST")return reply({ok:false},405);
      if(!(await deviceAuthorization(request,env,new URL(request.url).pathname)).allowed)return reply({ok:false},401);
      try {
        const transport=await cloudTransport(env,{mobile:true,telegram:false});
        if(!transport.subscription||!transport.sendNotification)return reply({ok:false,reason:transport.unavailable.push??"PUSH_NOT_READY"},503);
        await transport.sendNotification(transport.subscription,JSON.stringify({title:"629 | MOBILE PUSH TEST",body:"Cloudflare background push test — NOT ENTRY",tag:"629-mobile-test",url:"https://asstrades-ship-it.github.io/629/"}),{TTL:120});
        return reply({ok:true,providerAccepted:true,deviceReceiptVerified:false});
      }catch(e){const reason=String(e.message);return reply({ok:false,reason:/^(PUSH_[A-Z0-9_]+|INVALID_PUSH_[A-Z_]+|VAPID_PAIR_INVALID)$/.test(reason)?reason:"PUSH_FAILED"},502);}
    }

    if (["/background/telegram-test","/background/telegram-report","/background/current-status"].includes(new URL(request.url).pathname)) { const headers={"Access-Control-Allow-Origin":"https://asstrades-ship-it.github.io","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type","Cache-Control":"no-store"}; if(request.method==="OPTIONS")return new Response(null,{status:204,headers}); if(request.method!=="POST"||!(await deviceAuthorization(request,env,new URL(request.url).pathname)).allowed)return Response.json({ok:false},{status:401,headers}); if(new URL(request.url).pathname==="/background/current-status")return sendCurrentStatus(request,env,headers); if(new URL(request.url).pathname==="/background/telegram-report")return sendReports(request,env,headers); try {const transport=await cloudTransport(env,{telegram:true,mobile:false});const sender=createDeliverySenders(transport).telegram;if(!sender)throw Error("NOT_CONFIGURED");await sender({channel:"telegram",id:"ASSTRADES-V10:BTCUSD:manual-test",messages:["RESEARCH TEST — NOT A LIVE SIGNAL\nASSTRADES common server sender test. No order placed."]});return Response.json({ok:true,account:"ASSTRADES"},{headers});}catch(e){return Response.json({ok:false,account:"ASSTRADES",reason:e?.name==="TypeError"?"NETWORK_TYPE_ERROR":e?.name==="TimeoutError"?"TIMEOUT":"DELIVERY_FAILED"},{status:503,headers});}}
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
