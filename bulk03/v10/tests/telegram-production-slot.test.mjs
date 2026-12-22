import test from 'node:test';
import assert from 'node:assert/strict';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
const nowMs=Date.UTC(2026,1,1,12);
function candles(tf,trend='flat',count=220){
 const span=RESOLUTION_MS[tf];
 return Array.from({length:count},(_,i)=>{
  const close=100+(trend==='up'?i*.2:trend==='down'?-i*.2:0);
  return {ts:Math.floor(nowMs/span)*span-(count-i)*span,open:close,high:close+1,low:close-1,close,volume:100};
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

import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const {telegramMonitor,monitorSettings,matchesTelegramMarket}=await import('data:text/javascript;base64,'+
 Buffer.from(source+'\nexport {telegramMonitor,monitorSettings,matchesTelegramMarket}').toString('base64'));
function scan(data,extra={}){
 return telegramMonitor({market:'ETHUSD',histories:data,tf:'5m',nowMs,settings:monitorSettings(),changes:[],automatic:true,...extra});
}
for(const side of ['BUY','SELL'])for(const frame of ['5m','15m']){
 test('scheduled '+frame+' '+side+' with ten event panels',()=>{
  const data=histories();
  trigger(data[frame],side);
  const m=scan(data);
  assert.equal(m.decision.action,side);
  assert.equal(m.decision.plan.frame,frame);
  assert.deepEqual(m.report.charts[0].panels.map(p=>p.tf),['5m','15m','1h']);
  assert.deepEqual(m.report.charts.find(c=>c.mtfEvent).panels.map(p=>p.tf),STATUS_TFS);
  assert.ok(m.report.messages.some(x=>x.includes(side)));
  assert.equal(scan(data,{lastCloses:m.fastCloses}).decision.action,'WAIT');
 });
}
for(const side of ['BUY','SELL']){
 test(side+' confirmed retest after breakout',()=>{
  const data=histories();
  trigger(data['5m'].slice(0,-1),side);
  trigger(data['5m'],side);
  const m=scan(data);
  assert.equal(m.decision.action,side);
  assert.equal(m.decision.plan.reason,'CONFIRMED_RETEST_NO_FRESH_CROSSOVER');
 });
}
test('stale master and incomplete 15m spike cannot open trades',()=>{
 const data=histories();
 trigger(data['5m'],'BUY');
 data['15m'].pop();
 assert.equal(scan(data).decision.action,'WAIT');
 const open=histories();
 open['15m'].push({...open['15m'].at(-1),ts:nowMs});
 trigger(open['15m'],'SELL');
 assert.equal(scan(open).decision.action,'WAIT');
});
test('active 15m plan survives slot and takes precedence over 5m',()=>{
 const data=histories();
 trigger(data['15m'],'BUY');
 const previousPlan=scan(data).decision.plan;
 trigger(data['5m'],'SELL');
 assert.deepEqual(scan(data,{previousPlan}).decision.plan,previousPlan);
});
test('production ETHUSD event PNG fits Telegram photo limits',async()=>{
 const data=histories();
 trigger(data['15m'],'BUY');
 const chart=scan(data).report.charts.find(c=>c.mtfEvent);
 assert.equal(chart.market,'ETHUSD');
 assert.ok(chart.panels.every(p=>!p.missing));
 const {chart629}=await import('../src/worker/production-entry.mjs');
 const png=Buffer.from(await chart629(chart));
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2880,6600]);
 assert.ok(png.length<10000000);
});
test('intermediate T1 includes all ten frames only on first delivery',()=>{
 const data=histories();
 const previousPlan={market:'ETHUSD',frame:'5m',side:'BUY',entry:100,stop:98,
  risk:2,signalOnly:true,rr:3,target:106,closed:nowMs-300000};
 data['5m'].at(-1).high=103;
 const m=scan(data,{previousPlan});
 assert.ok(m.report.messages.some(x=>x.includes('T1 HIT')));
 assert.equal(m.report.charts.find(c=>c.mtfEvent).panels.length,10);
 const again=scan(data,{previousPlan,previousAlert:m.alertState,lastCloses:m.fastCloses});
 assert.ok(!again.report.charts.some(c=>c.mtfEvent));
});
for(const market of ['BTCUSD','ETHUSD']){
 test(market+' rejects swapped Telegram labels, mixed text and untagged legacy charts',()=>{
  const data=histories();
  trigger(data['5m'],'SELL');
  const {report}=scan(data,{market});
  const other=market==='ETHUSD'?'BTCUSD':'ETHUSD';
  assert.ok(matchesTelegramMarket(market,report));
  assert.ok(!matchesTelegramMarket(other,report));
  assert.ok(!matchesTelegramMarket(market,{...report,messages:[market+' '+other]}));
  const chart=report.charts[0];
  for(const change of [{market:other},{market:undefined},{caption:'629 '+other},{caption:''}]){
   assert.ok(!matchesTelegramMarket(market,{...report,charts:[{...chart,...change}]}));
  }
 });
}
