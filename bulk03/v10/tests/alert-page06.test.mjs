import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const load=id=>import('data:text/javascript;base64,'+Buffer.from(source+
 '\nexport {alertPage629,reportPlan,reportParts,monitorSettings,telegramMonitor,snapshotApi,scanCloud,alertLabel,waitReasons629};').toString('base64')+'#'+id);
const api=await load(1),frame='5m',step=300000,closed=Math.floor(Date.now()/step)*step-step;
const settings=api.monitorSettings(),bar=(ts,close,high=close,low=close)=>({ts,open:close,close,high,low,volume:100});
const ctx=rows=>({rows,bar:rows.at(-1),closed:rows.at(-1).ts+step});
const page=(decision,rows,saved)=>api.alertPage629(decision,ctx(rows),saved,settings);
for(const side of ['BUY','SELL']){
 const sign=side==='BUY'?1:-1;
 const rows=[bar(closed-step,90000)];
 const initial=api.reportPlan({rows,frame,nowMs:closed,signal:{action:side},atr:200,rr:3});
 const first=page(initial,rows);
 const [one,two,three,five]=first.trade.targets;
 const candle=bar(closed,90000+sign*80,side==='BUY'?one.price:90010,side==='SELL'?one.price:89990);
 const hold={action:'WAIT',reason:'HOLD',plan:initial.plan};
 test(side+' running, favorable excursion, T1 hit with T2 pending, reversal and repeated bar',()=>{
  assert.equal(first.opportunity,'FRESH '+side);
  assert.equal(first.trade.best,0);
  assert.equal(three.price,initial.plan.target);
  assert.ok([one,two,three,five].every((t,i,a)=>!i||sign*(t.price-a[i-1].price)>0));
  const run=page(hold,[candle],first.trade);
  assert.equal(run.next.rr,2);
  assert.deepEqual(run.trade.targets.map(t=>t.hit),[true,false,false,false]);
  const rev=page(hold,[bar(closed+step,90000-sign*90)],run.trade);
  assert.equal(rev.trade.best,Math.abs(one.price-90000));
  assert.equal(rev.trade.stop,initial.plan.stop);
  assert.deepEqual(page(hold,[candle],rev.trade).trade,rev.trade);
  assert.equal((rev.current-rev.trade.entry)*sign,-90);
 });
 test(side+' stop-first, EXIT, re-entry and closed history',()=>{
  const previous=initial.plan;
  const stop=api.reportPlan({previous,rows:[bar(closed,90000,99000,80000)],frame,nowMs:closed+step});
  assert.equal(stop.action,'SL');
  assert.equal(page(stop,[bar(closed,90000,99000,80000)],first.trade).trade.targets[0].hit,false);
  const exit=api.reportPlan({previous,rows:[candle],frame,nowMs:closed+step,signal:{action:sign>0?'SELL':'BUY'}});
  const done=page(exit,[candle],first.trade);
  assert.equal(done.trade.exit.action,'EXIT');
  assert.equal(done.active,false);
  const wait=page({action:'WAIT',reason:'NO_FRESH_CROSSOVER'},[candle],done.trade);
  assert.equal(wait.trade.closed,closed);
  const next=page({...initial,plan:{...previous,closed:closed+2*step}},[bar(closed+step,90000)],done.trade);
  assert.equal(next.opportunity,'RE-ENTRY '+side);
  assert.equal(next.trade.best,0);
 });
 test(side+' snapshot round trip through SQLite and a new Worker instance',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec("CREATE TABLE v10_background_settings(account,mode,tf); INSERT INTO v10_background_settings VALUES('ASSTRADES','CLOUD_ACTIVE','5m'); CREATE TABLE v10_latest_snapshot(account,market,tf,candle_ts,generated_at,payload,PRIMARY KEY(account,market,tf))");
  const env={CONTROL_TOKEN:'x'.repeat(40),CONTROL_DB:{prepare:q=>({bind:(...args)=>({run:()=>({meta:db.prepare(q).run(...args)}),first:()=>db.prepare(q).get(...args)})})}};
  const alertState=page(hold,[candle],first.trade).trade;
  const snapshot={account:'ASSTRADES',version:1,market:'BTCUSD',researchOnly:true,liveDelivery:false,autoOrders:false,
   tf:frame,candleTs:closed,generatedAt:Date.now(),price:candle.close,fastCloses:{},researchPlan:initial.plan,alertState};
  const url='https://example.invalid/background/snapshot?tf=5m';
  const res=await api.snapshotApi(new Request(url,{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN},body:JSON.stringify(snapshot)}),env,'CLOUD',null);
  assert.equal(res.status,200);
  const restarted=await load(side);
  const restored=await (await restarted.snapshotApi(new Request(url),env)).json();
  assert.deepEqual(restored.alertState,alertState);
  const later=restarted.alertPage629({...hold,plan:restored.researchPlan},ctx([bar(closed+step,90000)]),restored.alertState,settings);
  assert.equal(later.next.rr,2);
  assert.equal(later.trade.best,alertState.best);
 });
}
test('all WAIT captions retain distinct same-bar reasons and only actual blocking levels',()=>{
 for(const side of ['BUY','SELL']){
  const level={tf:'15m',indicator:'EMA50C',price:91500,rr:1};
  const decision={action:'WAIT',reason:'LOW_VOLUME'};
  const context={evaluated:true,signals:[],volume:{pass:false,state:'LOW_VOLUME'},range:{phase:'BREAKOUT'},
   base:{decision:'WAIT',reason:'WAIT_OBSTACLE',market:'MIXED',candidate:side},
   plan:{side,status:'WAIT_OBSTACLE',targets:[level,level,{...level,tf:'1h',indicator:'WMA144C',price:91600},{...level,price:92000,rr:3}]}};
  const reasons=api.waitReasons629(decision,context);
  const report=api.reportParts({decision,frame,nowMs:closed,charts:[{},{},{}],page:{reasons}});
  assert.deepEqual(report.messages,[]);
  for(const {caption} of report.charts){
   assert.ok(caption.length<=1024);
   assert.ok(caption.indexOf('Volume filter')<caption.indexOf('Mixed trend'));
   assert.equal(caption.split('15m EMA50C').length,2);
   assert.ok(caption.includes('1h WMA144C '+(side==='BUY'?'Resistance':'Support')+' 91600.00'));
   assert.match(caption,/Retest pending/);
   assert.doesNotMatch(caption,/92000|Research/i);
  }
 }
});
test('missing data does not create a position or indicators',()=>{
 const m=api.telegramMonitor({histories:{},settings,nowMs:closed,tf:frame,changes:[]});
 const p=m.report.charts.at(-1)?.page;
 if(!p){assert.deepEqual(m.report.messages,[]);return;}
 assert.equal(p.trade,null);assert.equal(p.active,false);
 assert.equal(p.opportunity,'WAIT DATA');assert.equal(p.current,undefined);
 assert.deepEqual(p.reasons,['Data unavailable']);
});
test('transport labels preserve TEST and non-live warning',()=>{
 assert.equal(api.alertLabel('RESEARCH TEST — NOT A LIVE SIGNAL'),'TEST — NOT A LIVE SIGNAL');
 assert.equal(api.alertLabel('629 V12 AUTO RESEARCH | BTCUSD').includes('RESEARCH'),false);
});
test('all strategies fit the caption limit and an older signal cannot leak into a fresh candle',()=>{
 const signals=Array.from({length:26},(_,i)=>({action:'WAIT',reason:'NO_TEST_CROSS_'+i}));
 const decision={action:'WAIT',reason:'NO_SIGNAL'};
 const context={evaluated:true,signals,volume:{pass:true},range:null};
 const reasons=api.waitReasons629(decision,context);
 assert.equal(reasons.length,27);
 assert.deepEqual(api.waitReasons629(decision,{...context,evaluated:false}),['No signal']);
 const report=api.reportParts({frame,decision,nowMs:closed,charts:[{},{},{}],
  strategies:signals.map((_,i)=>'S'+(i+1)),page:{reasons,strategy:'Combined'}});
 for(const chart of report.charts){
  assert.ok(chart.caption.length<=1024);
  assert.ok(chart.caption.includes('NO TEST CROSS 25'));
 }
});
test('configured T5 remains the exit, T3 is a milestone and a final hit locks the position',()=>{
 const initial=api.reportPlan({frame,rows:[bar(closed-step,90000)],nowMs:closed,signal:{action:'BUY'},atr:200,rr:5});
 const p=page(initial,[bar(closed-step,90000)]);
 const third=bar(closed,90000,p.trade.targets[2].price);
 const onThird=api.reportPlan({previous:initial.plan,rows:[third],frame,nowMs:closed+step});
 const milestone=page(onThird,[third],p.trade);
 assert.equal(milestone.next.rr,5);
 const final=bar(closed+step,90000,initial.plan.target+200);
 const hit=api.reportPlan({previous:initial.plan,rows:[final],frame,nowMs:closed+2*step});
 const finished=page(hit,[final],milestone.trade);
 assert.equal(finished.action,'TARGET');
 assert.equal(finished.trade.best,initial.plan.target-90000);
 assert.equal(finished.active,false);
 assert.ok(finished.trade.targets.every(t=>t.hit));
});
