import assert from 'node:assert/strict';
import test from 'node:test';
import {combinedReport629,deliverCombined629} from './combinedDelivery629.mjs';
import {createDeliverySenders} from './deliverySenders.mjs';
import {matchesTelegramMarket} from './sharedDelivery.mjs';
import {runHybrid} from './hybridScheduler.mjs';
const market='BTCUSD',at=Date.parse('2027-01-01T16:30:00Z'),prefs={charts:true,telegramText:true,markets:[market]},plan={market,frame:'5m',side:'BUY',entry:49075,closed:at-1800000,stop:48913.54,target:49559.38,risk:161.46};
const chart={market,pageNumber:1,eventSnapshotClose:at,caption:'629 BTCUSD',panels:[{tf:'5m',closedAt:at,signal:'HOLD',holdSide:'BUY',signalScope:'ENTRY',close:49156}]};
const zone629={state:{cursor:at,plan:null,hits:{}},events:[],price:49156,zone:{zone5:'ABOVE'}};
const monitor={decision:{action:'WAIT',reason:'HOLD',plan},zone629,charts:[chart],approvedEvents:[['5m','MA_CROSSOVER','WMA12 / EMA21 CROSSED ABOVE'],['15m','RETEST','WMA12C RETEST CONFIRMED LONG'],['15m','RETEST','EMA21C RETEST CONFIRMED SHORT'],['30m','RETEST','RETEST_SELL']].map(([frame,action,message])=>({frame,action,message,close:at}))};
const claims=['5m','15m','30m'].map(frame=>({frame,close:at,report:{charts:[chart],messages:[],action:frame==='5m'?'MA_CROSSOVER':'RETEST'}}));
test('22 IST example single message and chart',()=>{
 const r=combinedReport629({market,prefs,monitor,claims});
 assert.equal(typeof runHybrid,'function');assert.equal(r.messages.length,1);assert.equal(r.charts.length,1);
 const s=r.messages[0];console.log(s);
 assert(matchesTelegramMarket(market,r));
 for(const k of ['HOLD BUY','+81.00','49075.00','48913.54','49559.38','15M RETEST · MIXED','30M RETEST · BEARISH','15M WAIT'])assert(s.includes(k),k);
 assert(s.indexOf('①')<s.indexOf('②'));assert(!s.includes('ALL TIMEFRAMES'));
});
test('Zone stop during WMA HOLD, no duplicate send',async()=>{
 const ids=new Set();let count=0;
 const m={...monitor,zone629:{...zone629,events:[{action:'SL',at}],completed:{action:'SL',plan:{...plan,side:'SELL',entry:48900,stop:49000,risk:100,target:48600},closed:at,price:49000}}};
 const args={monitor:m,snapshot:{market,tf:'5m'},clock:()=>at+4000,prefs,channels:{telegram:true},ledger:{claim:async e=>{if(ids.has(e.id))return false;ids.add(e.id);return true},finish:async()=>{}},deliver:async({monitor:{report:r}})=>{
  count++;assert.equal(r.messages.length,1);assert.equal(r.charts.length,1);assert.match(r.messages[0],/HOLD BUY[\s\S]*STOP LOSS SELL CLOSED/);assert(matchesTelegramMarket(market,r));return {sent:true,results:[]};
 }};
 await deliverCombined629(args);await deliverCombined629(args);assert.equal(count,1);
});
test('single verified document with WMA and Zone in caption',async()=>{
 const r=combinedReport629({market,prefs,monitor,claims});
 const calls=[];
 const fetchFn=async(url,{body})=>{
  const op=url.split('/').pop();calls.push(op);
  if(op==='getMe')return Response.json({ok:true,result:{username:'asstradesbot'}});
  assert.equal(op,'sendDocument');
  assert.match(body.get('caption'),/① WMA[\s\S]*② MA ZONE/);
  return Response.json({ok:true,result:{chat:{id:42},document:{file_id:'mock',file_size:body.get('document').size},message_id:11}});
 };
 const s=createDeliverySenders({botToken:'mock',chatId:'42',charts:r.charts,fetchFn,renderChart:async()=>new Uint8Array(202),compactDelivery:true});
 const event={id:'ASSTRADES-V10:BTCUSD:case',channel:'telegram',messages:r.messages};
 await s.telegram(event);assert.deepEqual(calls,['getMe','sendDocument']);
 assert.equal(event.telegramParts.text[0].status,'SENT');assert.equal(event.telegramParts.images[0].status,'SENT');
});
