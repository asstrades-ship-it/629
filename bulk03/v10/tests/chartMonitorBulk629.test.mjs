import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {monitorSettings} from '../src/github/telegramMonitor.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {preview629,chart629} from '../src/worker/production-entry.legacy.mjs';
const spans={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'2h':7200000,'4h':14400000,'6h':21600000,'1d':86400000};
const nowMs=1800057600000;
const frames=Object.keys(spans);
// Deterministic software fixture only, no exchange/Telegram calls.
async function fetchFn(url){
 const p=new URL(url).searchParams,t=p.get('resolution'),span=spans[t]/1000;
 const start=Number(p.get('start')),end=Number(p.get('end'));
 if(!span||!Number.isFinite(start)||!Number.isFinite(end))throw Error('UNEXPECTED_TEST_URL');
 const result=[];
 for(let time=start;time<end;time+=span){
  const jump=['3m','15m'].includes(t)&&time===Math.floor(nowMs/1000/span)*span-span;
  result.push({time,open:10000,high:jump?10050:10010,low:9990,close:jump?10040:10000,volume:100});
 }
 return new Response(JSON.stringify({success:true,result}),{status:200});
}
for(const [name,preview,render] of [['modular',combinedPreview,workerChartPng],['legacy',preview629,chart629]]){
 test('629 BULK1 '+name+' ten frames and authorized timeframe',async()=>{
  const settings=monitorSettings(JSON.stringify({frames:['5m'],signalTf:'5m',summary:false,hdChart:false,darkChart:false,charts:true,trend1m:false,trend3m:false,trend15m:false,trend1h:false}));
  const args={tf:'5m',automatic:true,nowMs,fetchFn,monitorOptions:settings};
  const first=await preview(args);
  assert.equal(first.monitor.decision.action,'WAIT');
  const main=first.monitor.charts.find(c=>c.panels?.length===10);
  assert.ok(main,'main chart must contain ten panels');
  assert.deepEqual(main.panels.map(p=>p.tf),frames);
  const chartOnly=main.panels.find(p=>p.tf==='3m');
  assert.equal(chartOnly.signal,'BUY');assert.equal(chartOnly.entryAuthorized,false);
  assert.equal(chartOnly.signalMarker.side,'BUY');
  assert.equal(chartOnly.signalMarker.closedAt,Math.floor(nowMs/spans['3m'])*spans['3m']);
  const selected=await preview({...args,monitorOptions:{...settings,signalTf:'3m'}});
  assert.equal(selected.monitor.decision.action,name==='legacy'?'BUY':'WAIT');
  const main2=selected.monitor.charts.find(c=>c.panels?.length===10);
  const authorized=main2.panels.find(p=>p.tf==='3m');
  assert.equal(authorized.entryAuthorized,name==='legacy');
  assert.equal(authorized.entryType,'STRONG LONG');
  if(name==='modular'){
   const next=await preview({...args,monitorOptions:{...settings,signalTf:'15m'}});
   assert.equal(next.monitor.decision.action,'BUY');
   assert.equal(next.monitor.decision.plan.frame,'15m');
  }
  const png=Buffer.from(await render({...main2,market:'BTCUSD'}));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.ok(png.length<10_000_000);
 });
}
