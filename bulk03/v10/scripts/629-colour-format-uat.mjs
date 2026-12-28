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
check(GITHUB_REPOSITORY==='asstrades-ship-it/629'&&GITHUB_REF==='refs/heads/629-alert-color-format-2026-12-28'&&GITHUB_RUN_ATTEMPT==='1','GUARD');
check(CONTROL_TOKEN?.length>=32&&TELEGRAM_BOT_TOKEN&&TELEGRAM_CHAT_ID,'MISSING_CONFIG');
const res=await fetch('https://629.asstrades.workers.dev/background/monitor',{headers:{Authorization:'Bearer '+CONTROL_TOKEN},redirect:'error',signal:AbortSignal.timeout(15000)});
check(res.ok,'CONTROL_READ_FAILED');
const {settings}=await res.json();
check(settings?.markets?.includes('BTCUSD')&&settings.signalTf==='5m'&&settings.charts===true&&settings.telegramText===true,'UNAPPROVED_SETTINGS');
const control=await fetch('https://629.asstrades.workers.dev/background/settings',{headers:{Authorization:'Bearer '+CONTROL_TOKEN},redirect:'error',signal:AbortSignal.timeout(15000)});
check(control.ok,'CONTROL_READ_FAILED');
const {settings:owner}=await control.json();
check(owner?.account==='ASSTRADES'&&owner.autoOrders===false&&owner.liveDelivery===false&&owner.researchOnly===true,'UNSAFE_CONTROL');
const enabledPages=[1,2,3].filter(n=>settings[{1:'charts',2:'hdChart',3:'darkChart'}[n]]===true);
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



import {deliverCombined629,combinedReport629} from '../src/github/combinedDelivery629.mjs';
import {freshEntry} from '../src/github/hybridScheduler.mjs';
import {standaloneReports629} from '../src/github/standaloneDelivery629.mjs';
import {coordinateDelivery} from '../src/github/deliveryCoordinator.mjs';
import {sharedAlertSnapshot} from '../src/github/sharedAlertSnapshot.mjs';

const times=['19:25','19:05','19:00','17:45','19:30','20:00','20:30','21:00','21:30','22:00','22:30','18:15','19:15','19:45','20:15','20:45','21:15','21:45','22:15','22:45','16:00','16:30','17:00','17:15','18:45'];
const cache=new Map(),chosen=new Map();
for(const time of times){
 const at=Date.parse('2026-12-25T'+time+':00+05:30'), now=at+30000;
 let v;
 try{v=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:now,monitorOptions:settings,lastCloses:{'5m':at-300000,'1m':at-300000,'3m':at-300000},eventTimeCharts:true});}
 catch{console.log('629_HISTORICAL_SOURCE_UNAVAILABLE '+time);continue;}
 check(v.snapshot?.autoOrders===false&&v.liveDelivery===false,'UNSAFE_PREVIEW');
 const monitor=v.monitor,primary=freshEntry(monitor,now);
 if(!primary||!['BUY','SELL'].includes(primary.action)||chosen.has(primary.action))continue;
 const others=standaloneReports629(monitor,'BTCUSD',settings,now);
 const claims=[{primary:true,report:monitor.report,frame:primary.frame,close:primary.closed},...others.map(report=>({report,frame:report.frame,close:report.eventClose}))];
 const combined=combinedReport629({market:'BTCUSD',claims,prefs:settings,monitor});
 const chart=combined?.charts?.find(c=>c.pageNumber===1),msg=combined?.messages?.[0]??'';
 if(combined?.messages?.length!==1||!chart||chart.panels?.length!==10||!chart.panels.every(p=>p.missing||p.closedAt<=chart.eventSnapshotClose)||!['T1:','T2:','T3:','Entry:','SL:','Target:','ALL TIMEFRAMES'].every(x=>msg.includes(x))||msg.includes('Additional chart detail omitted.'))continue;
 if(JSON.stringify(combined.charts.map(c=>c.pageNumber))!==JSON.stringify(enabledPages))continue;
 // Check that the actual saved MA styles reach every available event-time panel.
 for(const panel of chart.panels.filter(p=>!p.missing)){
  for(const [key,overlay] of Object.entries(panel.overlays??{})){
   if(settings.colors?.[key])check(overlay.color===settings.colors[key],'MA_COLOUR_MISMATCH');
   if(settings.styles?.[key])check(overlay.style===settings.styles[key],'MA_STYLE_MISMATCH');
   if(settings.widths?.[key])check(overlay.width===Math.min(5,settings.widths[key]),'MA_WIDTH_MISMATCH');
  }
 }
 chosen.set(primary.action,{v,monitor,primary,now});
 console.log('629_HISTORICAL_READY '+JSON.stringify({action:primary.action,time,groups:claims.length,pages:enabledPages}));
 if(chosen.size===2)break;
}
check(chosen.size===2,'BOTH_HISTORICAL_SIGNALS_REQUIRED');
for(const action of ['BUY','SELL']){
 const {v,monitor,primary,now}=chosen.get(action);current=action;
 const snapshot=sharedAlertSnapshot(v,now),claimed=new Set(),finished=new Map();
 const ledger={claim:async e=>{if(claimed.has(e.id))return false;claimed.add(e.id);return true;},finish:async(e,ok)=>finished.set(e.id,ok)};
 let deliveries=0;
 const deliver=async args=>{
  deliveries++;
  const report=args.monitor.report;
  check(report.messages.length===1&&report.charts.length===enabledPages.length,'INVALID_COMBINED');
  const frame=report.charts.find(c=>c.pageNumber===1);
  const image=await workerChartPng({...frame,historicalTest:true});
  const view=new DataView(image.buffer,image.byteOffset,image.byteLength);
  check(view.getUint32(16)===2160&&view.getUint32(20)===4050,'HD_SIZE');
  const text='RESEARCH TEST — NOT A LIVE SIGNAL\nHISTORICAL '+action+' — COLOUR AND SHORT FORMAT VERIFICATION\n'+report.messages[0].split('\n').slice(1).join('\n');
  const charts=report.charts.map(c=>({...c,historicalTest:true,caption:('HISTORICAL '+action+' • NOT A LIVE SIGNAL\n'+c.caption).slice(0,970)}));
  check(text.length<=4096,'TEXT_SIZE');
  console.log('629_HD_RENDER '+JSON.stringify({action,width:2160,height:4050,pages:enabledPages,groups:claimed.size}));
  return coordinateDelivery({...args,automatic:false,monitor:{...args.monitor,report:{...report,messages:[text],charts}}});
 };
 const args={monitor,snapshot,prefs:settings,settings:{account:'ASSTRADES',mode:'GITHUB_ACTIVE',tf:'5m',researchOnly:true,autoOrders:false,liveDelivery:false},transport:{botToken:TELEGRAM_BOT_TOKEN,chatId:TELEGRAM_CHAT_ID,fetchFn:safeFetch,renderChart:workerChartPng},ledger,channels:{telegram:true,mobile:false},provider:'GITHUB',deliver,primary,clock:()=>now};
 const result=await deliverCombined629(args);
 check(result.sent&&finished.size===claimed.size&&[...finished.values()].every(Boolean),'DELIVERY_UNCONFIRMED');
 check(!(await deliverCombined629(args)).sent&&deliveries===1,'DUPLICATE');
 const a=accepted.filter(x=>x.current===action);
 check(a.filter(x=>x.method==='sendMessage').length===1&&a.filter(x=>x.method==='sendPhoto').length===enabledPages.length,'RECEIPTS');
 console.log('629_COLOUR_UAT_CONFIRMED '+JSON.stringify({action,textCount:1,photoCount:enabledPages.length,duplicateSuppressed:true,autoOrders:false}));
}
