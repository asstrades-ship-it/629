import test from 'node:test';
import assert from 'node:assert/strict';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
import {hlcOverlays} from '../src/engine/hlc.mjs';
import {masterTrend15m,primaryEntry} from '../src/engine/smartMaTargets.mjs';
import {monitorSettings,telegramMonitor} from '../src/github/telegramMonitor.mjs';
import {reportPlan} from '../src/github/reportPlan.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {createDeliverySenders} from '../src/github/deliverySenders.mjs';

const nowMs=Date.UTC(2026,1,1,12);
function candles(tf,trend='flat',count=220){
 const span=RESOLUTION_MS[tf];
 return Array.from({length:count},(_,i)=>{
  const close=100+(trend==='up'?i*.2:trend==='down'?-i*.2:0);
  return {ts:nowMs-(count-i)*span,open:close,high:close+1,low:close-1,close,volume:100};
 });
}
function histories(trend='flat'){
 return Object.fromEntries(STATUS_TFS.map(tf=>[tf,candles(tf,tf==='15m'?trend:'flat')]));
}
function trigger(rows,side){
 const c=rows.at(-1);
 if(side==='BUY')Object.assign(c,{open:109,high:110,low:100,close:110});
 else Object.assign(c,{open:91,high:100,low:90,close:90});
}

test('default monitor enables the approved fourteen indicators with BTCUSD only; ETHUSD remains selectable',()=>{
 const settings=monitorSettings();
 assert.deepEqual(settings.indicators,['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC']);
 assert.deepEqual(settings.markets,['BTCUSD']);
 assert.deepEqual(monitorSettings(JSON.stringify({markets:['ETHUSD']})).markets,['ETHUSD']);
 assert.equal(settings.signalTf,'5m');
 assert.equal(settings.every5mStatus,false);
 const overlays=hlcOverlays(candles('15m'));
 assert.equal(overlays.EMA50C.color,'#008000');
 assert.equal(overlays.VWAPC.color,'#6A6AFF');
});

test('sideways master OFF allows entry while enabled independent filters gate it',()=>{
 const data=histories();
 const rows=data['5m'];
 trigger(rows,'BUY');
 const master=masterTrend15m(data,nowMs);
 assert.equal(master.status,'SIDEWAYS');
 const gated=primaryEntry({histories:data,tf:'5m',nowMs,settings:{
  rsiFilter:true,volumeFilter:true,vwapFilter:true,obstacleFilter:true,trend1m:true,trend3m:true
 }});
 assert.equal(gated.action,'WAIT');
 const result=primaryEntry({histories:data,tf:'5m',nowMs});
 assert.equal(result.action,'BUY');
 assert.equal(result.reason,'WMA12_HIGH_BREAKOUT');
 assert.match(result.warning,/both trend-permitted WMA directions remain eligible/);
 assert.ok(gated.informationalFilters);
});

test('completed 15m candles can trigger WMA entries under the 15m master trend',()=>{
 const data=histories();
 trigger(data['15m'],'BUY');
 const result=primaryEntry({histories:data,tf:'15m',nowMs});
 assert.equal(result.action,'BUY');
 assert.equal(result.reason,'WMA12_HIGH_BREAKOUT');
 assert.equal(result.plan.frame,'15m');
});

test('confirmed 15m trends allow only their matching WMA direction',()=>{
 for(const [trend,side,expected,reason] of [
  ['up','BUY','BUY','WMA12_HIGH_BREAKOUT'],
  ['up','SELL','WAIT','MASTER_TREND_LONG_ONLY'],
  ['down','SELL','SELL','WMA12_LOW_BREAKDOWN'],
  ['down','BUY','WAIT','MASTER_TREND_SHORT_ONLY']
 ]){
  const data=histories(trend);
  trigger(data['5m'],side);
  const result=primaryEntry({histories:data,tf:'5m',nowMs,settings:{trend15m:true}});
  assert.equal(result.masterTrend.status,trend==='up'?'BULLISH':'BEARISH');
  assert.equal(result.action,expected);
  assert.equal(result.reason,reason);
 }
});

test('WMA12 close crossover triggers regular entry and produces the ten-timeframe event report',()=>{
 const data=histories();
 Object.assign(data['5m'].at(-1),{close:100.2});
 const primary=primaryEntry({histories:data,tf:'5m',nowMs});
 assert.equal(primary.action,'BUY');
 assert.equal(primary.closeCrossover,'ABOVE');
 const settings=monitorSettings(JSON.stringify({alerts:['cross'],alertFrames:['5m'],hdChart:true,darkChart:true}));
 const monitor=telegramMonitor({market:'BTCUSD',histories:data,tf:'5m',nowMs,settings,changes:[],automatic:true});
 assert.equal(primary.reason,'WMA12_CLOSE_LONG');
 assert.match(monitor.report.messages.join('\n'),/FRESH BUY/);
 assert.match(monitor.text,/WMA12 CLOSE CROSSOVER ABOVE.*information only/);
 const eventChart=monitor.report.charts.find(c=>c.hd);
 assert.deepEqual(eventChart.panels.map(p=>p.tf),STATUS_TFS);
 assert.deepEqual(monitor.report.charts.map(c=>c.pageNumber),[1,2,3]);
 assert.equal(monitor.report.charts[2].summary.length,10);
});

test('WMA signal-only plan bypasses product and lot sizing but preserves directional barriers',()=>{
 for(const side of ['BUY','SELL']){
  const d=side==='BUY'?1:-1;
  const decision=reportPlan({market:'ETHUSD',rows:[{ts:nowMs-300000,close:1000}],frame:'5m',nowMs,
   signal:{action:side,reason:'WMA12_HIGH_BREAKOUT'},atr:10,rr:3,signalOnly:true});
  assert.equal(decision.action,side);
  assert.equal(decision.plan.market,'ETHUSD');
  assert.equal(decision.plan.qty,undefined);
  assert.equal(d*(decision.plan.entry-decision.plan.stop),15);
  assert.equal(d*(decision.plan.target-decision.plan.entry),45);
 }
});

test('quiet five-minute WAIT sends only the Main Chart and preserves the ten-frame HD preview',async()=>{
 const data=histories();
 const settings=monitorSettings(JSON.stringify({frames:['5m','15m','1h'],every5mStatus:true,hdChart:true,summary:false}));
 const monitor=telegramMonitor({market:'ETHUSD',histories:data,tf:'5m',nowMs,settings,changes:[],
  previousDirection:{direction:'MIXED',stamp:nowMs-900000,bucket:-1}});
 assert.deepEqual(monitor.report.charts.map(c=>c.pageNumber),[1]);
 assert.deepEqual(monitor.report.charts[0].panels.map(p=>p.tf),STATUS_TFS);
 const chart=monitor.charts.find(c=>c.pageNumber===2);
 assert.deepEqual(chart.panels.map(p=>p.tf),STATUS_TFS);
 assert.equal(chart.market,'ETHUSD');
 assert.deepEqual(monitor.report.messages,[]);
 assert.equal(monitor.report.silent,false);
 const main=Buffer.from(await workerChartPng(monitor.report.charts[0]));
 assert.deepEqual([main.readUInt32BE(16),main.readUInt32BE(20)],[2160,4050]);
 const png=Buffer.from(await workerChartPng(chart));
 assert.equal(png.readUInt32BE(16),2160);
 assert.equal(png.readUInt32BE(20),4050);
});

test('WMA event image has ten closed timeframe panels and mocked Telegram gets image plus text',async()=>{
 const data=histories();
 trigger(data['5m'],'BUY');
 const settings=monitorSettings(JSON.stringify({hdChart:true}));
 const monitor=telegramMonitor({market:'BTCUSD',histories:data,tf:'5m',nowMs,settings,changes:[]});
 assert.equal(monitor.decision.action,'BUY');
 const eventChart=monitor.report.charts.find(c=>c.hd);
 assert.deepEqual(eventChart.panels.map(p=>p.tf),STATUS_TFS);
 const calls=[];
 const sender=createDeliverySenders({botToken:'1:fixture',chatId:'42',testMode:true,charts:[eventChart],
  renderChart:workerChartPng,fetchFn:async(url,options)=>{
   const method=new URL(url).pathname.split('/').at(-1);
   calls.push(method);
   if(method==='sendPhoto'){
    const form=await new Request(url,options).formData();
    assert.match(form.get('caption'),/BTCUSD/);
   }
   return Response.json({ok:true,result:{username:'ASSTRADESbot',message_id:calls.length,
    photo:method==='sendPhoto'?[{file_id:'fixture',width:2160,height:4050}]:undefined}});
  }}).telegram;
 await sender({id:'ASSTRADES-V10:BTCUSD:fixture',channel:'telegram',
  messages:monitor.report.messages,receipts:[]});
 assert.deepEqual(calls,['getMe','sendMessage','sendPhoto']);
 assert.match(monitor.report.messages[0],/ENTRY CONFIRMED/);
});
