import {monitorSettings} from '../src/github/telegramMonitor.mjs';
// Offline CI only. No ambient credentials or network access.
import assert from 'node:assert/strict';
import {scheduledResearch} from '../src/github/scheduler629.mjs';
import {createECDH,randomBytes} from 'node:crypto';
const key=()=>{const k=createECDH('prime256v1');k.generateKeys();return k};
const vapid=key(),CONTROL_TOKEN=randomBytes(32).toString('hex');
const bindings={CONTROL_TOKEN,CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',TELEGRAM_BOT_TOKEN:'123:fixture',TELEGRAM_CHAT_ID:'42',VAPID_PUBLIC_KEY:vapid.getPublicKey('base64url'),VAPID_PRIVATE_KEY:Buffer.from(vapid.getPrivateKey().toString('hex').padStart(64,'0'),'hex').toString('base64url')};
const sub={endpoint:'https://fcm.googleapis.com/fake',keys:{auth:randomBytes(16).toString('base64url'),p256dh:key().getPublicKey('base64url')}};
const settings={account:'ASSTRADES',researchOnly:true,liveDelivery:false,autoOrders:false,mode:'GITHUB_ACTIVE',tf:'5m'};
const start=Date.now(),cpu=process.cpuUsage(),slot=Number(process.argv[2]??Math.floor(start/300000)*300000);
const fresh=()=>Number.isSafeInteger(slot)&&slot%300000===0&&Date.now()>=slot&&Date.now()<slot+300000;
assert(fresh(),'Expired validation slot');
let claimed=false,photos=0,texts=0,push=0,published=0;
const events=new Set(),frames=new Set();
globalThis.fetch=async()=>assert.fail('External network disabled');
const fetchFn=async(url,opts={})=>{
 const u=new URL(url),path=u.pathname;
 assert(fresh(),'Slot expired during scan');
 if(u.hostname==='api.india.delta.exchange'){
  const tf=u.searchParams.get('resolution'),end=+u.searchParams.get('end'),step=parseInt(tf)*({m:60,h:3600,d:86400}[tf.at(-1)]);
  frames.add(tf);
  return Response.json({success:true,result:Array.from({length:500},(_,i)=>{
   const close=90000-((tf==='1d'?10000:tf==='5m'?0:-1000)+10*i-(i===498?80:0));
   return {time:end-(500-i)*step,open:close+1,high:close+3,low:close-3,close,volume:100+i};
  })});
 }
 if(u.hostname==='api.telegram.org'){
  if(path.endsWith('/getMe'))return Response.json({ok:true,result:{username:'ASSTRADESBot',is_bot:true,id:123}});
  if(path.endsWith('/sendPhoto')){
   const bytes=new Uint8Array(await opts.body.get('photo').arrayBuffer());
   assert.deepEqual([...bytes.slice(0,4)],[137,80,78,71]);photos++;
  }else{assert(path.endsWith('/sendMessage'));texts++}
  return Response.json({ok:true,result:{message_id:photos+texts,chat:{id:42},photo:[{file_id:String(photos),width:640,height:640}]}});
 }
 if(u.hostname==='fcm.googleapis.com'){push++;return new Response(null,{status:201})}
 assert.equal(u.origin,'https://629.asstrades.workers.dev');
 const ok=data=>Response.json({ok:true,...data});
 switch(path){
 case '/background/settings':return ok({settings});
 case '/background/claim':{const first=!claimed;claimed=true;return ok({claimed:first})}
 case '/background/monitor':return ok({settings:monitorSettings()});
 case '/background/snapshot':
  if(opts.method!=='POST')return new Response(null,{status:404});
  const snapshot=JSON.parse(opts.body);
  assert.equal(snapshot.signal.action,'SELL');
  assert.equal(snapshot.candleTs+300000,slot);
  assert.equal(snapshot.researchPlan.closed,slot,'Reject recovered or stale SELL entry');
  published++;return ok();
 case '/background/notifications':return ok({preferences:{account:'ASSTRADES',automatic:true,mobile:true,telegram:true}});
 case '/background/push-subscription/transport':return ok({account:'ASSTRADES',enabled:true,subscription:sub});
 case '/background/delivery/claim':{
  const {id}=JSON.parse(opts.body),first=!events.has(id);events.add(id);return ok({claimed:first});
 }
 case '/background/delivery/finish':return ok({finished:true});
 default:assert.fail(path);
 }
};
const run=()=>scheduledResearch(bindings,{fetchFn});
const [a,b]=await Promise.all([run(),run()]);
assert.equal(b.reason,'ALREADY_CLAIMED_OR_STOPPED');
assert.equal(a.autoOrders,false);
assert(a.results.every(r=>r.status==="SENT"),JSON.stringify(a));
assert.deepEqual([frames.size,published,photos,texts,push,events.size],[10,1,1,1,1,2],JSON.stringify(a));
const usage=process.cpuUsage(cpu);
console.log({slot,startLagMs:start-slot,cpuMs:(usage.user+usage.system)/1000,elapsedMs:Date.now()-start,photos,texts,push,duplicate:b.reason});
