import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reportPlan,reportParts} from '../src/github/reportPlan.mjs';
import {loadCompletedCandles} from '../src/github/combinedPreview.mjs';
import {monitorSettings,telegramMonitor} from '../src/github/telegramMonitor.mjs';
import {createDeliverySenders} from '../src/github/deliverySenders.mjs';
import {STRATEGIES_26} from '../src/core/constants.mjs';
import {strategyDecision} from '../src/github/strategyDecision.mjs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const source=read('../src/worker/production-entry.mjs');
const api={reportPlan,reportParts,monitorSettings,telegramMonitor,loadCompletedCandles,STRATEGIES_26,strategyDecision,createDeliverySenders};
const nowMs=Date.UTC(2026,11,15,12),span=300000,frame='5m';
const charts=[{market:'BTCUSD',caption:'HD',panels:Array(10)}];
const row=(offset,close=90000)=>({ts:nowMs-offset*span,open:close,high:close+10,low:close-10,close,volume:10});
const plan=(side,atr,close)=>({frame,rows:[row(1,close)],signal:{action:side},atr,rr:3,nowMs});
const parts=decision=>api.reportParts({decision,charts,events:[],frame,nowMs});

test('monitor defaults keep fourteen overlays and all strategies selectable',()=>{
 assert.deepEqual(api.monitorSettings().indicators,['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC']);
 assert.deepEqual(api.monitorSettings().strategies,[]);
 assert.equal(api.STRATEGIES_26.length,26);
 for(const {id} of api.STRATEGIES_26)assert.deepEqual(api.monitorSettings(JSON.stringify({strategies:[id]})).strategies,[id]);
 assert.equal(api.strategyDecision([{strategy:'WMA12C',side:'BUY',status:'RESEARCH_CANDIDATE'}],'BULLISH').decision,'BUY');
});
test('production Worker is a self-contained generated adapter bundle',()=>{
 assert.match(read('../src/worker/production-entry.source.mjs'),/withV13Controls/);
 assert.match(source,/629 HD MTF/);
 assert.doesNotMatch(source,/^import\s/m);
});
for(const side of ['BUY','SELL']){
 test(side+' rejects zero, wrong-side and nonfinite risk after tick rounding',()=>{
  for(const atr of [0,-1,null,NaN,Infinity,0.01]){
   assert.deepEqual(api.reportPlan(plan(side,atr)),{action:'WAIT',reason:'INVALID_STOP'});
  }
  const wrong=api.reportPlan(plan(side,0.01,side==='BUY'?89999.95:90000.05));
  assert.equal(wrong.reason,'INVALID_STOP');
  const report=parts(wrong);
  assert.equal(report.messages.length,0);
  assert.equal(report.charts.length,0);
  assert.equal(report.silent,true);
  const valid=api.reportPlan(plan(side,200));
  assert.equal(valid.action,side);
  assert.ok(side==='BUY'?valid.plan.stop<valid.plan.entry:valid.plan.stop>valid.plan.entry);
 });
 for(const event of ['SL','TARGET','EXIT'])test(side+' '+event+' preserves original plan, event close and stable identity',()=>{
  const previous={...api.reportPlan(plan(side,200)).plan,closed:nowMs-3*span};
  const hit=row(2);
  if(event!=='EXIT')hit[(event==='SL')===(side==='BUY')?'low':'high']=event==='SL'?previous.stop:previous.target;
  const signal={action:side==='BUY'?'SELL':'BUY'};
  const decision=api.reportPlan({previous,frame,rows:[row(3),hit,row(1)],signal,nowMs});
  assert.equal(decision.action,event);
  assert.equal(decision.plan,undefined);
  assert.deepEqual(decision.completedPlan,previous);
  assert.equal(decision.closed,event==='EXIT'?nowMs:nowMs-span);
  const report=parts(decision),message=report.messages[0];
  assert.equal(report.messages.length,1);
  assert.equal(report.charts.length,1);
  assert.ok(message.includes(side==='BUY'?'BUY / LONG':'SELL / SHORT'));
  for(const key of ['entry','stop','target'])assert.ok(message.includes(previous[key].toFixed(2)));
  assert.ok(message.includes('Entry candle close: 2026-12-15 17:15:00 IST'));
  const time=event==='EXIT'?'17:30:00 IST':'17:25:00 IST';
  assert.ok(message.includes('Candle close: 2026-12-15 '+time));
  assert.ok(report.charts.every(c=>c.caption.includes(time)));
  assert.equal(report.eventKey,api.reportParts({decision,charts,events:[],frame,nowMs:nowMs+span}).eventKey);
 });
}
test('WAIT stays photo-only under noisy events and no-photo configuration stays silent',()=>{
 const input={decision:{action:'WAIT'},events:[{frame,close:nowMs,message:'TARGET'}],frame,nowMs};
 const report=api.reportParts({...input,charts});
 assert.deepEqual(report.messages,[]);
 assert.equal(report.fallback,'');
 assert.equal(report.charts.length,0);
 assert.equal(api.reportParts({...input,charts:[]}).silent,true);
});
test('missing frame groups do not invent secondary or Master Summary images',()=>{
 const histories={'5m':Array.from({length:250},(_,i)=>row(250-i))};
 const defaults=api.telegramMonitor({
  histories,
  settings:api.monitorSettings(),
  tf:frame,nowMs,changes:[]
 });

 assert.deepEqual(defaults.report.charts,[],
  'default WAIT status stays silent');

 assert.deepEqual(defaults.charts.map(c=>c.pageNumber),[1],
  'only Image 1 is enabled by default');

 const result=api.telegramMonitor({
  histories,
  settings:api.monitorSettings(JSON.stringify({
   charts:true,
   hdChart:true,
   darkChart:true
  })),
  tf:frame,nowMs,changes:[]
 });

 assert.deepEqual(result.report.charts,[],
  'WAIT stays silent even with all images enabled');

 assert.deepEqual(result.charts.map(c=>c.pageNumber),[1,2,3]);
 for(const chart of result.charts){
   const frames=chart.panels??chart.summary;
   assert.equal(frames.length,10);
   assert.equal(frames.filter(p=>!p.missing).length,1);
   assert.equal(frames.find(p=>!p.missing).tf,'5m');
   for(const p of frames.filter(p=>p.missing)){
    assert.equal(p.close,undefined);
    assert.equal(p.candle,undefined);
    assert.equal(p.candles,undefined);
   }
  }
});
test('completed history accepts identical duplicates, ignores current bar, rejects conflicts and malformed series',async()=>{
 const bars=Array.from({length:220},(_,i)=>({...row(220-i),time:row(220-i).ts/1000}));
 const last=bars.at(-1);
 const load=result=>api.loadCompletedCandles(frame,{nowMs,fetchFn:async()=>Response.json({success:true,result})});
 assert.equal((await load([...bars,{...last,close:'90000'},{...last,time:nowMs/1000,close:1e9}])).length,220);
 for(const bad of [{close:90001},{time:last.time+1},{time:last.time+600},{volume:null},{volume:-1},{high:89000},{time:'invalid'},{mock:true}])
  await assert.rejects(load([...bars,{...last,...bad}]),/INVALID_OR_STALE_HISTORY/);
 for(const bad of [bars.slice(0,-1),bars.filter((_,i)=>i!==120),bars.slice(-199)])
  await assert.rejects(load(bad),/INVALID_OR_STALE_HISTORY/);
});
test('open or noncontiguous rows cannot start or close a plan',()=>{
 const previous=api.reportPlan(plan('BUY',200)).plan;
 for(const rows of [[row(0,80000)],[row(3),row(1)],[row(1),row(1)]]){
  for(const active of [previous,null]){
   const d=api.reportPlan({...plan('SELL',200),rows,previous:active});
   assert.equal(d.action,'WAIT');
   assert.equal(d.plan,active);
  }
 }
});
test('unconfirmed direct text or photo is never reported as success',async()=>{
 for(const messages of [[],['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL']]){
  const send=api.createDeliverySenders({botToken:'test',chatId:'test',charts,renderChart:async()=>new Uint8Array(1),
   fetchFn:async()=>Response.json({ok:true,result:{username:'ASSTRADESbot'}})}).telegram;
  await assert.rejects(send({id:'ASSTRADES-V10:BTCUSD:test',channel:'telegram',messages}),/TEXT_UNCONFIRMED|PHOTO_FAILED/);
 }
});

test('dashboard round trip starts with exactly the requested indicator lines',async t=>{
 const {mountMonitor}=await import('../../../v10-assets/dashboard.mjs');
 const elements={};
 const element=()=>({append(){},add(){},replaceChildren(){},querySelector(id){return elements[id]??={};}});
 const panel=element();
 elements.fieldset=element();
 const enabled=new Set(['wma12h','wma12','wma12l','ema21','ema50h','ema50','ema50l','wma144h','wma144','wma144l','ema200h','ema200','ema200l','vwapc']);
 const document={createElement:element,getElementById:id=>id==='monitorSettings'?panel:
  {checked:id.startsWith('hlc-')?enabled.has(id.slice(4)):true,
   parentNode:{querySelectorAll:()=>[{value:'3'},{value:'solid'}],querySelector:()=>({value:'#000000'})}}};
 const previous=Object.getOwnPropertyDescriptors(globalThis);
 globalThis.document=document;
 globalThis.Option=class {};
 t.after(()=>{for(const key of ['document','Option']){
  if(previous[key])Object.defineProperty(globalThis,key,previous[key]);else delete globalThis[key];
 }});
 let saved;
 mountMonitor(async(path,body)=>{
  const settings=body?api.monitorSettings(JSON.stringify(body.settings)):api.monitorSettings();
  if(body)saved=settings;
  return {settings,interval:'5m',mobile:true,telegram:true};
 },()=>{});
 await elements.button.onclick();
 await elements['#saveMonitor'].onclick();
 assert.deepEqual([...saved.indicators].sort(),['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC'].sort(),elements.output.textContent);
 assert.deepEqual(saved.strategies,[]);
 assert.equal(saved.signalTf,'5m');
});

test('automatic BTCUSD alerts cannot send a second copy from a browser watching another market',async()=>{
 const html=read('../../../index.html');
 const body=html.slice(html.indexOf('function sendExternalAlerts('),html.indexOf('function triggerAlert('));
 const sent=[];
 const deliver=Function('localStorage','storageGet','sendTelegramAlert','document',body+';return sendExternalAlerts')(
  {getItem:key=>key.includes('mobile')?'false':'true'},key=>key.includes('telegram')?'fixture':null,
  async text=>sent.push(text),{getElementById:()=>({})});
 deliver('TEST BTCUSD','bull','BTCUSD');
 deliver('TEST ETHUSD','bull','ETHUSD');
 assert.deepEqual(sent,[]);
 assert.doesNotMatch(html,/api\.telegram\.org|delta-monitor-pro-v10|id="telegramBotToken"/);
});
test('mocked manual transport marks the image without mutating scheduled charts',async()=>{
 const seen=[];
 const send=api.createDeliverySenders({botToken:'test',chatId:'test',charts,testMode:true,
  renderChart:async c=>{seen.push(c);return new Uint8Array(1)},
  fetchFn:async()=>Response.json({ok:true,result:{username:'ASSTRADESbot',message_id:1,photo:[{file_id:'mock',width:2880,height:2640}]}})}).telegram;
 await send({id:'ASSTRADES-V10:BTCUSD:test',channel:'telegram',messages:[]});
 assert.equal(seen.length,charts.length);
 assert.ok(seen.every(c=>c.historicalTest&&c.caption.startsWith('TEST')));
 assert.ok(charts.every(c=>!c.historicalTest));
});
