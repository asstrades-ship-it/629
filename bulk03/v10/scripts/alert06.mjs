// Offline replay of public BTCUSD candles. No Telegram, D1 or order bindings.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const read=f=>readFileSync(new URL('../'+f,import.meta.url));
const fixture=JSON.parse(gunzipSync(read('previews06/delta.json.gz')));
const src=read('src/worker/production-entry.mjs');
const api=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {combinedPreview,monitorSettings,workerChartPng,RESOLUTION_MS}').toString('base64'));
mkdirSync(new URL('../previews-bulk06/',import.meta.url),{recursive:true});
for(const [action,{nowMs,data}] of Object.entries(fixture)){
 const fetchFn=async url=>{
  const q=new URL(url).searchParams,tf=q.get('resolution');
  assert.equal(q.get('symbol'),'BTCUSD');
  return Response.json({success:true,result:data[tf].filter(c=>c.time>=+q.get('start')&&c.time<+q.get('end'))});
 };
 const p=await api.combinedPreview({tf:'5m',nowMs,fetchFn,monitorOptions:api.monitorSettings()});
 console.log(action,p.monitor.decision.action,new Date(nowMs).toISOString(),p.monitor.decision.reason??p.monitor.decision.plan.entry);
 assert.equal(p.monitor.decision.action,action);
 assert.equal(p.snapshot.autoOrders,false);
 assert.equal(p.monitor.report.charts.length,3);
 for(const [i,c] of p.monitor.report.charts.entries()){
  const png=await api.workerChartPng({...c,historicalTest:true});
  if(i<2)assert.ok(read('previews06/'+action+'-'+(i+1)+'.png').equals(png),'Unexpected HD image difference');
  else writeFileSync(new URL('../previews-bulk06/'+action+'.png',import.meta.url),png);
 }
}
