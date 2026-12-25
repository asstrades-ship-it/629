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
function scan(data,{signalTf="5m",trend15m=false,...extra}={}){
 return telegramMonitor({market:'ETHUSD',histories:data,tf:'5m',nowMs,settings:{...monitorSettings(),signalTf,trend15m,summary:true,hdChart:true,darkChart:true},changes:[],automatic:true,manualStatus:true,...extra});
}
for(const side of ['BUY','SELL'])for(const frame of ['5m','15m']){
 test('scheduled '+frame+' '+side+' with ten event panels',()=>{
  const data=histories();
  trigger(data[frame],side);
  const m=scan(data,{signalTf:frame});
  assert.equal(m.decision.action,side);
  assert.equal(m.decision.plan.frame,frame);
  assert.deepEqual(m.report.charts[0].panels.map(p=>p.tf),STATUS_TFS);
  assert.deepEqual(m.report.charts.find(c=>c.mtfEvent).panels.map(p=>p.tf),STATUS_TFS);
  assert.ok(m.report.messages.some(x=>x.includes(side)));
  assert.ok(m.report.messages[0].startsWith('SIGNAL ALERT — FRESH '+side+' — AUTO ORDERS OFF'));
  assert.ok(!m.report.messages[0].includes('NOT A LIVE SIGNAL'));
  assert.equal(m.report.charts.length,3);
  assert.equal(m.report.charts[1].panels.length,10);
  assert.equal(m.report.charts[2].summary.length,10);
  assert.equal(scan(data,{signalTf:frame,lastCloses:m.fastCloses}).decision.action,'WAIT');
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
 assert.equal(scan(data).decision.action,'BUY');
 assert.equal(scan(data,{trend15m:true}).decision.action,'WAIT');
 const open=histories();
 open['15m'].push({...open['15m'].at(-1),ts:nowMs});
 trigger(open['15m'],'SELL');
 assert.equal(scan(open,{signalTf:'15m'}).decision.action,'WAIT');
});
test('active 15m plan survives slot and takes precedence over 5m',()=>{
 const data=histories();
 trigger(data['15m'],'BUY');
 const previousPlan=scan(data,{signalTf:'15m'}).decision.plan;
 assert.equal(previousPlan.frame,'15m');
 trigger(data['5m'],'SELL');
 assert.deepEqual(scan(data,{previousPlan}).decision.plan,previousPlan);
});
test('production ETHUSD event PNG fits Telegram photo limits',async()=>{
 const data=histories();
 trigger(data['15m'],'BUY');
 const chart=scan(data,{signalTf:"15m"}).report.charts.find(c=>c.mtfEvent);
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

const expectedLines={
 WMA12H:'#000000',WMA12C:'#000000',WMA12L:'#000000',EMA21C:'#00FF00',
 EMA50H:'#008000',EMA50C:'#008000',EMA50L:'#008000',
 WMA144H:'#00FFFF',WMA144C:'#00FFFF',WMA144L:'#00FFFF',
 EMA200H:'#FF00FF',EMA200C:'#FF00FF',EMA200L:'#FF00FF',VWAPC:'#6A6AFF'
};
function reference(rows,key){
 if(key==='VWAPC'){
  const day=Math.floor(rows.at(-1).ts/86400000);
  const session=rows.filter(r=>Math.floor(r.ts/86400000)===day);
  return session.reduce((s,r)=>s+r.close*r.volume,0)/session.reduce((s,r)=>s+r.volume,0);
 }
 const n=Number(key.match(/\d+/)[0]);
 const x=rows.map(r=>r[{H:'high',C:'close',L:'low'}[key.at(-1)]]);
 if(key.startsWith('WMA'))return x.slice(-n).reduce((s,v,i)=>s+v*(i+1),0)*2/(n*(n+1));
 return x.slice(n).reduce((s,v)=>s+(v-s)*2/(n+1),x.slice(0,n).reduce((s,v)=>s+v,0)/n);
}
for(const market of ['BTCUSD','ETHUSD']){
 test(market+' all regular panels use 14 accurate, solid 2px lines and UTC midnight VWAP',async()=>{
  const nowMs=Date.UTC(2026,1,2);
  const data={};
  for(const tf of STATUS_TFS){
   const span=RESOLUTION_MS[tf];
   data[tf]=Array.from({length:1500},(_,i)=>{
    const c=(market==='BTCUSD'?44000:1440)+Math.sin(i)*5+i/1000;
    return {ts:nowMs-(1500-i)*span,open:c+Math.cos(i),high:c+2,low:c-3,close:c,volume:10+i%17};
   });
  }
  const chart=scan(data,{market,nowMs,settings:monitorSettings(JSON.stringify({indicators:Object.keys(expectedLines)}))}).report.charts[0];
  assert.equal(chart.market,market);
  assert.deepEqual(chart.panels.map(p=>p.tf),STATUS_TFS);
  for(const p of chart.panels){
   assert.equal(p.closedAt,nowMs);
   assert.deepEqual(Object.keys(p.overlays),Object.keys(expectedLines));
   for(const [k,line] of Object.entries(p.overlays)){
    assert.deepEqual([line.enabled,line.style,line.width,line.color],[true,'solid',2,expectedLines[k]]);
    assert.equal(line.values.length,60);
    assert.ok(line.values.every(Number.isFinite));
    for(const offset of [0,1,59]){
     const rows=data[p.tf].slice(0,1500-offset);
     assert.ok(Math.abs(line.values.at(-1-offset)-reference(rows,k))<1e-7,p.tf+' '+k);
    }
   }
  }
  const {chart629}=await import('../src/worker/production-entry.mjs');
  const png=Buffer.from(await chart629({...chart,compact:false}));
  assert.equal(png.readUInt32BE(16),1080);
  assert.equal(png.readUInt32BE(20),8100);
  assert.ok(png.length<10000000);
 });
}
test('line settings apply only to the selected overlay',()=>{
 const settings=monitorSettings(JSON.stringify({indicators:['WMA12H','EMA21C'],colors:{WMA12H:'#AB1234'},styles:{WMA12H:'dotted'},widths:{WMA12H:5}}));
 const data=histories();
 trigger(data['5m'],'BUY');
 const p=scan(data,{settings}).report.charts[0].panels[0];
 assert.deepEqual(Object.keys(p.overlays),settings.indicators);
 const {WMA12H:a,EMA21C:b}=p.overlays;
 assert.deepEqual([a.width,a.color,a.style,b.width,b.style],[5,'#AB1234','dotted',2,'solid']);
 for(const input of [{colors:{EMA21C:'bad'}},{styles:{WMA12C:'unknown'}},{widths:{unknown:1}}])
  assert.throws(()=>monitorSettings(JSON.stringify(input)),/INVALID_SETTINGS/);
});
test('migration 0017 options are accepted by the deployed settings parser',()=>{
 const input={every5mStatus:true,buyEntry:true,sellEntry:true,breakoutEntry:true,retestEntry:true,
  indicators:Object.keys(expectedLines),markets:['BTCUSD','ETHUSD'],signalTf:'5m'};
 const settings=monitorSettings(JSON.stringify(input));
 assert.deepEqual(settings.indicators,input.indicators);
 assert.ok(settings.every5mStatus&&settings.buyEntry&&settings.sellEntry);
});
