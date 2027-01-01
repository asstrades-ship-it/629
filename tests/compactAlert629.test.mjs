import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedReport629,deliverCombined629} from '../src/github/combinedDelivery629.mjs';
import {compactMtf629} from '../src/github/compactAlert629.mjs';

const at=Date.parse('2026-12-28T08:20:00+05:30'),entryAt=at-900000,market='BTCUSD';
const prefs={markets:[market],telegramText:true,charts:true,hdChart:false,darkChart:false,strategies:['S02','S01']};
const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
const panels=frames.map(tf=>({tf,closedAt:at,close:48465.5,signal:tf==='5m'?'HOLD':['3m','2h','4h','6h'].includes(tf)?'SELL':'WAIT',direction:['15m','30m','2h'].includes(tf)?'MIXED':tf==='1h'?'LONG':'SHORT',holdSide:tf==='5m'?'SELL':null,signalScope:tf==='5m'?'ENTRY':'CHART_ONLY'}));
const chart=(p=panels,n=1)=>({market,pageNumber:n,eventSnapshotClose:at,panels:p,caption:'629 BTCUSD Image '+n});
const plan={market,side:'SELL',entry:48657,stop:48850.68,risk:193.68,target:48075.96,frame:'5m',closed:entryAt,reason:'WMA12_CLOSE_SHORT'};
const report=(actions,charts=[chart()])=>({action:actions.length===1?actions[0]:'EVENTS',actions,frame:'5m',eventClose:at,eventKey:'5m:'+(at-300000)+':EVENTS',messages:['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n629 BTCUSD\nold verbose event'],charts,silent:false});
const event=(action,message,frame='5m',close=at)=>({action,message,frame,close});
const retest=event('RETEST','WMA12L RETEST CONFIRMED SHORT | MA 48598.86 | PRICE 48465.50');
const target=event('TARGET_1','TARGET 1 REACHED | SELL | NOT A NEW ENTRY\nOriginal SELL candle close: 2026-12-28 08:05:00 IST\nEntry: 48657.00 | T1: 48463.32 | SL: 48850.68 | Final target: 48075.96');
function holdReport({p=panels,decision={action:'WAIT',reason:'HOLD',plan},events=[retest,target],r=report(['RETEST','TARGET_1'],[chart(p)]),options=prefs}={}){
 return combinedReport629({market,claims:[{frame:'5m',close:at,report:r}],prefs:options,monitor:{decision,approvedEvents:events}});
}
test('live 08:20 example: one compact HOLD SELL, target achieved, no new entry',()=>{
 const out=holdReport(),msg=out.messages[0];
 assert.equal(out.messages.length,1);assert.equal(out.charts.length,1);
 assert.match(msg,/🟩 TARGET 1 REACHED/);assert.match(msg,/🔴 HOLD SELL — EXISTING SIGNAL/);
 assert.match(msg,/NO NEW ENTRY/);assert.doesNotMatch(msg,/FRESH SELL/);
 assert.match(msg,/Original SELL: 48657\.00 \| 2026-12-28 08:05:00 IST/);
 assert.match(msg,/Current close: 48465\.50 \(\+191\.50 pts\)/);
 assert.match(msg,/T1: 48463\.32 \| HIT @ 2026-12-28 08:20:00 IST\nT2: 48269\.64 \| NOT CONFIRMED\nT3: 48075\.96 \(FINAL\) \| NOT CONFIRMED/);
 assert.equal((msg.match(/Snapshot:/g)??[]).length,1);assert.ok(msg.length<900);
 assert.match(out.charts[0].caption,/HOLD SELL — EXISTING SIGNAL/);
 assert.match(msg,/1m, 1d \| 🔴 SHORT \/ 🟡 WAIT/);
 assert.match(msg,/3m, 4h, 6h \| 🔴 SHORT \/ 🔴 SELL/);
 assert.match(msg,/5m \| 🔴 SHORT \/ 🔴 HOLD SELL \| ENTRY FRAME/);
});
for(const side of ['BUY','SELL'])test('only exact fresh '+side+' reason labels RETEST ENTRY CONFIRMED',()=>{
 const sign=side==='BUY'?1:-1,price=100;
 const newPlan={...plan,side,closed:at,entry:price,risk:5,stop:price-sign*5,target:price+sign*15,reason:'CONFIRMED_RETEST_NO_FRESH_CROSSOVER'};
 const p=panels.map(x=>x.tf==='5m'?{...x,signal:side,holdSide:null}:x);
 const r={silent:false,eventKey:'5m:'+(at-300000),messages:['SIGNAL ALERT — FRESH '+side+' — AUTO ORDERS OFF\n629 BTCUSD\nold entry'],charts:[chart(p)]};
 const e=event('RETEST','WMA12'+(side==='BUY'?'H RETEST CONFIRMED LONG':'L RETEST CONFIRMED SHORT'));
 const out=combinedReport629({market,claims:[{primary:true,frame:'5m',close:at,report:r}],prefs,monitor:{decision:{action:side,plan:newPlan},approvedEvents:[e]}});
 const msg=out.messages[0];
 assert.match(msg,new RegExp('FRESH '+side+' — RETEST ENTRY CONFIRMED'));
 assert.doesNotMatch(msg,/EXISTING SIGNAL/);
 assert.match(out.charts[0].caption,new RegExp('FRESH '+side+' — RETEST ENTRY CONFIRMED'));
 assert.match(msg,/ENTRY RETEST/);assert.match(msg,/Entry: 100\.00/);
});
test('08:05 SELL crossover plus opposite LONG retest stays fresh SELL, not retest entry',()=>{
 const newPlan={...plan,closed:at};
 const r={silent:false,eventKey:'5m:'+(at-300000),messages:['SIGNAL ALERT — FRESH SELL — AUTO ORDERS OFF\n629 BTCUSD'],charts:[chart(panels.map(x=>x.tf==='5m'?{...x,signal:'SELL'}:x))]};
 const out=combinedReport629({market,claims:[{primary:true,frame:'5m',close:at,report:r}],prefs,monitor:{decision:{action:'SELL',plan:newPlan},approvedEvents:[event('RETEST','WMA12L RETEST CONFIRMED LONG')]}});
 assert.match(out.messages[0],/FRESH SELL — ENTRY CONFIRMED/);
 assert.match(out.messages[0],/LONG \| INFORMATION ONLY — NOT A NEW ENTRY/);
 assert.doesNotMatch(out.messages[0],/RETEST ENTRY CONFIRMED/);
});
test('opposite retest with existing short never promotes a BUY entry',()=>{
 const out=holdReport({events:[event('RETEST','WMA12L RETEST CONFIRMED LONG'),target]});
 assert.match(out.messages[0],/HOLD SELL/);assert.match(out.messages[0],/LONG \| INFORMATION ONLY — NOT A NEW ENTRY/);
 assert.doesNotMatch(out.messages[0],/FRESH BUY/);
});
test('standalone retest without active plan is information only',()=>{
 const out=holdReport({decision:{action:'WAIT',reason:'NO_SIGNAL'},events:[retest],r:report(['RETEST'])});
 assert.match(out.messages[0],/NOT A NEW ENTRY/);
 assert.doesNotMatch(out.messages[0].split('ALL TIMEFRAMES')[0],/HOLD SELL|FRESH SELL|RETEST ENTRY CONFIRMED/);
});
test('WAIT DATA or contradictory chart cannot assert HOLD',()=>{
 for(const [decision,p] of [[{action:'WAIT',reason:'WAIT_DATA',plan},panels],[{action:'WAIT',reason:'HOLD',plan},panels.map(x=>x.tf==='5m'?{...x,signal:'WAIT',holdSide:null}:x)]]){
  const out=holdReport({decision,p});
  assert.doesNotMatch(out.messages[0].split('ALL TIMEFRAMES')[0],/EXISTING SIGNAL/);
 }
});
test('text off: photo still labels HOLD vs new entry; all 10 frames retain same color status',()=>{
 const out=holdReport({options:{...prefs,telegramText:false}});
 assert.equal(out.messages.length,0);assert.equal(out.charts.length,1);
 assert.match(out.charts[0].caption,/HOLD SELL — EXISTING SIGNAL/);
 assert.match(out.charts[0].caption,/NO NEW ENTRY/);
 const list=compactMtf629(panels,at).slice(1).filter(l=>l.includes(' | ')).flatMap(l=>l.split(' | ')[0].split(', '));
 assert.deepEqual(list.sort(),[...frames].sort());
});
test('older timeframe retest never borrows latest active plan or date',()=>{
 const earlier=at-300000,r={...report(['RETEST']),frame:'15m',eventClose:earlier};
 const out=combinedReport629({market,claims:[{frame:'15m',close:earlier,report:r},{frame:'5m',close:at,report:report(['TARGET_1'])}],prefs,monitor:{decision:{action:'WAIT',reason:'HOLD',plan},approvedEvents:[event('RETEST','EMA200L RETEST CONFIRMED SHORT','15m',earlier),target]}});
 const message=out.messages[0];
 const start=message.indexOf('15M |');
 assert.ok(start>=0);
 assert.ok(message.indexOf('5M |')<start);
 const first=message.slice(start).split('\n\n')[0];
 assert.match(first,/15M \| 2026-12-28 08:15:00 IST/);
 assert.doesNotMatch(first,/HOLD SELL|FRESH SELL/);
});

test('previously reached T1 is shown only for the exact active entry milestone marker',()=>{
 const p=panels.map(x=>x.tf==='5m'?{...x,signalMarker:{authorized:true,closedAt:entryAt,side:'SELL'},milestoneMarkers:[{side:'T1',price:48463.32,closedAt:at-300000}]}:x);
 const out=holdReport({p,events:[retest],r:report(['RETEST'],[chart(p)])});
 assert.match(out.messages[0],/T1: 48463\.32 \| HIT @ 2026-12-28 08:15:00 IST/);
 const unrelated=p.map(x=>x.tf==='5m'?{...x,signalMarker:{...x.signalMarker,closedAt:entryAt-300000}}:x);
 assert.doesNotMatch(holdReport({p:unrelated,events:[retest],r:report(['RETEST'],[chart(unrelated)])}).messages[0],/T1: 48463\.32 \| HIT @/);
});


test('target status never infers a hit from current price',()=>{
 const p=panels.map(x=>x.tf==='5m'?{...x,close:48200}:x);
 const out=holdReport({
  p,events:[retest],r:report(['RETEST'],[chart(p)])
 });
 assert.match(out.messages[0],/T1: 48463\.32 \| NOT CONFIRMED/);
 assert.doesNotMatch(out.messages[0],/HIT @/);
});

test('target status rejects unrelated entry event',()=>{
 const wrong={
  ...target,
  message:target.message.replace('08:05:00','08:00:00')
 };
 const out=holdReport({events:[retest,wrong]});
 assert.match(out.messages[0],/T1: 48463\.32 \| NOT CONFIRMED/);
 assert.doesNotMatch(out.messages[0],/HIT @/);
});

test('target hit keeps earliest confirmed timestamp',()=>{
 const p=panels.map(x=>x.tf==='5m'?{
  ...x,
  signalMarker:{
   authorized:true,closedAt:entryAt,side:'SELL'
  },
  milestoneMarkers:[
   {side:'T1',price:48463.32,closedAt:at-300000},
   {side:'T1',price:48463.32,closedAt:at}
  ]
 }:x);
 const out=holdReport({p,r:report(['RETEST','TARGET_1'],[chart(p)])});
 assert.match(out.messages[0],/T1: 48463\.32 \| HIT @ 2026-12-28 08:15:00 IST/);
});

test('print final generated HOLD alert preview',()=>{
 const out=holdReport();
 console.log('\nTEST PREVIEW - NOT A LIVE SIGNAL\n'+out.messages[0]+'\n');
 assert.equal(out.messages.length,1);
 assert.equal(out.charts.length,1);
});


test('unrelated target never displays as current HOLD achievement',()=>{
 const wrong={
  ...target,
  message:target.message.replace('08:05:00','08:00:00')
 };
 const out=holdReport({events:[retest,wrong]});
 const msg=out.messages[0];
 assert.match(msg,/T1: 48463\.32 \| NOT CONFIRMED/);
 assert.match(msg,/NOT VERIFIED FOR THIS ENTRY/);
 assert.doesNotMatch(msg,/TARGET 1 REACHED/);
 assert.doesNotMatch(msg,/HIT @/);
});


function terminalPreview(action,wrong=false,sameBar=false){
 const price=action==='SL'?plan.stop:
  action==='TARGET'?plan.target:48470;

 const decision={
  action,completedPlan:plan,price,closed:at
 };

 const p=panels.map(x=>x.tf==='5m'?{
  ...x,
  signal:action,
  holdSide:null,
  signalMarker:{
   authorized:true,
   side:plan.side,
   price:plan.entry,
   closedAt:wrong?entryAt-300000:entryAt
  },
  terminalMarker:{
   side:action,
   closeSide:plan.side,
   price,
   closedAt:at
  },
  milestoneMarkers:[
   {side:'T1',price:48463.32,
    closedAt:sameBar?at:at-300000}
  ]
 }:x);

 const r={
  ...report([action],[chart(p)]),
  messages:[
   'TRADE MANAGEMENT ALERT — '+action+
   ' — NOT A NEW ENTRY — AUTO ORDERS OFF'
  ]
 };

 return combinedReport629({
  market,claims:[{
   primary:true,frame:'5m',close:at,report:r
  }],
  prefs,monitor:{decision,approvedEvents:[]}
 });
}

for(const action of ['SL','EXIT','TARGET']){
 test('compact closed-cycle '+action,()=>{
  const out=terminalPreview(action);
  const msg=out.messages[0];

  assert.equal(out.messages.length,1);
  assert.equal(out.charts.length,1);
  assert.match(msg,/CYCLE CLOSED/);
  assert.match(msg,/NO NEW ENTRY/);
  assert.match(msg,/Original SELL: 48657\.00/);
  assert.match(msg,/Closed: 2026-12-28 08:20:00 IST/);
  assert.match(msg,/T1: 48463\.32 \| HIT @ 2026-12-28 08:15:00 IST/);

  if(action==='TARGET')
   assert.match(msg,/T3: 48075\.96 \(FINAL\) \| HIT @ 2026-12-28 08:20:00 IST/);
  else
   assert.match(msg,/T3: 48075\.96 \(FINAL\) \| NOT CONFIRMED/);

  console.log('\nTEST ONLY — '+action+'\n'+msg+'\n');
 });
}

test('terminal ignores milestones from unrelated entry',()=>{
 const msg=terminalPreview('SL',true).messages[0];
 assert.match(msg,/T1: 48463\.32 \| NOT CONFIRMED/);
});

test('same-candle stop loss does not assume target first',()=>{
 const msg=terminalPreview('SL',false,true).messages[0];
 assert.match(msg,/T1: 48463\.32 \| NOT CONFIRMED/);
});

