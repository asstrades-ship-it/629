import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const api=await import('data:text/javascript;base64,'+Buffer.from(source+
 '\nexport {statusAt,strategyDecision,telegramMonitor,alertPage629,reportPlan,monitorSettings,scheduledReport629,planSharedDelivery,coordinateDelivery};').toString('base64'));
const settings=api.monitorSettings(),frame='5m',step=300000,nowMs=Math.floor(Date.now()/step)*step;
const bar=(ts,high=90000,low=90000)=>({ts,open:90000,close:90000,high,low,volume:100});
const snapshot={account:'ASSTRADES',market:'BTCUSD',version:1,tf:frame,price:90000,candleTs:nowMs-step,
 generatedAt:nowMs,researchOnly:true,liveDelivery:false,autoOrders:false,changes:[{}],researchPlan:null};
const retest={frame,close:nowMs,message:'RETEST_BUY 89000 – 91000'};
test('scheduled reports include fresh MA crossover, trend and breakout/retest information',()=>{
 const rows=[bar(nowMs-step)],decision=wait;
 const page=api.alertPage629(decision,{bar:rows.at(-1),rows,closed:nowMs},null,settings);
 const events=[
  {frame:'1h',close:nowMs-1,message:'WMA12C / EMA21C crossed ABOVE • WMA12C 100 • EMA21C 99 • price 101'},
  {frame:'15m',close:nowMs-1,message:'BULLISH → MIXED • WMA12C 100 • EMA21C 99'},
  {frame:'30m',close:nowMs-1,message:'BREAKOUT EMA50 HIGH • source HLC • price 102'},
  {frame:'2h',close:nowMs-1,message:'FAILED_RETEST WMA12 LOW • source HLC • price 98'},
 ];
 const report=api.scheduledReport629({page,decision,previousAlert:null,
  charts:[{panels:[{tf:'5m'},{tf:'15m'},{tf:'1h'}]},{mtfEvent:true,panels:Array(10).fill({})},
   {page,summary:Array(10).fill({tf:'1m',close:100,closedAt:nowMs})}],
  events,settings:{...settings,every5mStatus:true},tf:frame,nowMs});
 assert.equal(report.messages.length,1);
 for(const event of events){
  assert.ok(report.messages[0].includes(event.frame+' • '),event.frame);
  assert.ok(report.messages[0].includes(event.message),event.message);
 }
 assert.equal(report.charts.length,2);
});
function run(decision,rows,previousAlert,events=[],summary=true){
 const page=api.alertPage629(decision,{bar:rows.at(-1),rows,closed:rows.at(-1).ts+step},previousAlert,settings);
 const charts=[{panels:[1]},{panels:[2]}];
 if(summary)charts.push({page,summary:Array(10).fill({})});
 const report=api.scheduledReport629({page,decision,previousAlert,charts,events,settings,tf:frame,nowMs});
 const deliveries=api.planSharedDelivery(snapshot,null,{nowMs,monitor:{report,triggered:true,fastSummary:'noise'}});
 if(report.silent)assert.deepEqual(deliveries,[]);
 else if(summary){
  assert.deepEqual(deliveries.map(d=>d.channel),['telegram','push']);
  assert.equal(report.charts.length,1);
  assert.equal(report.charts[0].summary.length,10);
  assert.ok(report.charts[0].caption.length<=1024);
  assert.ok(report.charts[0].caption.includes(report.body));
 }
 return {report,trade:page.trade,deliveries};
}
const open=(action,closed=nowMs,rr=5)=>api.reportPlan({rows:[bar(closed-step)],frame,nowMs:closed,signal:{action},atr:200,rr});
const wait={action:'WAIT',reason:'NO_SIGNAL'};
for(const side of ['BUY','SELL']){
 const fresh=open(side),rows=[bar(nowMs-step)];
 const {plan}=open(side,nowMs-step);
 const saved=run({action:side,plan},[bar(nowMs-2*step)]).trade;
 const hold={action:'WAIT',reason:'HOLD',plan};
 const hit=price=>side==='BUY'?bar(nowMs-step,price):bar(nowMs-step,90000,price);
 test(side+' fresh and confirmed same-side re-entry have distinct text and one photo',()=>{
  for(const prior of [undefined,{...saved,exit:{action:'SL'}}]){
   const {report}=run(fresh,rows,prior,[retest]);
   assert.equal(report.messages.length,1);
   assert.ok(report.messages[0].includes((prior?'CONFIRMED RE-ENTRY ':'FRESH ')+side));
   assert.ok(report.messages[0].includes('Entry: '+fresh.plan.entry));
   assert.ok(report.messages[0].includes('Original SL: '+fresh.plan.stop));
   for(const t of report.charts[0].page.trade.targets)assert.ok(report.messages[0].includes('T'+t.rr+': '+t.price));
   assert.match(report.body,/CONFIRMED RETEST/);
   assert.equal(report.eventKey,'5m:'+(nowMs-step));
  }
 });
 test(side+' stale entry and unchanged open position stay silent',()=>{
  assert.ok(run({action:side,plan},[bar(nowMs-2*step)]).report.silent);
  assert.ok(run(hold,rows,saved).report.silent);
 });
 test(side+' SL wins ambiguous candle, retest retained, no false target',()=>{
  const bars=[bar(nowMs-step,99000,80000)];
  const decision=api.reportPlan({previous:plan,rows:bars,frame,nowMs});
  const {report,trade}=run(decision,bars,saved,[retest]);
  assert.match(report.messages[0],/STOP LOSS HIT/);
  for(const line of ['Entry: '+plan.entry,'Original SL: '+plan.stop,'Exit price: '+decision.price,
   'Final points: -300.00'])assert.ok(report.messages[0].includes(line),line);
  assert.match(report.body,/CONFIRMED RETEST/);
  assert.doesNotMatch(report.body,/T1 HIT/);
  assert.equal(trade.stop,plan.stop);
 });
 test(side+' simultaneous T1 T2 T3 T5 and target close share one photo',()=>{
  const bars=[hit(plan.target)];
  const decision=api.reportPlan({previous:plan,rows:bars,frame,nowMs});
  const {report}=run(decision,bars,saved);
  assert.equal(report.messages.length,1);
  assert.match(report.messages[0],/TARGET HIT.*T1 HIT.*T2 HIT.*T3 HIT.*T5 HIT/s);
  assert.match(report.body,/TARGET HIT.*T1 HIT.*T2 HIT.*T3 HIT.*T5 HIT/s);
 });
 test(side+' multiple milestones are not repeated after restart or reversal',()=>{
  const bars=[hit(saved.targets[1].price)];
  const {trade,report}=run(hold,bars,saved);
  assert.match(report.body,/T1 HIT.*T2 HIT/s);
  assert.equal(report.messages.length,1);
  assert.match(report.messages[0],/T1 HIT.*T2 HIT/s);
  assert.ok(run(hold,bars,JSON.parse(JSON.stringify(trade))).report.silent);
  assert.ok(run(hold,[bar(nowMs)],trade).report.silent);
 });
 test(side+' simultaneous EXIT, T1 and distinct retests are all retained once',()=>{
  const bars=[hit(saved.targets[0].price)];
  const decision=api.reportPlan({previous:plan,rows:bars,frame,nowMs,signal:{action:side==='BUY'?'SELL':'BUY'}});
  const {report}=run(decision,bars,saved,[retest,retest,{...retest,message:'S05 WMA12_RETEST_OK_LONG'}]);
  assert.equal(report.messages.length,1);
  assert.match(report.messages[0],/STRATEGY EXIT.*T1 HIT.*CONFIRMED RETEST/s);
  assert.match(report.body,/STRATEGY EXIT.*T1 HIT.*BUY\/S05/s);
  assert.doesNotMatch(report.body,/BUY\/BUY/);
 });
}
test('ordinary WAIT, pending retests and stale or future confirmations stay silent',()=>{
 assert.ok(run(wait,[bar(nowMs-step)],null,[{...retest,message:'WAIT RETEST'},{...retest,close:nowMs-step},{...retest,close:nowMs+step}]).report.silent);
});
test('confirmed retest is image only, with independent mobile when summary disabled',()=>{
 const args=[wait,[bar(nowMs-step)],null,[retest]];
 const {report}=run(...args);
 assert.deepEqual(report.messages,[]);
 assert.match(report.body,/CONFIRMED RETEST/);
 assert.deepEqual(run(...args,false).deliveries.map(d=>d.channel),['push']);
});
test('mobile only never renders a chart and Telegram only never pushes',async()=>{
 const {report}=run(open('BUY'),[bar(nowMs-step)]);
 for(const mobile of [true,false]){
  let rendered=0,pushed=0;
  const transport={botToken:'fixture',chatId:'42',subscription:{endpoint:'https://fcm.googleapis.com/test',keys:{auth:'x',p256dh:'y'}},
   sendNotification:async()=>{pushed++},renderChart:async chart=>{assert.equal(chart.summary.length,10);rendered++;return new Uint8Array([1])},
   fetchFn:async()=>Response.json({ok:true,result:{username:'ASSTRADESBot',message_id:1,chat:{id:42},photo:[{file_id:'fixture',width:1,height:1}]}})};
  const result=await api.coordinateDelivery({monitor:{report},snapshot,nowMs,approved:true,automatic:true,
   settings:{...snapshot,mode:'CLOUD_ACTIVE'},provider:'CLOUD',channels:{mobile,telegram:!mobile},transport,
   ledger:{claim:async()=>true,finish:async()=>true}});
  assert.equal(result.sent,true,JSON.stringify(result));
  assert.deepEqual([rendered,pushed],mobile?[0,1]:[1,0]);
 }
});
test('scheduled scanner confirms a completed range retest without an entry or panel images',()=>{
 const rows=Array.from({length:240},(_,i)=>({ts:nowMs-(240-i)*step,open:100,high:102,low:98,close:100+(i%2),volume:10}));
 Object.assign(rows.at(-2),{close:105,high:106});
 Object.assign(rows.at(-1),{open:105,low:102,high:107,close:106});
 const scan=(alerts,entries=false)=>api.telegramMonitor({automatic:true,histories:{'5m':rows},tf:frame,nowMs,changes:[],
  settings:{...settings,breakoutEntry:entries,retestEntry:entries,charts:false,alerts,alertFrames:[frame],images:['VOLUME']}});
 const enabled=scan(['retest'],true);
 assert.equal(enabled.decision.action,'BUY');
 assert.equal(enabled.decision.plan.reason,'CONFIRMED_RETEST_NO_FRESH_CROSSOVER');
 const result=scan(['retest']);
 assert.equal(result.decision.action,'WAIT');
 assert.deepEqual(result.report.messages,[]);
 assert.ok(result.report.charts.length<=1);
 assert.ok(scan(['break']).report.silent);
});
test('default WMA12C keeps same-frame ADX gate without an RSI or 15m trend dependency',()=>{
 assert.equal(settings.signalTf,'5m');
 assert.deepEqual(settings.strategies,[]);
 const plans=[{strategy:'WMA12C',side:'BUY',status:'RESEARCH_CANDIDATE'}];
 const decide=(adx,rsi)=>{
  const values=v=>Array(200).fill(v);
  const status=api.statusAt(values({ts:nowMs-step,close:100}),'5m',
   {wma12:values(99),ema21:values(98),adx14:values(adx),rsi14:values(rsi)},199);
  return api.strategyDecision(plans,status.status).decision;
 };
 assert.equal(decide(19,55),'WAIT');
 assert.equal(decide(20,1),'BUY');
 assert.equal(decide(20,99),'BUY');
});
test('dashboard local preview cannot send externally and Telegram test uses current status',()=>{
 const html=readFileSync(new URL('../../../index.html',import.meta.url),'utf8');
 const local=html.split("getElementById('testAlertBtn').addEventListener")[1].split('});')[0];
 assert.match(local,/showBanner/);
 assert.doesNotMatch(local,/triggerAlert|sendExternalAlerts|fetch\(|sendTelegramAlert/);
 assert.match(html,/testTelegramBtn'.*fetch\(base\+'current-status'/);
});
