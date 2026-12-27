import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {createHash} from 'node:crypto';
const token=process.env.CONTROL_TOKEN;
if(process.env.GITHUB_REPOSITORY!=='asstrades-ship-it/629'||process.env.GITHUB_REF!=='refs/heads/629-image1-singletext-2026-12-27'||!token||token.length<32)throw Error('GUARD');
const res=await fetch('https://629.asstrades.workers.dev/background/monitor',{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
if(!res.ok)throw Error('CONTROL_READ_HTTP_'+res.status);
const {settings}=await res.json();
if(!settings?.markets?.includes('BTCUSD')||settings.signalTf!=='5m'||settings.charts!==true||settings.hdChart!==false||settings.darkChart!==false)throw Error('UNAPPROVED_SETTINGS');
for(const [kind,stamp] of [['FAILED_TEST','2026-12-27T18:23:45+05:30'],['HISTORICAL_BUY','2026-12-25T19:25:30+05:30'],['HISTORICAL_SELL','2026-12-25T19:05:30+05:30']]){
 try{
 const preview=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:Date.parse(stamp),monitorOptions:settings,lastCloses:{},manualStatus:kind==='FAILED_TEST',eventTimeCharts:kind!=='FAILED_TEST'});
 const chart=(preview.monitor?.charts??[]).find(c=>c.pageNumber===1);
 if(!chart)throw Error('MISSING_IMAGE_1');
 const decision=preview.monitor?.decision;
 console.log('629_IMAGE1_PREVIEW '+JSON.stringify({kind,action:decision?.action,closed:decision?.closed??decision?.plan?.closed??null,entry:decision?.plan?.entry??null,panels:chart.panels?.map(p=>({tf:p.tf,missing:!!p.missing})),autoOrders:preview.snapshot?.autoOrders}));
 try{
 const png=await workerChartPng({...chart,historicalTest:true});
 const view=new DataView(png.buffer,png.byteOffset,png.byteLength);
 console.log('629_IMAGE1_RENDER '+JSON.stringify({kind,bytes:png.byteLength,width:view.getUint32(16),height:view.getUint32(20),sha256:createHash('sha256').update(png).digest('hex'),pass:true}));
 }catch(e){console.log('629_IMAGE1_RENDER '+JSON.stringify({kind,pass:false,error:String(e?.message??'UNKNOWN').slice(0,160),where:String(e?.stack??'').split('\n').find(x=>x.includes('/src/github/'))?.trim().slice(0,200)}));process.exitCode=1;}
 }catch(e){console.log('629_IMAGE1_PREVIEW_FAILED '+JSON.stringify({kind,error:String(e?.message??'UNKNOWN').slice(0,160)}));process.exitCode=1;}
}
