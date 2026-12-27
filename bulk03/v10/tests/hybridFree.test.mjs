import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchHybrid,hybridApi,hybridSlot} from '../src/github/hybridDispatch.mjs';
import {runHybrid,freshEntry} from '../src/github/hybridScheduler.mjs';
import {MARKETS} from '../src/core/constants.mjs';

const token='x'.repeat(40),now=Date.UTC(2026,11,23,10,2),slot=hybridSlot(now);
function envFixture(mode='GITHUB_ACTIVE'){
 const events=new Set(),calls=[];
 const db={prepare(sql){calls.push(sql);return {first:async()=>({mode,tf:'5m'}),bind:(id)=>({run:async()=>{if(events.has(id))return {success:true,meta:{changes:0}};events.add(id);return {success:true,meta:{changes:1}};}})}}};
 return {env:{HYBRID_FREE_MODE:'true',CONTROL_DB:db,CONTROL_TOKEN:token,GITHUB_DISPATCH_TOKEN:token},events,calls};
}
test('Cloudflare hybrid cron does only bounded D1 work and one authenticated GitHub request',async()=>{
 const {env,calls}=envFixture();let requests=0;
 const fetchFn=async(url,init)=>{requests++;assert.equal(url,'https://api.github.com/repos/asstrades-ship-it/629/actions/workflows/v10-background-scheduler.yml/dispatches');assert.equal(init.redirect,'error');assert.deepEqual(JSON.parse(init.body),{ref:'main',inputs:{hybrid_slot:String(slot)}});return new Response(null,{status:204});};
 const call=()=>dispatchHybrid({scheduledTime:now},env,null,{fetchFn,now});
 assert.equal((await call()).dispatched,true);
 assert.equal((await call()).reason,'DUPLICATE');assert.equal(requests,1);assert.equal(calls.length,4);
 for(const mode of ['STOP','CLOUD_ACTIVE'])assert.equal((await dispatchHybrid({scheduledTime:now},envFixture(mode).env,null,{fetchFn,now})).reason,'INACTIVE');
 assert.equal(requests,1);
 assert.equal((await dispatchHybrid({scheduledTime:now-300000},env,null,{fetchFn,now})).reason,'STALE_SLOT');
});
test('hybrid scan slot is authenticated, atomic and rejects stale slots',async()=>{
 const {env}=envFixture();
 const request=(value,auth=token)=>new Request('https://629.asstrades.workers.dev/background/hybrid',{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify({slot:value})});
 assert.equal((await hybridApi(request(slot,'bad'),env,{now})).status,401);
 const results=await Promise.all([hybridApi(request(slot),env,{now}),hybridApi(request(slot),env,{now})]);
 assert.equal((await Promise.all(results.map(r=>r.json()))).filter(x=>x.claimed).length,1);
 assert.equal((await (await hybridApi(request(slot-300000),env,{now})).json()).claimed,false);
});
const settings={account:'ASSTRADES',mode:'GITHUB_ACTIVE',tf:'5m',researchOnly:true,autoOrders:false,liveDelivery:false};
function monitor(action,market='BTCUSD'){return {decision:{action,plan:{frame:'5m',closed:slot}},report:{silent:false,eventKey:'5m:'+(slot-300000),messages:['SIGNAL ALERT — FRESH '+action+' — AUTO ORDERS OFF\n629 '+market],charts:[1,2,3].map(pageNumber=>({pageNumber,market,caption:'629 '+market+' Image '+pageNumber,eventSnapshotClose:slot,panels:[]}))},fastCloses:{'1m':slot},text:'fixture'};}
test('automatic notification policy accepts only fresh confirmed BUY/SELL',()=>{
 for(const a of ['BUY','SELL'])assert.ok(freshEntry(monitor(a),now));
 for(const a of ['WAIT','EXIT','TARGET','SL','MIXED'])assert.equal(freshEntry(monitor(a),now),null);
 assert.equal(freshEntry(monitor('BUY'),now+600001),null);
 assert.equal(freshEntry({...monitor('BUY'),muted:true},now),null);
});
test('hybrid processes independently enabled markets, publishes WAIT silently and does not force images',async()=>{
 const chosen={markets:MARKETS.filter(m=>m!=='ETHUSD'),telegramText:true,charts:true,hdChart:false,darkChart:false,signalTf:'5m',strategies:[]};
 const seen=[],published=[],sent=[],deliveryIds=new Set();let claimed=false;
 const fetchFn=async(url,init)=>{
  const u=new URL(url),path=u.pathname;
  if(path.endsWith('/hybrid')){if(init.method==='GET')return Response.json({ok:true,ready:true,settings,autoOrders:false});const first=!claimed;claimed=true;return Response.json({ok:true,claimed:first,settings});}
  if(path.endsWith('/settings'))return Response.json({ok:true,settings});
  if(path.endsWith('/monitor'))return Response.json({ok:true,settings:chosen});
  if(path.endsWith('/notifications'))return Response.json({ok:true,preferences:{account:'ASSTRADES',automatic:true,telegram:true,mobile:false}});
  if(path.endsWith('/snapshot')){
   if(init.method==='GET'){assert.ok(chosen.markets.includes(u.searchParams.get('market')));return new Response(null,{status:404});}
   assert.equal(init.headers['X-Expected-Generation'],'null');published.push(JSON.parse(init.body));return Response.json({ok:true});
  }
  if(path.endsWith('/delivery/claim')){const {id}=JSON.parse(init.body);const fresh=!deliveryIds.has(id);deliveryIds.add(id);return Response.json({ok:true,claimed:fresh});}
  if(path.endsWith('/delivery/finish'))return Response.json({ok:true,finished:true});
  assert.fail(path);
 };
 const previewFn=async({market,tf,...rest})=>{assert.equal('product' in rest,false);seen.push(market);return {liveDelivery:false,snapshot:{account:'ASSTRADES',market,tf,autoOrders:false,candle:{ts:slot-300000,close:123}},monitor:monitor(market==='SOLUSD'?'WAIT':market==='BTCUSD'?'BUY':'SELL',market)};};
 const args={fetchFn,previewFn,transportFactory:async()=>({}),deliver:async({monitor,snapshot,settings:control,ledger})=>{assert.equal(await ledger.claim({channel:'telegram'}),true);await ledger.finish({},true);assert.equal(control.autoOrders,false);assert.deepEqual(monitor.report.charts.map(x=>x.pageNumber),[1]);sent.push(snapshot.market);return {sent:true,results:[]};},clock:()=>now};
 const env={ALLOW_629_HYBRID:'true',CONTROL_TOKEN:token,HYBRID_SLOT:String(slot)};
 const first=await runHybrid(env,args);
 assert.equal(first.scanned,true);assert.deepEqual(seen,chosen.markets);assert.deepEqual(published.map(s=>s.market),chosen.markets);assert.deepEqual(sent,chosen.markets.filter(m=>m!=='SOLUSD'));
 assert.equal((await runHybrid(env,args)).reason,'ALREADY_CLAIMED_OR_STOPPED');assert.equal(seen.length,chosen.markets.length);
});

import {runHybridTest} from '../src/github/hybridTest.mjs';
test('explicit hybrid HD test queues separately from the automatic scan and cannot repeat in a slot',async()=>{
 const {env}=envFixture(),bodies=[];
 const fetchFn=async(url,init)=>{bodies.push(JSON.parse(init.body));return new Response(null,{status:204});};
 const opts={fetchFn,now,manualTest:true};
 assert.equal((await dispatchHybrid({scheduledTime:now},env,null,opts)).dispatched,true);
 assert.equal((await dispatchHybrid({scheduledTime:now},env,null,opts)).reason,'DUPLICATE');
 assert.equal((await dispatchHybrid({scheduledTime:now},env,null,{fetchFn,now})).dispatched,true);
 assert.deepEqual(bodies,[{ref:'main',inputs:{confirm_telegram_test:'true'}},{ref:'main',inputs:{hybrid_slot:String(slot)}}]);
});
test('explicit test sends clearly labelled text and only enabled images once, without running auto scanner',async()=>{
 const selected={markets:['ETHUSD'],charts:true,hdChart:false,darkChart:false,telegramText:true};
 let claims=0,delivered=0;
 const fetchFn=async(url,init)=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/hybrid')){
   if(init.method==='GET')return Response.json({ok:true,ready:true,settings});
   assert.deepEqual(JSON.parse(init.body),{testRun:'123'});
   return Response.json({ok:true,claimed:++claims===1,settings});
  }
  if(path.endsWith('/settings'))return Response.json({ok:true,settings});
  if(path.endsWith('/monitor'))return Response.json({ok:true,telegram:true,settings:selected});
  assert.fail(path);
 };
 const args={fetchFn,previewFn:async({market,...rest})=>{assert.equal('product' in rest,false);return ({liveDelivery:false,snapshot:{account:'ASSTRADES',market,autoOrders:false},monitor:{text:'closed candle fixture',charts:[1,2,3].map(pageNumber=>({pageNumber,market}))}});},transportFactory:async()=>({}),senderFactory:x=>({telegram:async event=>{delivered++;assert.equal(x.testMode,true);assert.deepEqual(x.charts.map(p=>p.pageNumber),[1]);assert.match(event.messages[0],/^RESEARCH TEST — NOT A LIVE SIGNAL/);event.receipts.push(123);}}),clock:()=>now};
 const env={ALLOW_629_HYBRID:'true',APPROVED_TEST:'true',CONTROL_TOKEN:token,GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1'};
 assert.deepEqual(await runHybridTest(env,args),{ok:true,market:'ETHUSD',photoReceipts:1,autoOrders:false});
 await assert.rejects(runHybridTest(env,args),/ALREADY_CLAIMED/);
 await assert.rejects(runHybridTest({...env,APPROVED_TEST:'false'},args),/NOT_APPROVED/);
 assert.equal(delivered,1);
});
