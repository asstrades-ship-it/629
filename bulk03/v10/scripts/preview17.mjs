import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {formatIstTimestamp} from '../src/core/istTime.mjs';
import {monitorSettings,telegramMonitor} from '../src/github/telegramMonitor.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {exactMarkerIndex629} from '../src/github/chartStatus629.mjs';

// Deterministic, synthetic completed candles. No network or delivery transport.
const nowMs=Date.UTC(2026,11,25,12),tf='5m';
const output=new URL('../previews17/',import.meta.url);
mkdirSync(output,{recursive:true});
const manifest=[];
for(const scenario of ['WAIT','LONG','SHORT','STRONG_LONG','STRONG_SHORT','RETEST']){
 const histories=Object.fromEntries(STATUS_TFS.map((frame,k)=>{
  const span=RESOLUTION_MS[frame],end=Math.floor(nowMs/span)*span;
  const value=i=>90000+Math.round(48*Math.sin(i*.16+k)+26*Math.sin(i*.51)+14*Math.sin(i*2.18));
  return [frame,Array.from({length:500},(_,i)=>{
   let close=value(i),open=value(i-1);
   if(frame===tf&&i>=487){
    close=90000;open=90000+(i%2?6:-6);
    if(scenario==='RETEST'&&i>=498)close=i===498?90100:90110;
    else if(i===499&&scenario!=='WAIT')close+=(scenario.endsWith('LONG')?1:-1)*(scenario.startsWith('STRONG')?95:12);
   }
   return {ts:end-(500-i)*span,open,close,high:Math.max(open,close)+22,low:Math.min(open,close)-22,volume:150+i%23};
  })];
 }));
 const settings=monitorSettings(JSON.stringify({charts:false,hdChart:true}));
 const {decision,charts}=telegramMonitor({market:'BTCUSD',histories,tf,nowMs,changes:[],settings});
 const chart=charts.find(c=>c.hd);
 assert.deepEqual(chart.panels.map(p=>p.tf),STATUS_TFS);
 for(const panel of chart.panels){
  assert.deepEqual(Object.keys(panel.overlays),settings.indicators);
  if(panel.signalMarker){
   const i=exactMarkerIndex629(panel.candles,RESOLUTION_MS[panel.tf],panel.signalMarker.closedAt);
   assert.equal(i,59);
   assert.equal(panel.candles[i].close,panel.signalMarker.price);
  }
 }
 const p=chart.panels.find(p=>p.tf===tf);
 if(scenario==='WAIT'){
  assert.equal(p.signal,'WAIT');assert.ok(p.waitReason);assert.equal(p.signalMarker,null);
 }else{
  assert.equal(decision.action,scenario.endsWith('SHORT')?'SELL':'BUY');
  assert.equal(p.signalMarker.closedAt,nowMs);
  assert.match(p.levelText,/ENTRY .* SL .* TARGET /);
  if(scenario==='RETEST')assert.equal(p.retest,'CONFIRMED');
  else assert.equal(decision.entryType,scenario);
 }
 const png=Buffer.from(await workerChartPng({...chart,offlinePreview:true}));
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2160,4050]);
 assert.ok(png.length<10000000);
 writeFileSync(new URL(scenario+'.png',output),png);
 manifest.push({scenario,market:chart.market,tf,close:formatIstTimestamp(p.closedAt),action:p.signal,status:p.statusText,levels:p.levelText,retest:p.retest,marker:p.signalMarker,bytes:png.length});
}
writeFileSync(new URL('manifest.json',output),JSON.stringify({synthetic:true,delivery:false,manifest},null,2)+'\n');
console.log(manifest.map(p=>[p.scenario,p.action,p.status,p.bytes]));
