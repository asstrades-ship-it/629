import {MARKETS} from '../core/constants.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {backgroundStore} from './backgroundStore.mjs';
import {readMonitor} from './monitorStore.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {deliveryLedger} from './deliveryLedger.mjs';
export async function deliveryApi(request,env){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='POST')return reply({ok:false},405);
 if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return reply({ok:false},401);
 if(!env.CONTROL_DB)return reply({ok:false},503);
 try{
 const raw=await request.text();if(raw.length>2048)return reply({ok:false},413);
 const b=JSON.parse(raw);
 if(env.HYBRID_FREE_MODE==='true'){
  const match=typeof b.id==='string'&&b.id.match(/^ASSTRADES-V10:([A-Z0-9]+USD):ENTRY:(5m|15m):(\d+):(BUY|SELL):(telegram|push)$/);
  if(!match||!MARKETS.includes(match[1])||match[5]!==b.channel)return reply({ok:false},400);
  const ledger=deliveryLedger(env.CONTROL_DB),event={id:b.id,channel:b.channel},path=new URL(request.url).pathname;
  if(path.endsWith('/claim')){
   const close=Number(match[3]),now=Date.now();
   if(!Number.isSafeInteger(close)||close%RESOLUTION_MS[match[2]]||close>now||now-close>600000||!['5m','15m'].includes(b.tf))return reply({ok:false},400);
   const store=backgroundStore(env.CONTROL_DB),settings=await store.read();
   const channels=notificationChannels(settings,await store.readNotifications(),'GITHUB');
   const selected=await readMonitor(env);
   if(settings.tf!==b.tf||!selected.markets.includes(match[1])||!(b.channel==='telegram'?channels.telegram:channels.mobile))return reply({ok:true,claimed:false});
   return reply({ok:true,claimed:await ledger.claim(event,b.tf)});
  }
  if(path.endsWith('/finish')&&typeof b.success==='boolean')return reply({ok:true,finished:await ledger.finish(event,b.success)});
  return reply({ok:false},400);
 }
 const match=typeof b.id==='string'&&b.id.match(/^ASSTRADES-V10:BTCUSD:(5m|15m):(\d+):(BUY|SELL|WAIT|MIXED|CHOPPY|EXIT|TARGET|SL):(telegram|push)$/);
 if(!match||match[4]!==b.channel)return reply({ok:false},400);
 const event={id:b.id,channel:b.channel},ledger=deliveryLedger(env.CONTROL_DB),path=new URL(request.url).pathname;
 if(path.endsWith('/claim')){
 if(b.tf!==match[1]||Math.abs(Date.now()-Number(match[2]))>3600000)return reply({ok:false},400);
 return reply({ok:true,claimed:await ledger.claim(event,b.tf)});
 }
 if(path.endsWith('/finish')&&typeof b.success==='boolean')return reply({ok:true,finished:await ledger.finish(event,b.success)});
 return reply({ok:false},400);
 }catch{return reply({ok:false},400);}
}
