import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {commonVwap,projectCommonVwap,applyCommonVwap} from '../src/engine/commonVwap.mjs';
import {calcAtr,computeIndicatorBundle} from '../src/engine/indicators.mjs';
import {hlcOverlays} from '../src/engine/hlc.mjs';
import {runBacktest} from '../src/engine/backtester.mjs';
import {maCrossovers} from '../src/engine/mtfCrossovers.mjs';
import {STRATEGIES_26} from '../src/core/constants.mjs';
import {STRATEGIES_26 as dashboardIds} from '../../../v10-assets/core/constants.mjs';
import {completedIndicators,mountMonitor} from '../../../v10-assets/dashboard.mjs';
import {commonVwap as browserVwap} from '../../../v10-assets/engine/commonVwap.mjs';
import * as modular from '../src/github/monitorStore.mjs';
import {monitorSettings as currentSettings,telegramMonitor as currentMonitor} from '../src/github/telegramMonitor.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const source=read('../src/worker/production-entry.mjs');
const api=await import('data:text/javascript;base64,'+Buffer.from(source+
 '\nexport {monitorSettings,readMonitor,monitorApi,telegramMonitor,STRATEGIES_26,commonVwap,applyCommonVwap,stepWaitRange,calcAtr,crossoversAt,combinedPreview};').toString('base64'));
const start=Date.UTC(2026,10,15),step=300000;
function row(i,price=90000+i,span=step){
 return {ts:start+i*span,open:price,high:price+10,low:price-10,close:price,volume:100};
}
const rows=Array.from({length:288},(_,i)=>row(i));
const ui=rows=>rows.map(({ts:t,open:o,high:h,low:l,close:c,volume:v})=>({t,o,h,l,c,v}));
function monitor(bars,options={},extra={}){
 const nowMs=extra.nowMs??start+bars.length*step;
 const histories=extra.histories??{'5m':bars,'15m':flat15m(nowMs)};
 return currentMonitor({nowMs,tf:'5m',histories,changes:[],
  settings:currentSettings(JSON.stringify({frames:['5m'],hdChart:true,darkChart:true,...options})),...extra});
}
function flat15m(nowMs){
 const span=900000,end=Math.floor(nowMs/span)*span;
 return Array.from({length:220},(_,i)=>row((end-(220-i)*span-start)/span,90000,span));
}
function fixture(t,worker){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(`CREATE TABLE v15_monitor_settings(account TEXT PRIMARY KEY,payload TEXT);
 INSERT INTO v15_monitor_settings VALUES('SECOND','untouched');
 CREATE TABLE v12_notification_settings(account TEXT PRIMARY KEY,automatic INTEGER,mobile INTEGER,telegram INTEGER);
 CREATE TABLE v10_background_settings(account TEXT PRIMARY KEY,mode TEXT,tf TEXT);`);
 const env={CONTROL_DB:{prepare(sql){
  const stmt=db.prepare(sql);
  let args=[];
  return {bind(...v){args=v;return this},first:()=>stmt.get(...args),run:()=>stmt.run(...args)};
 },batch:items=>items.map(i=>i.run())}};
 const call=async(_,body)=>{
  const response=await worker.monitorApi(new Request('https://fixture.invalid/',body?{method:'POST',body:JSON.stringify(body)}:{}),env);
  return {status:response.status,...await response.json()};
 };
 return {db,env,call};
}

test('26 exact strategy identifiers and names agree with the deployed catalogue',()=>{
 assert.deepEqual(STRATEGIES_26.map(s=>s.id),Array.from({length:26},(_,i)=>'S'+String(i+1).padStart(2,'0')));
 assert.deepEqual(STRATEGIES_26,dashboardIds);
 assert.deepEqual(STRATEGIES_26,api.STRATEGIES_26);
 assert.deepEqual(api.monitorSettings().strategies,[]);
});
for(const [name,worker] of Object.entries({standalone:api,modular})){
 test(name+' save, omit, reject and clear selections in account-scoped storage',async t=>{
  const {call,env,db}=fixture(t,worker);
  const write=settings=>call('monitor',{telegram:false,settings});
  for(const {id} of STRATEGIES_26){
   assert.equal((await write({strategies:[id]})).status,200);
   assert.deepEqual((await worker.readMonitor(env)).strategies,[id]);
  }
  await write({strategies:['S03','S22'],trend1m:false,trend1h:true,orbFilter:true,volumeFilter:true});
  const reloaded=await worker.readMonitor({...env});
  assert.deepEqual([reloaded.trend1m,reloaded.trend1h,reloaded.orbFilter,reloaded.volumeFilter],[false,true,true,true]);
  assert.deepEqual((await write({atr:false})).settings.strategies,['S03','S22']);
  assert.equal((await call()).settings.orbFilter,true);
  for(const strategies of [['S27'],['S01','S01'],true])assert.equal((await write({strategies})).status,400);
  assert.deepEqual((await call()).settings.strategies,['S03','S22']);
  assert.deepEqual((await write({strategies:[]})).settings.strategies,[]);
  assert.equal(db.prepare("SELECT payload FROM v15_monitor_settings WHERE account='SECOND'").get().payload,'untouched');
 });
}
test('dashboard checkbox toggles survive a Worker reload and reach the HD report',async t=>{
 const controls={},labels={};
 const element=()=>({style:{},classList:{toggle(){}},setAttribute(){},textContent:'',onclick:null,add(){},replaceChildren(){},append(box,title){
  if(box?.type==='checkbox')labels[title.slice(0,3)]=box;
 },querySelector:key=>controls[key]??={}});
 const panel=element();
 controls.fieldset=element();
 const previous=Object.getOwnPropertyDescriptors(globalThis);
 t.after(()=>{for(const key of ['document','Option'])if(previous[key])Object.defineProperty(globalThis,key,previous[key]);else delete globalThis[key]});
 globalThis.Option=class {};
 globalThis.document={createElement:element,getElementById:id=>id==='monitorSettings'?panel:{
  checked:true,parentNode:{querySelectorAll:()=>[{value:'2'},{value:'solid'}],querySelector:()=>({value:'#000000'})}
 }};
 let saved;
 let data={settings:currentSettings(),interval:'5m',mobile:true,telegram:true};
 const call=async(_,body)=>{
  if(body){saved=body.settings;data={...data,...body,settings:body.settings};}
  return data;
 };
 const reload=mountMonitor(call,data=>saved=data.settings);
 await reload();
 const toggle=id=>{labels[id].checked=!labels[id].checked;labels[id].onchange()};
 for(const {id} of STRATEGIES_26)assert.equal(labels[id].checked,false);
 toggle('S02');toggle('S04');
 await controls['#saveMonitor'].onclick();
 await reload();
 assert.deepEqual(saved.strategies,['S02','S04']);
 assert.equal(labels.S04.checked,true);
 toggle('S02');
 await controls['#saveMonitor'].onclick();
 await reload();
 assert.deepEqual(saved.strategies,['S04']);
 assert.equal(labels.S02.checked,false);
 const breakout=[...rows.slice(0,-1),row(287,90340)];
 const histories={'5m':breakout,'15m':flat15m(start+breakout.length*step)};
 const result=monitor(breakout,saved,{histories});
 assert.equal(result.decision.action,'BUY');
 assert.ok(result.report.charts.length>0);
 for(const photo of result.report.charts)assert.match(photo.caption,/S04/);
 assert.doesNotMatch(result.text,/S02/);
});
test('empty selection respects WMA12 HIGH/LOW, signal timeframe and volume threshold',()=>{
 const baseDecision={decision:'BUY',frame:'5m'};
 const options={volumeFilter:true};
 const result=monitor(rows,options,{tf:'15m',baseDecision});
 assert.ok(['WMA12H','WMA12L'].every(k=>Object.hasOwn(result.charts.find(c=>c.hd).panels.find(p=>p.tf==='5m').overlays,k)));
 assert.equal(result.decision.action,'WAIT');
 const breakout=[...rows.slice(0,-1),row(287,90340)];
 const gates={...options,trend1m:false,trend3m:false};
 const nowMs=start+breakout.length*step;
 const histories={'5m':breakout,'15m':flat15m(nowMs)};
 assert.equal(monitor(breakout,gates,{baseDecision,histories}).decision.action,'BUY');
 const blocked=monitor(breakout,{...gates,multiplier:2},{baseDecision,histories}).decision;
 assert.equal(blocked.action,'WAIT');
 assert.equal(blocked.reason,'LOW_VOLUME');
 assert.equal(monitor(rows,{strategies:['S10']},{baseDecision}).decision.action,'WAIT');
});
test('05:30 IST reset, no carry across AVWAP boundaries or forming bars',()=>{
 const now=start+289*step,ref=commonVwap([...rows,row(288),row(289)],now);
 assert.deepEqual(api.commonVwap([...rows,row(288),row(289)],now),ref);
 for(const [key,n] of Object.entries({AVWAP15M:3,AVWAP30M:6,AVWAP1H:12,AVWAP4H:48,VWAP_STANDARD:288})){
  assert.equal(ref.get(start+n*step)[key],90000+(n-1)/2);
  assert.equal(projectCommonVwap(ref,[row(n)],60000,now)[key][0],null);
  assert.equal(ref.get(start+(n+1)*step)[key],90000+n);
 }
 assert.equal(projectCommonVwap(ref,[row(288)],900000,now).VWAP_STANDARD[0],null);
 assert.equal(ref.has(now+step),false);
});
test('chart and standalone monitor use identical volume-weighted completed 5m observations',()=>{
 const base=rows.map((c,i)=>({...c,volume:i%3+1}));
 const now=start+288*step,ref=commonVwap(base,now);
 assert.deepEqual(browserVwap(base,now),ref);
 const higher=Array.from({length:240},(_,i)=>row(i-144,89000,900000));
 const b=applyCommonVwap(computeIndicatorBundle(higher),ref,higher,900000,now);
 const chart=completedIndicators(ui([...higher,row(96,1,900000)]),900000,now,ref);
 for(const key of ['dailyVwap','avwap15m','avwap30m','avwap1h','avwap4h']){
  const series=chart[key==='dailyVwap'?'vwap':key];
  assert.deepEqual(series.slice(0,-1),b[key]);
  assert.equal(series.at(-1),null);
 }
 assert.equal(b.avwap15m[144],90000+8/6);
 const result=monitor(base,{frames:['15m']},{histories:{'5m':base,'15m':[...higher,row(96,1,900000)]}});
 const panel=result.charts.find(c=>c.hd).panels.find(p=>p.tf==='15m');
 assert.equal(panel.closedAt,now);
 assert.deepEqual(panel.overlays.VWAPC.values,hlcOverlays(higher,b).VWAPC.values.slice(-60));
 assert.equal(panel.total,10);
 assert.equal(panel.total,Object.keys(panel.overlays).length);
 const summary=monitor(base,{frames:['15m']},{manualStatus:true,histories:{'5m':base,'15m':higher}})
  .charts.find(c=>c.pageNumber===3).summary.find(p=>p.tf==='15m');
 assert.equal(summary.total,8);
 assert.equal(panel.direction,'MIXED');
});
test('ATR14 requires 14 true ranges, then follows Wilder smoothing and excludes live bars',()=>{
 const bars=[...rows.slice(0,15),row(15,90100)];
 const atr=calcAtr(bars);
 assert.deepEqual(atr,api.calcAtr(bars));
 assert.deepEqual(atr.slice(0,14),Array(14).fill(null));
 assert.equal(atr[14],20);
 assert.equal(atr[15],(260+96)/14);
 assert.deepEqual(completedIndicators(ui(bars),step,start+15*step).atr14,[...atr.slice(0,15),null]);
 const result=runBacktest({strategyId:'S10',timeframe:'5m',warmupCandles:0,referenceMs:start+12*step,
  candles5m:Array.from({length:12},(_,i)=>row(i,100+i*20))});
 assert.equal(result.openPositions+result.totalTrades,0);
});
test('Master MA separates fresh and historical directions and ignores missing VWAP',()=>{
 const bars=rows.map((c,i)=>row(i,i<240?90000-i:89000+(i-240)*50));
 const result=monitor(bars);
 const panel=result.charts.find(c=>c.hd).panels.find(p=>p.tf==='5m');
 assert.ok(panel.crosses.length);
 assert.ok(panel.crosses.every(e=>e.fresh===(e.closedAt===panel.closedAt)));
 const falling=[...rows.slice(0,-1),row(287,85000)];
 for(const bars of [rows,rows.slice(1)]){
  const p=monitor(bars,{},{nowMs:start+288*step}).charts.find(c=>c.hd).panels.find(p=>p.tf==='5m');
  const values=Object.values(p.overlays).map(o=>o.values.at(-1)).filter(Number.isFinite);
  assert.equal(p.above,values.filter(v=>p.close>v).length);
  assert.equal(p.below,values.filter(v=>p.close<v).length);
  assert.equal(p.direction,'LONG');
  assert.equal(p.alignment,'MIXED');
 }
 const narrow=rows.map(c=>({...c,high:c.close+1,low:c.close-1}));
 assert.equal(monitor(narrow).charts.find(c=>c.hd).panels.find(p=>p.tf==='5m').direction,'LONG');
 assert.equal(monitor(rows.slice(1),{},{nowMs:start+288*step}).charts.find(c=>c.hd)
  .panels.find(p=>p.tf==='5m').overlays.VWAPC.values.at(-1),null);
 const minute=falling.map((c,i)=>({...c,ts:start+i*60000}));
 const events=maCrossovers('BTCUSD','1m',minute,start+288*60000);
 assert.ok(events.length);
 assert.ok(events.every(e=>!e.pair.includes('dailyVwap')));
});
test('breakout and breakdown require a later held retest and reject repeated bars',()=>{
 for(const long of [true,false]){
  const initial={phase:'WAIT',high:110,low:90,lastTs:1};
  const bar={ts:2,close:long?111:89,low:88,high:112};
  const {state,event}=api.stepWaitRange(initial,bar);
  assert.equal(event.phase,long?'BREAKOUT':'BREAKDOWN');
  assert.equal(api.stepWaitRange(state,bar).event,null);
  assert.equal(api.stepWaitRange(state,{...bar,ts:3}).event.phase,long?'RETEST_BUY':'RETEST_SELL');
  assert.match(api.stepWaitRange(state,{...bar,ts:3,close:100}).event.phase,/^FAILED_/);
 }
});

test('scanner, chart and Telegram share the same reference for all ten frames',async()=>{
 const spans={'1m':60000,'3m':180000,'5m':step,'15m':900000,'30m':1800000,'1h':3600000,'2h':7200000,'4h':14400000,'6h':21600000,'1d':86400000};
 const nowMs=start+86400000;
 const fetchFn=async url=>{
  const tf=new URL(url).searchParams.get('resolution'),span=spans[tf];
  const result=Array.from({length:501},(_,i)=>{
   const price=i===500?1:tf==='5m'?90000:91000;
   return {...row(i,price,span),time:(nowMs+(i-500)*span)/1000};
  });
  return Response.json({success:true,result});
 };
 const monitorOptions=api.monitorSettings(JSON.stringify({frames:Object.keys(spans),signalTf:'15m',summary:true,strategies:['S11','S12']}));
 monitorOptions.manualStatus=true;
 const preview=await api.combinedPreview({tf:'15m',fetchFn,nowMs,monitorOptions});
 assert.equal(preview.snapshot.ma.VWAP,90000);
 assert.equal(preview.snapshot.direction.VWAP,'ABOVE');
 assert.equal(preview.chart.overlays.VWAP_STANDARD.values.at(-1),90000);
 assert.equal(preview.snapshot.autoOrders,false);
 const regular=preview.monitor.charts.find(chart=>chart.panels?.length);
 assert.deepEqual(regular.panels.map(panel=>panel.tf),Object.keys(spans));
 const summary=preview.monitor.charts.find(chart=>chart.summary?.length===10);
 assert.deepEqual(summary.summary.map(panel=>panel.tf),Object.keys(spans));
 for(const panel of summary.summary){
  assert.equal(panel.closedAt,nowMs,panel.tf);
  assert.equal(panel.maValues.find(value=>value.name==='VWAPC').price,panel.close,panel.tf);
 }
 assert.match(preview.monitor.text,/S11 \+ S12/);
});
test('backtest ignores a partial daily session and excludes unfinished entries',()=>{
 const bars=Array.from({length:28},(_,i)=>row(i+10,i%2?120:100));
 const run=candles5m=>runBacktest({initialCapitalInr:1000000,strategyId:'S11',timeframe:'5m',warmupCandles:0,referenceMs:start+38*step,candles5m});
 const partial=run([...bars,row(38,5000)]);
 assert.equal(partial.entryCandleCount,28);
 assert.equal(partial.totalTrades+partial.openPositions,0);
 const full=run([...rows.slice(0,10).map((_,i)=>row(i,110)),...bars]);
 assert.ok(full.totalTrades+full.openPositions>0);
});
test('dashboard ATR anchors cover 2h and 6h with no fallback before warm-up',()=>{
 const html=read('../../../index.html');
 const code=html.slice(html.indexOf('function getAnchorATRs('),html.indexOf('function toHeikinAshi('));
 const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
 const values=Object.fromEntries(frames.map(tf=>[tf,{ms:step}]));
 const get=Function('TF_CONFIG','state','getSeriesKey','ensureSeries','calcAtr','Date',code+';return getAnchorATRs')(
  values,{deltaCandleKeys:Object.fromEntries(frames.map(tf=>[tf,true]))},(_,tf)=>tf,()=>ui(rows),calcAtr,{now:()=>start+288*step});
 const anchors=get('BTCUSD','5m',ui(rows.slice(0,14)));
 assert.equal(anchors.tfAtr,null);
 assert.equal(anchors.byTf['2h'],20);
 assert.equal(anchors.byTf['6h'],20);
 assert.doesNotMatch(html,/const atr = atrInfo.tfAtr \|\|/);
});

import {entryDefaults} from '../src/engine/smartMaTargets.mjs';
test('all 14 alert controls survive a Worker restart, chart-only saves and Telegram-only gating',async t=>{
 const {call,env,db}=fixture(t,api);
 db.exec("INSERT INTO v12_notification_settings VALUES('ASSTRADES',1,0,1); INSERT INTO v10_background_settings VALUES('ASSTRADES','CLOUD_ACTIVE','5m')");
 const restarted=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {readMonitor,backgroundStore,notificationChannels};').toString('base64')+'#restart07');
 assert.equal(Object.keys(entryDefaults).length,14);
 for(const invert of [true,false]){
  const conditions=Object.fromEntries(Object.entries(entryDefaults).map(([key,value])=>[key,invert?!value:value]));
  assert.equal((await call('monitor',{telegram:true,settings:conditions})).status,200);
  const saved=await call('monitor',{telegram:true,settings:{volume:invert,indicators:['WMA12C']}});
  for(const settings of [saved.settings,await restarted.readMonitor(env),await modular.readMonitor(env)]){
   for(const [key,value] of Object.entries(conditions))assert.equal(settings[key],value,key);
   assert.equal(settings.volume,invert);
  }
  const store=restarted.backgroundStore(env.CONTROL_DB);
  assert.deepEqual(restarted.notificationChannels(await store.read(),await store.readNotifications(),'CLOUD'),{telegram:true,mobile:false});
 }
 assert.equal(db.prepare("SELECT payload FROM v15_monitor_settings WHERE account='SECOND'").get().payload,'untouched');
});
