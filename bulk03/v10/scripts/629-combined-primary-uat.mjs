import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {confirmed} from '../src/github/telegramClient.mjs';
import {createDeliverySenders} from '../src/github/deliverySenders.mjs';
import {lifecycleDeliveryRetry629} from '../src/github/deliveryCoordinator.mjs';
import {fastAlignmentEvent629,activeTargetEvents629} from '../src/github/approvedEvents629.mjs';
import {reportPlan} from '../src/github/reportPlan.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
const {CONTROL_TOKEN,TELEGRAM_BOT_TOKEN,TELEGRAM_CHAT_ID,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_RUN_ATTEMPT}=process.env;
const check=(ok,name)=>{if(!ok)throw Error(name);};
check(GITHUB_REPOSITORY==='asstrades-ship-it/629'&&GITHUB_REF==='refs/heads/629-combined-mtf-2026-12-27'&&GITHUB_RUN_ATTEMPT==='1','GUARD');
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
 if(method==='sendMessage'||method==='sendPhoto'){
  const visible=method==='sendMessage'?JSON.parse(init.body).text:init.body.get('caption');
  check(typeof visible==='string'&&/^TEST\b/.test(visible)&&!/research/i.test(visible)&&visible.includes('NOT A LIVE SIGNAL'),'VISIBLE_TEST_LABEL_INVALID');
 }
 check(['getMe','sendPhoto','sendMessage'].includes(method),'UNEXPECTED_TELEGRAM_METHOD');
 let r;
 try{r=await fetch(input,init);}catch(e){console.log('629_TELEGRAM_DIAG '+JSON.stringify({current,method,reason:['AbortError','TimeoutError'].includes(e?.name)?'TIMEOUT':'NETWORK_FAILURE',networkCode:['ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(e?.cause?.code)?e.cause.code:'UNCLASSIFIED'}));throw Error('TELEGRAM_NETWORK_FAILURE');}
 let body;try{body=await r.clone().json();}catch{}
 const desc=String(body?.description??'').toLowerCase();
 const reason=body?.ok===true?'ACCEPTED':[/photo_invalid_dimensions|photo dimensions|image dimensions/,'DIMENSIONS',/file is too big|file too large|entity too large/,'FILE_SIZE',/caption is too long|caption too long/,'CAPTION_LENGTH',/wrong file identifier|wrong type of the web page content|wrong type of file/,'FILE_TYPE',/failed to get http url content|wrong http url/,'URL_CONTENT',/not enough rights|forbidden|bot was blocked/,'PERMISSION',/too many requests|retry after/,'RATE_LIMIT',/image_process_failed|image process|failed to process/,'IMAGE_PROCESSING',/there is no photo|photo is empty|no photo/,'MISSING_PHOTO'].reduce((acc,x,i,a)=>i%2===0&&acc==='TELEGRAM_REJECTED'&&x.test(desc)?a[i+1]:acc,'TELEGRAM_REJECTED');
 if(['sendMessage','sendPhoto'].includes(method)&&confirmed(body?.result,method==='sendPhoto'))accepted.push({current,method});
 console.log('629_TELEGRAM_DIAG '+JSON.stringify({current,method,status:r.status,errorCode:Number.isFinite(body?.error_code)?body.error_code:null,reason,photoReceipt:method==='sendPhoto'?confirmed(body?.result,true):undefined}));
 return r;
};


import {deliverCombined629} from '../src/github/combinedDelivery629.mjs';
import {freshEntry} from '../src/github/hybridScheduler.mjs';
import {standaloneReports629} from '../src/github/standaloneDelivery629.mjs';
import {coordinateDelivery} from '../src/github/deliveryCoordinator.mjs';
import {sharedAlertSnapshot} from '../src/github/sharedAlertSnapshot.mjs';

let selected;
for(const time of ['19:05','19:25','18:45','18:15','19:00','17:30','17:45','20:00','20:15','20:30','21:00','21:15','21:30','21:45','22:00','22:15','22:30']){
 const at=Date.parse('2026-12-25T'+time+':00+05:30'), now=at+30000;
 check(!['18:00','18:30'].includes(time),'PREVIOUS_TEST_MUST_NOT_REPEAT');
 const previous= time==='18:50'?{market:'BTCUSD',side:'SELL',entry:49970,risk:153.08333333333333,stop:50123.083333333336,target:49510.75,rr:3,frame:'5m',closed:Date.parse('2026-12-25T18:35:00+05:30'),signalOnly:true,reason:'SIMULATED_LIFECYCLE_TEST',managementState:'NORMAL',managementClosed:Date.parse('2026-12-25T18:45:00+05:30')}:null;
 const preview=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:now,monitorOptions:settings,lastCloses:{'5m':at-300000,'1m':at-300000,'3m':at-300000},previousPlan:previous,eventTimeCharts:true});
 const monitor=preview.monitor,primary=freshEntry(monitor,now);
 const others=standaloneReports629(monitor,'BTCUSD',settings,now);
 const tfs=new Set([...(primary?[primary.frame]:[]),...others.map(r=>r.frame)]);
 console.log('629_COMBINED_CANDIDATE '+JSON.stringify({time,primary:primary?.action??null,frames:[...tfs],groups:others.length}));
 check(preview.snapshot?.autoOrders===false&&preview.liveDelivery===false,'UNSAFE_PREVIEW');
 if(primary&&['BUY','SELL'].includes(primary.action)&&tfs.size>=2){selected={preview,monitor,primary,now,tfs:[...tfs],simulated:!!previous};break;}
}
check(selected,'NO_PRIMARY_MULTIFRAME_FIXTURE');
const {preview,monitor,primary,now,tfs,simulated}=selected;
const snapshot=sharedAlertSnapshot(preview,now);
const claimed=new Set(),finished=new Map();
const ledger={claim:async e=>{if(claimed.has(e.id))return false;claimed.add(e.id);return true;},finish:async(e,ok)=>finished.set(e.id,ok)};
let deliveries=0;
const deliver=async args=>{
 deliveries++;
 const report=args.monitor.report;
 check(report.messages.length===1&&report.charts.length===1&&report.charts[0].pageNumber===1,'COMBINED_COUNTS');
 check(report.messages[0].includes('Entry:')&&report.messages[0].includes('SL:')&&report.messages[0].includes('Target:'),'MISSING_LIFECYCLE_FIELDS');
 check(report.messages[0].includes('ALL TIMEFRAMES')&&report.messages[0].includes('COMBINED MULTI-TIMEFRAME ALERT'),'MISSING_STATUS');
 const frame=report.charts[0];
 check(frame.panels.length===10&&frame.panels.every(p=>p.missing||p.closedAt<=frame.eventSnapshotClose),'LOOKAHEAD');
 const rendered=await workerChartPng({...frame,historicalTest:true});
 const v=new DataView(rendered.buffer,rendered.byteOffset,rendered.byteLength);
 console.log('629_COMBINED_READY '+JSON.stringify({primary:primary.action,frames:tfs,groups:claimed.size,width:v.getUint32(16),height:v.getUint32(20),autoOrders:false,simulated}));
 const text='RESEARCH TEST — NOT A LIVE SIGNAL\n'+(simulated?'SIMULATED LIFECYCLE + HISTORICAL CANDLES':'HISTORICAL CLOSED CANDLES')+'\n'+report.messages[0].split('\n').slice(1).join('\n');
 const caption='HISTORICAL COMBINED TEST • NOT A LIVE SIGNAL\n'+frame.caption;
 check(text.length<=4096&&caption.length<=970,'TEST_SIZE');
 const safeReport={...report,messages:[text],charts:[{...frame,historicalTest:true,caption}]};
 return coordinateDelivery({...args,automatic:false,monitor:{...args.monitor,report:safeReport}});
};
current='COMBINED MTF';
const args={monitor,snapshot,prefs:settings,settings:{account:'ASSTRADES',mode:'GITHUB_ACTIVE',tf:'5m',researchOnly:true,autoOrders:false,liveDelivery:false},transport:{botToken:TELEGRAM_BOT_TOKEN,chatId:TELEGRAM_CHAT_ID,fetchFn:safeFetch,renderChart:workerChartPng},ledger,channels:{telegram:true,mobile:false},provider:'GITHUB',deliver,primary,clock:()=>now};
const first=await deliverCombined629(args);
check(first.sent===true&&claimed.size>=2&&finished.size===claimed.size&&[...finished.values()].every(Boolean),'COMBINED_DELIVERY_FAILED');
const second=await deliverCombined629(args);
check(second.sent===false&&deliveries===1,'DUPLICATE_DELIVERY');
check(accepted.filter(x=>x.method==='sendMessage').length===1&&accepted.filter(x=>x.method==='sendPhoto').length===1,'TELEGRAM_RECEIPT_COUNT');
console.log('629_COMBINED_CONFIRMED '+JSON.stringify({textCount:1,photoCount:1,primary:primary.action,frames:tfs,groups:claimed.size,duplicateSuppressed:true,autoOrders:false}));
