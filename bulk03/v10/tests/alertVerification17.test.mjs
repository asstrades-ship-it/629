import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorSettings,telegramMonitor} from '../src/github/telegramMonitor.mjs';
import {actionableAlert} from '../src/github/alertOutputPolicy.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';

const nowMs=Date.UTC(2026,11,25,12);
function run(options,{move=0,changes=[],lastCloses={}}={}){
 const histories=Object.fromEntries(STATUS_TFS.map(tf=>{
  const span=RESOLUTION_MS[tf];
  return [tf,Array.from({length:240},(_,i)=>({
   ts:Math.floor(nowMs/span)*span-(240-i)*span,open:100,close:100,high:101,low:99,volume:10
  }))];
 }));
 Object.assign(histories['5m'].at(-1),{high:Math.max(101,100+move),low:Math.min(99,100+move),close:100+move});
 return telegramMonitor({market:'BTCUSD',histories,tf:'5m',nowMs,changes,lastCloses,settings:monitorSettings(JSON.stringify(options))});
}
for(let mask=0;mask<8;mask++)test('image selection '+mask+' survives serialization and fresh entry routing',()=>{
 const input={charts:!!(mask&1),hdChart:!!(mask&2),darkChart:!!(mask&4)};
 const pages=[1,2,3].filter(page=>mask&(1<<(page-1)));
 for(const move of [10,-10]){
  const {decision,report}=run(input,{move});
  assert.equal(decision.action,move>0?'BUY':'SELL');
  assert.deepEqual(report.charts.map(c=>c.pageNumber),pages);
  for(const chart of report.charts)assert.deepEqual((chart.panels??chart.summary).map(p=>p.tf),STATUS_TFS);
  assert.match(report.messages[0],/AUTO ORDERS OFF/);
 }
});
for(const direction of ['ABOVE','BELOW'])test('MA '+direction+' routes once as information and respects controls',()=>{
 const changes=[{tf:'15m',ts:nowMs-900000,pair:['WMA12C','EMA21C'],direction,price:100,values:[100,100]}];
 const options={alerts:['cross'],alertFrames:['15m']};
 const first=run(options,{changes});
 assert.equal(first.decision.action,'WAIT');
 assert.equal(actionableAlert(first.decision.action),false);
 assert.ok(first.report.silent);
 assert.equal(first.eventReports.length,1);
 const research=first.eventReports[0];
 assert.match(research.messages[0],/NOT A LIVE SIGNAL/);
 assert.equal(research.messages.join(' ').split('WMA12C / EMA21C crossed '+direction).length,2);
 assert.deepEqual(research.charts.map(c=>c.pageNumber),[1]);
 assert.ok(run(options,{changes,lastCloses:{'15m':nowMs}}).eventReports.length===0);
 assert.ok(run({...options,alerts:[]},{changes}).eventReports.length===0);
 assert.ok(run({...options,alertFrames:['5m']},{changes}).eventReports.length===0);
});
test('all overlays OFF leaves a real entry and its exact marker intact',()=>{
 const {charts,decision}=run({indicators:[],hdChart:true},{move:10});
 assert.equal(decision.action,'BUY');
 assert.ok(charts.some(c=>Array.isArray(c.panels)));
  for(const chart of charts.filter(c=>Array.isArray(c.panels))){
  const panel=chart.panels.find(p=>p.tf==='5m');
  assert.deepEqual(panel.overlays,{});
  assert.equal(panel.total,0);
  assert.equal(panel.alignment,'WAIT DATA');
  assert.equal(panel.signalMarker.closedAt,nowMs);
  assert.equal(panel.signalMarker.price,110);
 }
});
