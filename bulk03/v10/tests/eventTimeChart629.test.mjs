import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {monitorSettings,HD_INDICATORS} from '../src/github/telegramMonitor.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {deliverStandalone629} from '../src/github/standaloneDelivery629.mjs';
const fixtures=JSON.parse(gunzipSync(readFileSync(new URL('../previews06/delta.json.gz',import.meta.url))));
for(const [name,example] of Object.entries(fixtures)){
 test('event-time '+name+' and research charts exclude two later minutes from every panel',async()=>{
  const cutoff=example.nowMs,nowMs=cutoff+120000;
  let requests=0;
  const fetchFn=async url=>{
   requests++;
   const q=new URL(url).searchParams,frame=q.get('resolution'),span=RESOLUTION_MS[frame]/1000;
   const rows=example.data[frame].slice();
   // Test-only future candles, deliberately distinct from the event price.
   for(let t=rows.at(-1).time+span;t<Math.floor(nowMs/(span*1000))*span;t+=span){
    rows.push({time:t,open:70000,high:70005,low:69995,close:70001,volume:100});
   }
   return Response.json({success:true,result:rows.filter(c=>c.time>=+q.get('start')&&c.time<+q.get('end'))});
  };
  const input={tf:'5m',nowMs,fetchFn,monitorOptions:monitorSettings()};
  const baseline=await combinedPreview(input),baselineRequests=requests;
  const {monitor}=await combinedPreview({...input,eventTimeCharts:true});
  assert.equal(requests,baselineRequests*2,'reuse validated scan histories; no extra upstream calls');
  assert.deepEqual(monitor.decision,baseline.monitor.decision,'preserve entry and management decisions');
  // Deterministic fast-frame alignment fixture: equality to full alignment at cutoff.
  // Closed series remains valid; later candles must not appear in the event chart.
  const alignmentFetch=async url=>{
   const response=await fetchFn(url);
   if(new URL(url).searchParams.get('resolution')!=='1m')return response;
   const data=await response.json();
   return Response.json({success:true,result:data.result.map(c=>{
    const price=c.time>=cutoff/1000-60?51000:50000;
    return {...c,open:price,high:price,low:price,close:price,volume:100};
   })});
  };
  const standalonePreview=await combinedPreview({...input,fetchFn:alignmentFetch,lastCloses:{'1m':cutoff-60000},monitorOptions:monitorSettings(JSON.stringify({signalTf:'15m'})),eventTimeCharts:true});
  const standalone=standalonePreview.monitor.eventReports.filter(r=>r.frame==='1m'&&r.messages.some(m=>m.includes('EMA200 ALIGNMENT LONG')));
  assert.ok(standalone.length,'fixture must cover fresh EMA200 standalone alignment');
  assert.equal(monitor.report.charts.length,1);
  const reports=[{...monitor.report,eventClose:monitor.decision.closed??monitor.decision.plan.closed},...monitor.eventReports,...standalone];
  for(const report of reports){
   assert.equal(report.charts.length,1);
   const page=report.charts[0],event=report.eventClose;
   assert.equal(page.eventSnapshotClose,event);
   assert.match(page.caption,/\(event-time\)/);
   assert.doesNotMatch(page.caption,/not event-time snapshot/);
   assert.equal(page.panels.length,10);
   for(const panel of page.panels){
    assert.equal(panel.missing,undefined);
    assert.equal(panel.closedAt,Math.floor(event/RESOLUTION_MS[panel.tf])*RESOLUTION_MS[panel.tf]);
    assert.equal(panel.close,panel.candles.at(-1).close);
    assert.ok(panel.candles.every(c=>c.ts+RESOLUTION_MS[panel.tf]<=event));
    assert.ok(panel.crosses.every(c=>c.closedAt<=event));
    assert.ok(HD_INDICATORS.every(k=>panel.overlays[k].values.length===panel.candles.length));
   }
  }
  assert.equal(monitor.report.charts[0].panels.find(p=>p.tf==='1m').closedAt,cutoff);
  assert.notEqual(monitor.report.charts[0].panels.find(p=>p.tf==='1m').close,70001);
  assert.equal(monitor.report.charts[0].panels.find(p=>p.tf==='5m').signalMarker.closedAt,cutoff);
 });
}
test('consolidated research image identifies only its own snapshot, while text keeps every claimed event',async()=>{
 const now=1800000120000,market='BTCUSD',early=now-120000,seen=new Set(),out=[];
 const make=(frame,close)=>({frame,eventClose:close,eventKey:frame+':'+(close-RESOLUTION_MS[frame])+':EVENTS',action:'RETEST',actions:['RETEST'],silent:false,messages:['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n629 BTCUSD\n'+frame+' RETEST'],charts:[{market,pageNumber:1,eventSnapshotClose:close,caption:'629 BTCUSD '+frame+' RETEST snapshot '+close}]});
 const args={monitor:{eventReports:[make('5m',early),make('1m',now)]},snapshot:{market,tf:'5m'},prefs:{markets:[market],telegramText:true,charts:true},channels:{telegram:true},clock:()=>now,ledger:{claim:async e=>{if(seen.has(e.id))return false;seen.add(e.id);return true},finish:async()=>true},deliver:async ({monitor,ledger})=>{const e={id:'ASSTRADES-V10:BTCUSD:'+monitor.report.eventKey+':telegram',channel:'telegram'};assert.ok(await ledger.claim(e));out.push(monitor.report);await ledger.finish(e,true);return {sent:true}}};
 await deliverStandalone629(args);
 assert.equal(out.length,1);assert.equal(out[0].charts.length,1);
 assert.equal(out[0].charts[0].eventSnapshotClose,early);
 assert.match(out[0].charts[0].caption,/EVENT-TIME SNAPSHOT/);
 assert.doesNotMatch(out[0].charts[0].caption,/1m RETEST/);
 assert.match(out[0].messages[0],/5m RETEST/);
 assert.match(out[0].messages[0],/1m RETEST/);
});
