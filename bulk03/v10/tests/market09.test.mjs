import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MARKETS} from '../src/core/constants.mjs';
import {product09,loadProduct09} from '../src/github/product09.mjs';
import {reportPlan} from '../src/github/reportPlan.mjs';
import {productFixture} from './product09.fixture.mjs';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const worker=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {reportPlan,progress629,monitorSettings,planSharedDelivery}').toString('base64'));
const nowMs=Date.UTC(2026,11,22),frame='5m';
for(const [i,market] of MARKETS.entries()){
 test(market+' public product identity, tick, lot, margin, two-sided GST and net 3R/5R',async()=>{
  const raw=productFixture(market),product=await loadProduct09(market,async (url,options)=>{
   assert.equal(url,'https://api.india.delta.exchange/v2/products/'+market);
   assert.equal(options.redirect,'manual');
   return Response.json({success:true,result:raw});
  });
  assert.ok(product.ok);
  assert.deepEqual(worker.offlineProduct09(market,raw),product);
  const entry=[44688.5,1470.4,57.018,.7475,3607.59,38.01,136.82][i];
  for(const side of ['BUY','SELL'])for(const rr of [3,5]){
   const d=side==='BUY'?1:-1,tick=raw.tick_size;
   const args={market,product,nowMs,frame,rr,signal:{action:side},rows:[{ts:nowMs-300000,close:entry}],atr:entry*.003};
   const decision=worker.reportPlan(args);
   assert.deepEqual(decision,reportPlan(args));
   assert.equal(decision.action,side);
   const {plan}=decision;
   assert.ok(d*(entry-plan.stop)>0&&plan.qty>=raw.minimum_order_size&&plan.qty%raw.lot_size===0);
   assert.ok(plan.qty*entry*raw.contract_value*85*(.05+raw.taker_commission_rate*1.18)<=10000);
   for(const price of [plan.stop,plan.target])assert.ok(Math.abs(price/tick-Math.round(price/tick))<1e-7);
   const net=p=>{
    const exit=Math.round(p*(1-d*.0002)/tick)*tick;
    return d*(exit-entry)-(entry+exit)*raw.taker_commission_rate*1.18-entry*raw.annualized_funding/36500;
   };
   assert.ok(net(plan.target)/-net(plan.stop)>=rr-1e-10);
   assert.ok(-net(plan.stop)*plan.qty*raw.contract_value*85<=500.000001);
   assert.equal(reportPlan({...args,product:null}).reason,'INVALID_PRODUCT_DATA');
   assert.equal(reportPlan({...args,atr:tick/10}).reason,'INVALID_STOP');
   const stopped=reportPlan({...args,product:null,previous:plan,nowMs:nowMs+300000,rows:[{ts:nowMs,low:0,high:entry*3}]});
   assert.equal(stopped.action,'SL');
   assert.equal(stopped.price,plan.stop);
  }
 });
}
test('offline sizing rejects invalid or incomplete public product',async()=>{
 const p=productFixture('ETHUSD');
 for(const k of ['minimum_order_size','lot_size','contract_value','initial_margin','tick_size','default_leverage','taker_commission_rate','contract_unit_currency','annualized_funding']){
  assert.equal(product09('ETHUSD',{...p,[k]:undefined}).ok,false,k);
 }
 for(const v of [{symbol:'BTCUSD'},{quantity_precision:2},{contract_value:0},{state:'expired'},{minimum_order_size:2,lot_size:3}])
  assert.equal(product09('ETHUSD',{...p,...v}).ok,false);
 assert.equal((await loadProduct09('ETHUSD',async()=>new Response(null,{status:503}))).ok,false);
 assert.equal((await loadProduct09('ETHUSD',async()=>Response.redirect('https://api.india.delta.exchange/v2/products/BTCUSD'))).ok,false);
});

import {anchorWait09,historyWait09} from '../src/github/wait09.mjs';
import {loadCompletedCandles} from '../src/github/combinedPreview.mjs';
test('WAIT DATA distinguishes stale, missing, insufficient and zero volume and automatically recovers',async()=>{
 const step=300000;
 const rows=Array.from({length:201},(_,i)=>({ts:nowMs-(201-i)*step,open:2,close:2,high:3,low:1,volume:1}));
 assert.match(historyWait09([],step,nowMs),/INSUFFICIENT CANDLE/);
 assert.match(historyWait09(rows.slice(0,-1),step,nowMs),/STALE/);
 assert.match(historyWait09(rows.slice(-83),step,nowMs),/83\/200/);
 assert.match(historyWait09(rows.filter((c,i)=>i!==3),step,nowMs),/MISSING COMPLETED/);
 const first=[{ts:nowMs,volume:0}];
 assert.match(anchorWait09(first,nowMs+60000,60),/MISSING COMPLETED/);
 assert.match(anchorWait09(first,nowMs+step,60),/ZERO-VOLUME AVWAP/);
 assert.match(anchorWait09(first,nowMs+step,1440),/ZERO-VOLUME VWAP/);
 assert.equal(anchorWait09([...first,{ts:nowMs+step,volume:3}],nowMs+2*step,60),null);
 const load=bars=>loadCompletedCandles('1d',{market:'OILUSD',nowMs,fetchFn:async()=>Response.json({success:true,
  result:bars.map((c,i)=>({...c,time:nowMs/1000-(bars.length-i)*86400}))})});
 await assert.rejects(load(rows.slice(-83)),e=>e.waitReason.includes('83/200'));
 assert.equal((await load(rows)).length,201);
});

test('missing chart stays a placeholder while its caption identifies the reason',async()=>{
 const {telegramMonitor,monitorSettings}=await import('../src/github/telegramMonitor.mjs');
 const settings=monitorSettings(JSON.stringify({frames:['4h'],alertFrames:['5m'],hdChart:true}));
 const monitor=telegramMonitor({market:'OILUSD',settings,histories:{},changes:[],tf:'5m',nowMs});
 const grid=monitor.charts.find(c=>c.panels?.some(p=>p.tf==='4h'));
 assert.deepEqual(grid.panels.find(p=>p.tf==='4h'),{tf:'4h',missing:true,reason:'INSUFFICIENT CANDLE HISTORY'});
 assert.match(grid.caption,/629 HD MTF/);
 assert.match(grid.caption,/4h WAIT DATA — INSUFFICIENT CANDLE HISTORY/);
});
