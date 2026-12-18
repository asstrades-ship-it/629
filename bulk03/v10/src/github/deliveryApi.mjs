import {deliveryLedger} from './deliveryLedger.mjs';
export async function deliveryApi(request,env){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='POST')return reply({ok:false},405);
 if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return reply({ok:false},401);
 if(!env.CONTROL_DB)return reply({ok:false},503);
 try{
 const raw=await request.text();if(raw.length>2048)return reply({ok:false},413);
 const b=JSON.parse(raw),match=typeof b.id==='string'&&b.id.match(/^ASSTRADES-V10:(BTCUSD|ETHUSD):(5m|15m):(\d+):(BUY|SELL|WAIT|MIXED|CHOPPY|EXIT|TARGET|SL):(telegram|push)$/);
 if(!match||match[5]!==b.channel)return reply({ok:false},400);
 const event={id:b.id,channel:b.channel},ledger=deliveryLedger(env.CONTROL_DB),path=new URL(request.url).pathname;
 if(path.endsWith('/claim')){
 if(b.tf!==match[2]||Math.abs(Date.now()-Number(match[3]))>3600000)return reply({ok:false},400);
 return reply({ok:true,claimed:await ledger.claim(event,b.tf)});
 }
 if(path.endsWith('/finish')&&typeof b.success==='boolean')return reply({ok:true,finished:await ledger.finish(event,b.success)});
 return reply({ok:false},400);
 }catch{return reply({ok:false},400);}
}
