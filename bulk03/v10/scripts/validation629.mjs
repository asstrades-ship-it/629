// Offline single-slot notification fixtures. No exchange, transport, D1 or order bindings.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const file=f=>new URL('../'+f,import.meta.url);
const src=readFileSync(file('src/worker/production-entry.mjs'),'utf8');
const api=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {telegramMonitor,monitorSettings,workerChartPng,RESOLUTION_MS,STATUS_TFS}').toString('base64'));
const nowMs=Date.UTC(2026,1,1,12),span=300000;
const settings={...api.monitorSettings(),summary:true,manualStatus:true};
const dir=file('previews-629/');
mkdirSync(dir,{recursive:true});
function mock(event,previousPlan){
 const sign=['SELL','EXIT'].includes(event)?-1:1;
 const histories=Object.fromEntries(api.STATUS_TFS.map((tf,j)=>{
  const step=api.RESOLUTION_MS[tf];
  const bars=Array.from({length:300},(_,i)=>{
   let close=90000+sign*(i-299)*(j+1);
   if(tf==='5m'){
    close=90000;
    if(i===298&&previousPlan)close=previousPlan.entry;
    if(i===299)close=({BUY:90040,SELL:89960,WAIT:90000,RUNNING:90050,EXIT:89960,SL:previousPlan?.stop,TARGET:previousPlan?.target})[event];
   }
   return {ts:Math.floor(nowMs/step)*step-(300-i)*step,open:close-sign*2,close,low:close-(event==='EXIT'&&tf==='5m'&&i===299?3:30),high:close+30,volume:100+i};
  });
  return [tf,bars];
 }));
 return api.telegramMonitor({histories,changes:[],nowMs,tf:'5m',settings,previousPlan,automatic:true});
}
const previousPlan={...mock('BUY').decision.plan,closed:nowMs-span};
for(const event of ['BUY','SELL','WAIT','RUNNING','SL','TARGET','EXIT']){
 const monitor=mock(event,['BUY','SELL','WAIT'].includes(event)?undefined:previousPlan);
 assert.equal(monitor.decision.action,event==='RUNNING'?'WAIT':event,event);
 const chart=monitor.charts.find(c=>c.page);
 assert.equal(chart.summary.length,10);
 assert.ok(chart.summary.every(panel=>!panel.missing));
 if(event==='RUNNING')assert.equal(chart.page.active,true);
 const png=await api.workerChartPng({...chart,historicalTest:true});
 writeFileSync(new URL(event+'.png',dir),png);
 console.log(event,chart.page.opportunity,png.length);
}
const data=JSON.parse(gunzipSync(readFileSync(file('previews06/delta.json.gz'))));
const fixture=data.SELL;
const fetchFn=async url=>{
 const q=new URL(url).searchParams;
 return Response.json({success:true,result:fixture.data[q.get('resolution')].filter(c=>c.time>=+q.get('start')&&c.time<+q.get('end'))});
};
for(let i=0;i<3;i++){
 const start=process.cpuUsage();
 const result=await api.preview629({automatic:true,monitorOptions:api.monitorSettings(),tf:'5m',nowMs:fixture.nowMs,fetchFn});
 assert.equal(result.monitor.decision.action,'SELL');
 assert.equal(result.snapshot.autoOrders,false);
 assert.equal(result.monitor.report.charts.length,1);
 const scan=process.cpuUsage(start);
 const png=Buffer.from(await api.chart629({...result.monitor.report.charts[0],historicalTest:true}));
 const total=process.cpuUsage(start);
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2880,2640]);
 writeFileSync(new URL('HISTORICAL-TEST-SELL-Page1.png',dir),png);
 console.log(JSON.stringify({scanMs:(scan.user+scan.system)/1000,scanAndPage1Ms:(total.user+total.system)/1000,peakRSSMiB:process.resourceUsage().maxRSS/1024}));
}
