import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createECDH,randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import worker,{deliver629,chart629,currentMonitor629,currentSettings629} from '../src/worker/production-entry.mjs';
import {scheduledResearch,schedulerGate} from '../src/github/scheduler629.mjs';
import {telegramClient} from '../src/github/telegramClient.mjs';
import {pushSubscriptionApi} from '../src/github/pushSubscriptionApi.mjs';
import {workerWebPush} from '../src/github/workerWebPush.mjs';
import {drain} from '../src/github/telegramOutbox.mjs';
import {snapshotApi} from '../src/github/snapshotApi.mjs';
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const source=read('../src/worker/production-entry.mjs');
const api=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {telegramMonitor,monitorSettings,workerWebPush,telegramClient,drain};').toString('base64'));
const base='https://629.asstrades.workers.dev',token='x'.repeat(40);
const safety={account:'ASSTRADES',researchOnly:true,liveDelivery:false,autoOrders:false};
const settings={...safety,mode:'GITHUB_ACTIVE',tf:'5m'};
const now=Date.now(),span=300000,end=Math.floor(now/span)*span;
const snap={...safety,version:1,market:'BTCUSD',tf:'5m',price:92000,candleTs:end-span,generatedAt:now,changes:[],signal:{action:'BUY'}};
test('renamed scheduler, browser and Worker use one control host',()=>{
 for(const file of ['../../../index.html','../../../push-setup.html','../../../push-setup-v10.html','../../../v12-remote-controls.js','../dashboard/v12-scheduler-staged.yml','../../../.github/workflows/v10-background-scheduler.yml','../src/github/remoteDeliveryLedger.mjs','../src/github/remotePushSubscription.mjs','../src/worker/production-entry.mjs']){
  const content=read(file);
  assert.ok(content.includes(base),file);
  assert.deepEqual([...new Set(content.match(/https:\/\/[a-z0-9-]+\.asstrades\.workers\.dev/g))],[base]);
 }
 assert.match(source,/workers\/scripts\/629\/schedules/);
});
test('Cloud mode, STOP and an absent token never claim GitHub slots',async()=>{
 assert.equal(schedulerGate(''),'CONTROL_TOKEN_MISSING_OR_SHORT');
 assert.throws(()=>schedulerGate(token,{...settings,account:'OTHER'}));
 assert.throws(()=>schedulerGate(token,{...settings,autoOrders:true}));
 for(const [mode,expected] of [['CLOUD_ACTIVE','CLOUD_ACTIVE_GITHUB_STANDBY'],['STOP','STOPPED_BY_SETTINGS']]){
  const calls=[];
  const result=await scheduledResearch({CONTROL_TOKEN:token},{fetchFn:async (url,options)=>{
   calls.push(url);assert.equal(options.redirect,'error');
   return Response.json({ok:true,settings:{...settings,mode}});
  }});
  assert.equal(result.reason,expected);
  assert.deepEqual(calls,[base+'/background/settings']);
 }
 await assert.rejects(scheduledResearch({CONTROL_TOKEN:token,CONTROL_URL:'https://other.invalid'}),/INVALID_CONTROL_URL/);
});
test('GitHub fallback publishes only once and respects disabled channels',async()=>{
 let claimed=false,published=0;
 const fetchFn=async(url,opts)=>{
  const u=new URL(url);
  assert.equal(u.origin,base);
  const path=u.pathname.split('/').pop();
  if(path==='settings')return Response.json({ok:true,settings});
  if(path==='claim'){const first=!claimed;claimed=true;return Response.json({ok:true,claimed:first});}
  if(path==='monitor')return Response.json({ok:true,settings:api.monitorSettings()});
  if(path==='snapshot'){
   if(opts.method!=='POST')return Response.json({ok:false},{status:404});
   assert.equal(JSON.parse(opts.body).signal.action,'SELL');published++;
   return Response.json({ok:true});
  }
  if(path==='notifications')return Response.json({ok:true,preferences:{account:'ASSTRADES',automatic:false}});
  assert.fail('Unexpected transport');
 };
 const previewFn=async()=>({liveDelivery:false,snapshot:{...snap,candle:{ts:snap.candleTs,close:snap.price}},
  monitor:{decision:{action:'SELL'},report:{silent:false},text:'fixture'}});
 const run=()=>scheduledResearch({CONTROL_TOKEN:token},{fetchFn,previewFn});
 assert.equal((await run()).reason,'DELIVERY_OFF');
 assert.equal((await run()).reason,'ALREADY_CLAIMED_OR_STOPPED');
 assert.equal(published,1);
});
test('health reads actual D1 mode without disclosing credentials',async()=>{
 const env={CONTROL_TOKEN:token,CLOUD_SCAN_READY:'true',CONTROL_DB:{prepare:sql=>({first:()=>sql.includes('SELECT mode')?{mode:'CLOUD_ACTIVE',tf:'5m'}:{automatic:1,mobile:1,telegram:1}})}};
 const health=await (await worker.fetch(new Request(base+'/health'),env)).json();
 assert.equal(health.scanner,'CLOUD_ACTIVE');
 assert.equal(health.autoOrders,false);assert.equal(health.telegram,true);
 assert.ok(!JSON.stringify(health).includes(token));
});
test('foreign or unsafe snapshot payload fails closed even under the correct row key',async()=>{
 for(const data of [{...snap,account:'OTHER'},{...snap,autoOrders:true},{...snap,tf:'15m'}]){
  const env={CONTROL_DB:{prepare:()=>({bind:()=>({first:()=>({payload:JSON.stringify(data)})})})}};
  for(const handler of [snapshotApi,worker.fetch.bind(worker)]){
   assert.equal((await handler(new Request(base+'/background/snapshot?tf=5m'),env)).status,404);
  }
 }
});
test('browser delivery destinations and tokens are page-only',()=>{
 for(const file of ['../../../index.html','../../../pro-hlc-review.html']){
  const html=read(file);
  const fragment=html.slice(html.indexOf('const memoryStore'),html.indexOf('memoryStore.set(key, String(val));')+'memoryStore.set(key, String(val));'.length);
  const localStorage=new Map([['delta_telegramBotToken','stale'],['delta_emailTo','other']]);
  const f=Function('window',fragment+'}\nreturn {storageGet,storageSet}')({localStorage:{getItem:k=>localStorage.get(k)??null,setItem:(k,v)=>localStorage.set(k,v),removeItem:k=>localStorage.delete(k)}});
  assert.equal(localStorage.size,0);
  for(const k of ['delta_telegramBotToken','delta_telegramChatId','delta_emailTo']){
   assert.equal(f.storageGet(k),null);f.storageSet(k,'fixture');assert.equal(f.storageGet(k),'fixture');assert.equal(localStorage.has(k),false);
  }
 }
});
test('foreign queued reports survive cleanup and cannot be claimed',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE v16_telegram_outbox(account TEXT,id TEXT,tf TEXT,created INTEGER,due INTEGER,state TEXT,payload TEXT);
  INSERT INTO v16_telegram_outbox VALUES('OTHER','x','5m',0,0,'READY','{}'),('OTHER','y','5m',${now},0,'READY','{}');
  CREATE TABLE v10_background_settings(account TEXT,mode TEXT,tf TEXT);
  INSERT INTO v10_background_settings VALUES('ASSTRADES','CLOUD_ACTIVE','5m');
  CREATE TABLE v12_notification_settings(account TEXT,automatic INTEGER,telegram INTEGER);
  INSERT INTO v12_notification_settings VALUES('ASSTRADES',1,1);`);
 const store={prepare(sql){const q=db.prepare(sql);return {bind:(...args)=>({run:()=>q.run(...args),first:()=>q.get(...args)})}}};
 for(const run of [drain,api.drain])assert.equal((await run(store,{},now)).status,'EMPTY');
 assert.equal(db.prepare('SELECT count(*) n FROM v16_telegram_outbox').get().n,2);
});
test('wrong Telegram chat receipt blocks subsequent delivery',async()=>{
 for(const client of [telegramClient,api.telegramClient]){
  const sender=client({botToken:'fixture',chatId:'42',fetchFn:async()=>Response.json({ok:true,result:{message_id:1,chat:{id:43}}})});
  await assert.rejects(sender.text('TEST'),e=>e.uncertain&&e.message==='TELEGRAM_DESTINATION_MISMATCH');
 }
});
function pair(){
 const pair=createECDH('prime256v1');pair.generateKeys();
 return {VAPID_PUBLIC_KEY:pair.getPublicKey().toString('base64url'),VAPID_PRIVATE_KEY:pair.getPrivateKey().toString('hex').padStart(64,'0').match(/../g).map(x=>parseInt(x,16))};
}
const keys=()=>{const p=pair();return {...p,VAPID_PRIVATE_KEY:Buffer.from(p.VAPID_PRIVATE_KEY).toString('base64url')}};
test('push device repair authenticates and verifies the configured VAPID pair before reset',async()=>{
 const env={...keys(),CONTROL_TOKEN:token,CONTROL_DB:{}};
 for(const handler of [pushSubscriptionApi,worker.fetch.bind(worker)]){
  const call=(e,t)=>handler(new Request(base+'/background/push-subscription?key=public',{headers:{Authorization:'Bearer '+t}}),e);
  assert.equal((await call(env,'bad')).status,401);
  assert.equal((await call({...env,VAPID_PRIVATE_KEY:keys().VAPID_PRIVATE_KEY},token)).status,503);
  assert.deepEqual(await (await call(env,token)).json(),{ok:true,account:'ASSTRADES',publicKey:env.VAPID_PUBLIC_KEY});
 }
});
test('push reports expired subscription status without exposing endpoints',async()=>{
 const pair=keys(),env={VAPID_PRIVATE_KEY:' '+pair.VAPID_PRIVATE_KEY+'\n',VAPID_PUBLIC_KEY:' '+pair.VAPID_PUBLIC_KEY};
 for(const make of [workerWebPush,api.workerWebPush]){
  const send=make(env,{fetchFn:async()=>new Response(null,{status:410})});
  await assert.rejects(send({endpoint:'https://fcm.googleapis.com/fixture',keys:{p256dh:keys().VAPID_PUBLIC_KEY,auth:randomBytes(16).toString('base64url')}},'TEST'),e=>e.statusCode===410);
 }
});
for(const action of ['BUY','SELL','SL','TARGET','EXIT'])test(action+' pushes retain the original event across later scans',async()=>{
 const seen=new Set(),payloads=[];
 const ledger={claim:async e=>!seen.has(e.id)&&!!seen.add(e.id),finish:async()=>true};
 const transport={subscription:{endpoint:'fixture',keys:{p256dh:'fixture',auth:'fixture'}},sendNotification:async(_,body)=>payloads.push(JSON.parse(body))};
 const monitor={decision:{action},report:{eventKey:'5m:'+snap.candleTs+':'+action,messages:['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n'+action+'\nEntry: 92000'],charts:[],silent:false}};
 for(const offset of [0,span])await deliver629({monitor,snapshot:{...snap,generatedAt:now+offset,candleTs:snap.candleTs+offset},settings,channels:{mobile:true},approved:true,automatic:true,transport,ledger,nowMs:now+offset});
 assert.equal(payloads.length,1);
 assert.ok(payloads[0].title.endsWith(action));
 assert.match(payloads[0].body,/92000/);
});
test('closing report carries the completed plan through the production PNG',async()=>{
 const rows=Array.from({length:250},(_,i)=>({ts:end-(250-i)*span,open:92000,high:92100,low:91900,close:92000,volume:5}));
 const previousPlan={side:'BUY',frame:'5m',entry:92000,stop:91950,target:92500,rr:3,closed:end-span};
 const result=currentMonitor629({histories:{'5m':rows},nowMs:end,tf:'5m',settings:currentSettings629(JSON.stringify({charts:true,hdChart:true,darkChart:true,telegramText:true,signalTf:'5m'})),changes:[],previousPlan});
 assert.equal(result.decision.action,'SL');
 assert.ok(result.decision.completedPlan);
 assert.equal(result.decision.completedPlan.entry,92000);
 assert.deepEqual(result.report.charts.map(c=>c.pageNumber),[1,2,3]);
 for(const chart of result.report.charts){
  const png=Buffer.from(await chart629(chart));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const width=png.readUInt32BE(16);
  const height=png.readUInt32BE(20);
  assert.ok(width>=1440);
  assert.ok(height>0);
  assert.ok(width+height<=10000);
  assert.ok(Math.max(width,height)/Math.min(width,height)<=20);
  assert.ok(png.length<=10000000);
  if(chart.pageNumber===3)assert.equal(width,1440);
 }
});
test('dashboard current-status route requires master auth and marks every manual part TEST',async t=>{
 const original=globalThis.fetch;
 t.after(()=>{globalThis.fetch=original});
 const sent=[];
 const types=[];
 globalThis.fetch=async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.telegram.org'){
   if(u.pathname.endsWith('/getMe'))return Response.json({ok:true,result:{username:'asstradesbot'}});
   const photo=opts.body instanceof FormData;
   types.push(photo?"PHOTO":"TEXT");
   sent.push(photo?opts.body.get('caption'):JSON.parse(opts.body).text);
   return Response.json({ok:true,result:{message_id:sent.length,chat:{id:42},photo:[{width:720,height:540,file_id:'fixture'}]}});
  }
  assert.equal(u.hostname,'api.india.delta.exchange');
  const tf=u.searchParams.get('resolution'),span=parseInt(tf)*({m:60000,h:3600000,d:86400000}[tf.at(-1)]);
  const end=Number(u.searchParams.get('end'))*1000;
  const result=Array.from({length:300},(_,i)=>({time:(end-(300-i)*span)/1000,open:92000,high:92100,low:91900,close:92000,volume:5}));
  return Response.json({success:true,result});
 };
 const env={CONTROL_DB:{prepare:sql=>({bind(){return this},first:()=>sql.includes('v15_monitor_settings')?{payload:JSON.stringify({strategies:['S05'],signalTf:'5m'})}:null})},CONTROL_TOKEN:token,TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_CHAT_ID:'42'};
 const call=key=>worker.fetch(new Request(base+'/background/current-status',{method:'POST',headers:{Authorization:'Bearer '+key}}),env);
 assert.equal((await call('bad')).status,401);
 assert.equal(sent.length,0);
 const reply=await (await call(token)).json();
 assert.equal(reply.ok,true,JSON.stringify(reply));
 assert.equal(reply.results[0].ok,true);
 assert.equal(reply.autoOrders,false);
 assert.deepEqual(reply.results.map(r=>r.market),['BTCUSD']);
 assert.deepEqual(reply.results.map(r=>r.receipts),[sent.map((_,i)=>i+1)]);
 assert.ok(sent.length>=2);
 assert.ok(sent.every(part=>!/research/i.test(part)));
 assert.equal(sent.filter((part,i)=>types[i]==='TEXT'&&part.includes('629 MARKET ALERT')&&part.includes('TEST')&&part.includes('NOT A LIVE SIGNAL')).length,types.filter(x=>x==='TEXT').length);
 assert.ok(types.filter(x=>x==='TEXT').length>=1);
 assert.ok(sent.filter((_,i)=>types[i]==='TEXT').every(t=>t.length<=3900));
 assert.equal(types.filter(x=>x==='PHOTO').length,1);
 const photos=sent.filter((_,i)=>types[i]==='PHOTO');
 assert.ok(photos.every(p=>p.includes('CURRENT STATUS')||/Image [123]/.test(p)));
 console.log('MANUAL TEST PARTS:',types);
 console.log('MANUAL TEST CAPTIONS:',photos);
 assert.match(photos[0],/Image 1 • Main Chart/);
 assert.equal(photos.filter(part=>/Image 1/.test(part)).length,1);
 assert.equal(photos.filter(part=>/Image 2/.test(part)).length,0);
 assert.equal(photos.filter(part=>/Image 3/.test(part)).length,0);
 assert.ok(sent.every(part=>part.includes('BTCUSD')));
 assert.ok(sent.every(part=>part.startsWith('TEST •')));
});

for (const [condition, unavailable] of [
 ['upstream 503', () => Response.json({error:'unavailable'}, {status:503})],
 ['malformed candle JSON', () => new Response('<html>unavailable</html>')],
])
test('manual TEST falls back to confirmed market-labelled text when Image 3 is unavailable: '+condition,async t=>{
 const sent=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'){
   const market=u.searchParams.get('symbol');
   if(market==='ETHUSD')return unavailable();
   assert.equal(market,'BTCUSD');
   const tf=u.searchParams.get('resolution');
   const span=parseInt(tf)*({m:60,h:3600,d:86400}[tf.at(-1)]);
   const end=Number(u.searchParams.get('end'));
   return Response.json({success:true,result:Array.from({length:300},(_,i)=>
    ({time:end-(300-i)*span,open:92000,high:92100,low:91900,close:92000,volume:5}))});
  }
  assert.equal(u.hostname,'api.telegram.org');
  if(u.pathname.endsWith('/getMe'))return Response.json({ok:true,result:{username:'asstradesbot'}});
  const photo=opts.body instanceof FormData;
  sent.push({photo,text:photo?opts.body.get('caption'):JSON.parse(opts.body).text});
  return Response.json({ok:true,result:{message_id:sent.length,chat:{id:42},
   ...(photo?{photo:[{width:720,height:540,file_id:'fixture'}]}:{})}});
 });
 const env={CONTROL_TOKEN:token,TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_CHAT_ID:'42',
  CONTROL_DB:{prepare:sql=>({bind(){return this},first:()=>sql.includes('v15_monitor_settings')?{payload:JSON.stringify({alertControlsVersion:1,markets:['BTCUSD','ETHUSD'],charts:false,hdChart:false,darkChart:true})}:null})}};
 const response=await worker.fetch(new Request(base+'/background/current-status',
  {method:'POST',headers:{Authorization:'Bearer '+token}}),env);
 assert.equal(response.status,200);
 assert.deepEqual((await response.json()).results,[
  {market:'BTCUSD',ok:true,receipts:sent.slice(0,-1).map((_,i)=>i+1)},
  {market:'ETHUSD',ok:true,receipts:[sent.length],reason:'SUMMARY_UNAVAILABLE'}
 ]);
 assert.ok(sent.length>=3);
 assert.ok(sent.every(part=>part.text.startsWith('TEST •')));
 assert.equal(sent.filter(part=>part.photo).length,1);
 assert.match(sent.find(p=>p.photo).text,/BTCUSD.*\nImage 3/);
 assert.match(sent.at(-1).text,/ETHUSD • WAIT DATA • Image 3 unavailable/);
 assert.doesNotMatch(sent.at(-1).text,/BTCUSD/);
});
