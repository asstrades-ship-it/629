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
test('single verified photo with WMA and Zone in caption',async()=>{
 const r=combinedReport629({market,prefs,monitor,claims});
 const calls=[];
 const fetchFn=async(url,{body})=>{
  const op=url.split('/').pop();calls.push(op);
  if(op==='getMe')return Response.json({ok:true,result:{username:'asstradesbot'}});
  assert.equal(op,'sendPhoto');
  assert(body.get('photo').size>0);assert(!body.has('document'));
  assert.match(body.get('caption'),/① WMA[\s\S]*② MA ZONE/);
  return Response.json({ok:true,result:{chat:{id:42},photo:[{file_id:'mock',width:490,height:1280}],message_id:11}});
 };
 const s=createDeliverySenders({botToken:'mock',chatId:'42',charts:r.charts,fetchFn,renderChart:async()=>new Uint8Array(202),compactDelivery:true});
 const event={id:'ASSTRADES-V10:BTCUSD:case',channel:'telegram',messages:r.messages};
 await s.telegram(event);assert.deepEqual(calls,['getMe','sendPhoto']);
 assert.equal(event.telegramParts.text[0].status,'SENT');assert.equal(event.telegramParts.images[0].status,'SENT');
});
for(const side of ['BUY','SELL'])for(const action of ['EXIT','SL','TARGET']){
 test(side+' '+action+' closing summary',()=>{
 const close=Date.parse('2027-01-01T23:20:00+05:30'),span=300000,sign=side==='BUY'?1:-1;
 const entry=49137,risk=131.062,stop=entry-sign*risk,target=entry+sign*risk*3;
 const completedPlan={...plan,side,entry,stop,target,risk,closed:close-10*span};
 const price=action==='SL'?stop:action==='TARGET'?target:entry+sign*93;
 const decision={completedPlan,price,action,closed:close,reason:'WMA12_CLOSE_EXIT'};
 const candles=Array.from({length:10},(_,i)=>({ts:completedPlan.closed+i*span,low:entry-(i===1&&sign<0?135:10),high:entry+(i===1&&sign>0?135:10)}));
 candles[9][price>entry?'high':'low']=price;
 const panel={tf:'5m',closedAt:close,candles,signalScope:'ENTRY',signal:action,close:price};
 const img={...chart,eventSnapshotClose:close,panels:[panel]};
 const report={action,messages:['TRADE MANAGEMENT ALERT — '+action+' — NOT A NEW ENTRY — AUTO ORDERS OFF'],charts:[img]};
 const input={market,prefs,monitor:{decision,charts:[img],zone629:{...zone629,price,state:{...zone629.state,cursor:close}}},claims:[{primary:true,frame:'5m',close,report}]};
 const s=combinedReport629(input).messages[0];
 assert.match(s,action==='EXIT'?/Final \+93.00 pts/:action==='SL'?/Final -131.06 pts/:/Final \+393.19 pts/);
 assert.match(s,/T1: .*HIT @ .*22:40:00 IST/);assert.doesNotMatch(s,/pending/i);
 if(action==='TARGET')assert.doesNotMatch(s,/Not Reached/);
 else {assert.match(s,/T2: .*Not Reached/);assert.match(s,/T3: .*Not Reached/);}
 if(action==='EXIT'&&side==='BUY')console.log(s);
 panel.candles=[];
 if(action!=='TARGET')assert.match(combinedReport629(input).messages[0],/Unverified/);
 });
}

for(const side of ['BUY','SELL'])for(const dual of [true,false])test('Telegram HOLD '+side+' dual='+dual,()=>{
 const m=structuredClone(monitor),cs=structuredClone(claims);
 if(!dual)delete m.zone629;
 for(const c of cs)c.report.charts[0].panels[0].holdSide=side;
 m.charts[0].panels[0].holdSide=side;
 if(side==='SELL')m.decision.plan={...plan,side,stop:49236.46,target:48590.62};
 const expected=side==='SELL'?'🔴 HOLD SELL':'🟢 HOLD BUY';
 for(const telegramText of [true,false]){
  const r=combinedReport629({market,prefs:{...prefs,telegramText},monitor:m,claims:cs});
  const text=telegramText?r.messages[0]:r.charts[0].caption;
  assert.ok(text.includes(expected),text);
  assert.doesNotMatch(text,/🟢 HOLD SELL|🔴 HOLD BUY/);
  assert.equal(r.charts.length,1);
  assert.equal(r.messages.length,telegramText?1:0);
 }
});
test('one photo, long caption, ten levels and HD button',async()=>{
 const old={...process.env};Object.assign(process.env,{HD629_ACTIVE:'true',CONTROL_TOKEN:'test',CONTROL_URL:'https://629.asstrades.workers.dev'});
 try{
 const r=combinedReport629({market,prefs,monitor,claims}),ops=[];
 const fetchFn=async(url,{body})=>{
  if(url.includes('/hd629/store/')){ops.push('store');return new Response(null,{status:204})}
  const op=url.split('/').pop();ops.push(op);
  if(op==='getMe')return Response.json({ok:true,result:{username:'asstradesbot'}});
  assert.equal(op,'sendPhoto');assert(body.get('caption').length<=1024);assert(body.has('photo'));
  const reply_markup=JSON.parse(body.get('reply_markup'));assert.match(reply_markup.inline_keyboard[0][0].text,/View Original HD/);
  return Response.json({ok:true,result:{reply_markup,chat:{id:42},photo:[{file_id:'mock',width:981,height:2560}],message_id:11}});
 };
 const s=createDeliverySenders({botToken:'mock',chatId:'42',charts:r.charts,fetchFn,renderChart:async()=>new Uint8Array(202),compactDelivery:true});
 await s.telegram({id:'ASSTRADES-V10:BTCUSD:preview',channel:'telegram',messages:[r.messages[0]+'\n\nInfo · '+'x'.repeat(1100)]});
 assert.deepEqual(ops,['getMe','store','sendPhoto']);
 }finally{process.env=old}
});
