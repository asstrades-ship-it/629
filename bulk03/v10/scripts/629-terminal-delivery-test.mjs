import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {confirmed} from '../src/github/telegramClient.mjs';
import {createDeliverySenders} from '../src/github/deliverySenders.mjs';
import {lifecycleDeliveryRetry629} from '../src/github/deliveryCoordinator.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
const {CONTROL_TOKEN,TELEGRAM_BOT_TOKEN,TELEGRAM_CHAT_ID,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_RUN_ATTEMPT}=process.env;
const check=(ok,name)=>{if(!ok)throw Error(name);};
check(GITHUB_REPOSITORY==='asstrades-ship-it/629'&&GITHUB_REF==='refs/heads/629-terminal-delivery-2026-12-27'&&GITHUB_RUN_ATTEMPT==='1','GUARD');
check(CONTROL_TOKEN?.length>=32&&TELEGRAM_BOT_TOKEN&&TELEGRAM_CHAT_ID,'MISSING_CONFIG');
const res=await fetch('https://629.asstrades.workers.dev/background/monitor',{headers:{Authorization:'Bearer '+CONTROL_TOKEN},redirect:'error',signal:AbortSignal.timeout(15000)});
check(res.ok,'CONTROL_READ_FAILED');
const {settings}=await res.json();
check(settings?.markets?.includes('BTCUSD')&&settings.signalTf==='5m'&&settings.charts===true&&settings.hdChart===false&&settings.darkChart===false&&settings.telegramText===true,'UNAPPROVED_SETTINGS');
let current='PREFLIGHT';
const accepted=[];
const safeFetch=async(input,init)=>{
 const u=new URL(input);
 check(u.protocol==='https:'&&u.hostname==='api.telegram.org','UNEXPECTED_TELEGRAM_URL');
 const method=u.pathname.split('/').at(-1);
 check(['getMe','sendPhoto','sendMessage'].includes(method),'UNEXPECTED_TELEGRAM_METHOD');
 let r;
 try{r=await fetch(input,init);}catch(e){console.log('629_TELEGRAM_DIAG '+JSON.stringify({current,method,reason:['AbortError','TimeoutError'].includes(e?.name)?'TIMEOUT':'NETWORK_FAILURE'}));throw Error('TELEGRAM_NETWORK_FAILURE');}
 let body;try{body=await r.clone().json();}catch{}
 const desc=String(body?.description??'').toLowerCase();
 const reason=body?.ok===true?'ACCEPTED':[/photo_invalid_dimensions|photo dimensions|image dimensions/,'DIMENSIONS',/file is too big|file too large|entity too large/,'FILE_SIZE',/caption is too long|caption too long/,'CAPTION_LENGTH',/wrong file identifier|wrong type of the web page content|wrong type of file/,'FILE_TYPE',/failed to get http url content|wrong http url/,'URL_CONTENT',/not enough rights|forbidden|bot was blocked/,'PERMISSION',/too many requests|retry after/,'RATE_LIMIT',/image_process_failed|image process|failed to process/,'IMAGE_PROCESSING',/there is no photo|photo is empty|no photo/,'MISSING_PHOTO'].reduce((acc,x,i,a)=>i%2===0&&acc==='TELEGRAM_REJECTED'&&x.test(desc)?a[i+1]:acc,'TELEGRAM_REJECTED');
 if(['sendMessage','sendPhoto'].includes(method)&&confirmed(body?.result,method==='sendPhoto'))accepted.push({current,method});
 console.log('629_TELEGRAM_DIAG '+JSON.stringify({current,method,status:r.status,errorCode:Number.isFinite(body?.error_code)?body.error_code:null,reason,photoReceipt:method==='sendPhoto'?confirmed(body?.result,true):undefined}));
 return r;
};
// Historical market data, simulated lifecycle fixtures. No production state or replay.
const anchor=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:Date.parse('2026-12-25T19:25:30+05:30'),monitorOptions:settings,lastCloses:{},eventTimeCharts:true});
const rows=anchor.monitor?.report?.charts?.[0]?.panels?.find(x=>x.tf==='5m')?.candles;
check(rows?.length>=20,'HISTORY_UNAVAILABLE');
const span=RESOLUTION_MS['5m'];
const wma=i=>rows.slice(i-11,i+1).reduce((sum,c,j)=>sum+c.close*(j+1),0)/78;
const fixtures={};
for(let i=12;i<rows.length;i++){
 const p=rows[i-1],b=rows[i],entry=p.close;
 const close=b.ts+span,start=p.ts+span;
 if(b.ts!==start)continue;
 const plan=(side,stop,target)=>({market:'BTCUSD',side,entry,stop,target,frame:'5m',closed:start,rr:3,signalOnly:true,reason:'SIMULATED_LIFECYCLE_TEST',managementState:'NORMAL',managementClosed:start});
 if(b.low<entry-0.5){
  fixtures.SL={plan:plan('BUY',(b.low+entry)/2,entry*2),close};
  fixtures.TARGET={plan:plan('SELL',entry*2,(b.low+entry)/2),close};
 }else if(b.high>entry+0.5){
  fixtures.SL={plan:plan('SELL',(b.high+entry)/2,entry/2),close};
  fixtures.TARGET={plan:plan('BUY',entry/2,(b.high+entry)/2),close};
 }
 if(p.close>=wma(i-1)&&b.close<wma(i))fixtures.EXIT={plan:plan('BUY',entry/2,entry*2),close};
 if(p.close<=wma(i-1)&&b.close>wma(i))fixtures.EXIT={plan:plan('SELL',entry*2,entry/2),close};
}
const prepared=[];
const requested=process.env.TERMINAL_TEST_ACTIONS??'EXIT,SL,TARGET';
check(['EXIT,SL,TARGET','SL,TARGET','EXIT'].includes(requested),'UNAPPROVED_TEST_SELECTION');
for(const action of requested.split(',')){
 const fixture=fixtures[action];check(fixture,'FIXTURE_MISSING_'+action);
 const at=fixture.close;
 const preview=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:at+30000,monitorOptions:settings,lastCloses:{'5m':fixture.plan.closed},previousPlan:fixture.plan,eventTimeCharts:true});
 const m=preview.monitor,d=m?.decision,report=m?.report;
 check(preview.snapshot?.autoOrders===false&&preview.liveDelivery===false&&d?.action===action&&d.closed===at&&d.completedPlan?.closed===fixture.plan.closed,'SIMULATED_TERMINAL_MISMATCH_'+action);
 check(lifecycleDeliveryRetry629(m)===true&&report.messages?.length===1&&report.charts?.length===1&&report.charts[0].pageNumber===1,'OUTPUT_NOT_SINGLE_'+action);
 const frame=report.charts[0];
 check(frame.eventSnapshotClose===at&&frame.panels?.length===10&&frame.panels.every(p=>p.missing===true||(p.closedAt<=at&&p.candles.every(c=>c.ts+RESOLUTION_MS[p.tf]<=at))),'CHART_NOT_EVENT_TIME_'+action);
 const text='RESEARCH TEST — NOT A LIVE SIGNAL\nSIMULATED HISTORICAL '+action+' — 629 delivery verification\n'+report.messages[0];
 check(text.length<=4096&&text.includes('Entry candle close:')&&text.includes('Exit candle close:')&&text.includes('Trade status:'),'TEXT_MISSING_LIFECYCLE_'+action);
 const caption=('SIMULATED HISTORICAL '+action+' • NOT A LIVE SIGNAL\n'+String(frame.caption??'')).slice(0,990);
 const image=await workerChartPng({...frame,historicalTest:true,caption});
 const v=new DataView(image.buffer,image.byteOffset,image.byteLength);
 check(image.length>0&&image.length<10_000_000&&v.getUint32(16)+v.getUint32(20)<=10000,'IMAGE_LIMIT');
 console.log('629_TERMINAL_READY '+JSON.stringify({action,closed:at,entryClosed:fixture.plan.closed,width:v.getUint32(16),height:v.getUint32(20),simulated:true,autoOrders:false}));
 prepared.push({action,text,frame:{...frame,historicalTest:true,caption},entryDelivery:lifecycleDeliveryRetry629(m)});
}
for(const p of prepared){
 current=p.action;
 const sender=createDeliverySenders({botToken:TELEGRAM_BOT_TOKEN,chatId:TELEGRAM_CHAT_ID,fetchFn:safeFetch,renderChart:workerChartPng,charts:[p.frame],testMode:true,entryDelivery:p.entryDelivery}).telegram;
 const receipts=[];
 try{await sender({channel:'telegram',id:'ASSTRADES-V10:BTCUSD:TEST:'+p.action,messages:[p.text],receipts});}
 catch(e){console.log('629_TEST_FAILURE '+JSON.stringify({action:p.action,diagnostic:e.telegramDiagnostic??null,confirmed:accepted.filter(a=>a.current===p.action)}));throw Error('TEST_DELIVERY_FAILED_'+p.action);}
 const a=accepted.filter(x=>x.current===p.action);
 check(a.filter(x=>x.method==='sendMessage').length===1&&a.filter(x=>x.method==='sendPhoto').length===1&&receipts.length===1,'TEST_RECEIPT_COUNT_'+p.action);
 console.log('629_TERMINAL_TEST_CONFIRMED '+JSON.stringify({action:p.action,photoCount:1,textCount:1,simulated:true,autoOrders:false}));
}
