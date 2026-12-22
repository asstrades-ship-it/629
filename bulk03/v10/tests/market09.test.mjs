import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MARKETS} from '../src/core/constants.mjs';
import {product09,loadProduct09} from '../src/github/product09.mjs';
import {reportPlan} from '../src/github/reportPlan.mjs';
import {productFixture} from './product09.fixture.mjs';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const worker=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {reportPlan,product09,progress629,monitorSettings,planSharedDelivery}').toString('base64'));
const nowMs=Date.UTC(2026,11,22),frame='5m';
for(const [i,market] of MARKETS.entries()){
 test(market+' public product identity, tick, lot, margin, two-sided GST and net 3R/5R',async()=>{
  const raw=productFixture(market),product=await loadProduct09(market,async url=>{
   assert.equal(url,'https://api.india.delta.exchange/v2/products/'+market);
   return Response.json({success:true,result:raw});
  });
  assert.ok(product.ok);
  assert.deepEqual(worker.product09(market,raw),product);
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
test('invalid or incomplete public product cannot grant entry',async()=>{
 const p=productFixture('ETHUSD');
 for(const k of ['minimum_order_size','lot_size','contract_value','initial_margin','tick_size','default_leverage','taker_commission_rate','contract_unit_currency','annualized_funding']){
  assert.equal(product09('ETHUSD',{...p,[k]:undefined}).ok,false,k);
 }
 for(const v of [{symbol:'BTCUSD'},{quantity_precision:2},{contract_value:0},{state:'expired'},{minimum_order_size:2,lot_size:3}])
  assert.equal(product09('ETHUSD',{...p,...v}).ok,false);
 assert.equal((await loadProduct09('ETHUSD',async()=>new Response(null,{status:503}))).ok,false);
});
