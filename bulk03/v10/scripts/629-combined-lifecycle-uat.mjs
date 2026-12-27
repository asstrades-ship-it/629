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

import {combinedReport629} from '../src/github/combinedDelivery629.mjs';
const span=RESOLUTION_MS['5m'];
const times=['19:00','17:45','19:30','20:00','20:30','21:00','21:30','22:00','22:30','18:15','19:05','19:15','19:25','19:45','20:15','20:45','21:15','21:45','22:15','22:45','16:00','16:30','17:00','17:15','18:45'];
const used=new Set(),cache=new Map(),prepared=[],missing=[],confirmedActions=[];
const stamp=time=>Date.parse('2026-12-25T'+time+':00+05:30');
const options=at=>({market:'BTCUSD',tf:'5m',nowMs:at+30000,monitorOptions:settings,lastCloses:{'5m':at-span,'1m':at-span,'3m':at-span},eventTimeCharts:true});
async function base(time){
 if(!cache.has(time)){const at=stamp(time);const v=await combinedPreview(options(at));check(v.snapshot?.autoOrders===false&&v.liveDelivery===false,'UNSAFE_PREVIEW');cache.set(time,v);}
 return cache.get(time);
}
function simulate(action,rows,at){
 const b=rows.at(-1),p=rows.at(-2);
 if(!b||!p||b.ts+span!==at||p.ts+span!==b.ts||rows.length<13)return null;
 const entry=p.close,rr=settings.rr;
 for(const side of ['BUY','SELL']){
  const sign=side==='BUY'?1:-1,adverse=Math.max(0,sign>0?entry-b.low:b.high-entry),favorable=Math.max(0,sign>0?b.high-entry:entry-b.low);
  let risk;
  if(action==='SL'&&adverse>1)risk=adverse/2;
  if(action==='TARGET'&&favorable/rr>adverse+0.05)risk=(adverse+favorable/rr)/2;
  if(action==='EXIT'){
   const wma=i=>rows.slice(i-11,i+1).reduce((sum,c,j)=>sum+c.close*(j+1),0)/78;
   const i=rows.length-1, crossed=side==='BUY'?p.close>=wma(i-1)&&b.close<wma(i):p.close<=wma(i-1)&&b.close>wma(i);
   if(crossed)risk=entry/(rr+2);
  }
  if(!Number.isFinite(risk)||risk<=0||entry-sign*risk<=0||entry+sign*risk*rr<=0)continue;
  const plan={market:'BTCUSD',side,entry,risk,stop:entry-sign*risk,target:entry+sign*risk*rr,rr,frame:'5m',closed:b.ts,signalOnly:true,reason:'SIMULATED_LIFECYCLE_TEST',managementState:'NORMAL',managementClosed:b.ts};
  const d=reportPlan({market:'BTCUSD',rows,frame:'5m',nowMs:at+30000,previous:plan,signal:{action:'WAIT'},signalOnly:true});
  if(d.action===action&&d.closed===at)return plan;
 }
 return null;
}
for(const action of ['SELL','SL','TARGET','EXIT']){
 let chosen;
 for(const time of times){
  if(used.has(time))continue;
  const at=stamp(time),now=at+30000,initial=await base(time);
  const original=initial.monitor,other=standaloneReports629(original,'BTCUSD',settings,now);
  if(!other.some(x=>x.frame!=='5m'))continue;
  let v=initial,simulated=false;
  if(action!=='SELL'){
   const rows=original.charts?.find(c=>c.pageNumber===1)?.panels?.find(p=>p.tf==='5m')?.candles??[];
   const plan=simulate(action,rows,at);
   if(!plan)continue;
   v=await combinedPreview({...options(at),previousPlan:plan});simulated=true;
  }
  const monitor=v.monitor,primary=freshEntry(monitor,now),others=standaloneReports629(monitor,'BTCUSD',settings,now);
  if(primary?.action!==action||!others.some(x=>x.frame!=='5m'))continue;
  const claims=[{primary:true,report:monitor.report,frame:primary.frame,close:primary.closed},...others.map(report=>({report,frame:report.frame,close:report.eventClose}))];
  const combined=combinedReport629({market:'BTCUSD',claims,prefs:settings,monitor});
  const msg=combined?.messages?.[0]??'',chart=combined?.charts?.[0],frames=[...new Set(claims.map(x=>x.frame))];
  if(combined?.messages?.length!==1||combined?.charts?.length!==1||chart?.pageNumber!==1||chart.panels?.length!==10||!chart.panels.every(p=>p.missing||p.closedAt<=chart.eventSnapshotClose)||!['T1:','T2:','T3:','Entry:','SL:','Target:','ALL TIMEFRAMES'].every(x=>msg.includes(x))||msg.includes('Additional chart detail omitted.'))continue;
  if(action!=='SELL'&&!msg.includes('Exit candle close:'))continue;
  chosen={v,monitor,primary,now,frames,simulated};used.add(time);break;
 }
 if(chosen){prepared.push({action,...chosen});console.log('629_LIFECYCLE_READY '+JSON.stringify({action,frames:chosen.frames,simulated:chosen.simulated}));}
 else{missing.push(action);console.log('629_LIFECYCLE_MISSING '+JSON.stringify({action}));}
}
check(prepared.length>0,'NO_VALID_FIXTURES');
for(const item of prepared){
 const {action,v,monitor,primary,now,frames,simulated}=item;
 current=action;
 const snapshot=sharedAlertSnapshot(v,now),claimed=new Set(),finished=new Map();
 const ledger={claim:async e=>{if(claimed.has(e.id))return false;claimed.add(e.id);return true;},finish:async(e,ok)=>finished.set(e.id,ok)};
 let deliveries=0;
 const deliver=async args=>{
  deliveries++;
  const report=args.monitor.report,frame=report.charts[0];
  check(report.messages.length===1&&report.charts.length===1&&frame.panels.length===10,'INVALID_COMBINED');
  const image=await workerChartPng({...frame,historicalTest:true});
  const view=new DataView(image.buffer,image.byteOffset,image.byteLength);
  const text='RESEARCH TEST — NOT A LIVE SIGNAL\n'+(simulated?'SIMULATED HISTORICAL '+action:'HISTORICAL '+action)+' — COMBINED VERIFICATION\n'+report.messages[0].split('\n').slice(1).join('\n');
  const caption=(simulated?'SIMULATED HISTORICAL ':'HISTORICAL ')+action+' • NOT A LIVE SIGNAL\n'+frame.caption;
  check(text.length<=4096&&caption.length<=970,'TEST_SIZE');
  console.log('629_LIFECYCLE_RENDER '+JSON.stringify({action,width:view.getUint32(16),height:view.getUint32(20),groups:claimed.size,frames}));
  return coordinateDelivery({...args,automatic:false,monitor:{...args.monitor,report:{...report,messages:[text],charts:[{...frame,historicalTest:true,caption}]}}});
 };
 const args={monitor,snapshot,prefs:settings,settings:{account:'ASSTRADES',mode:'GITHUB_ACTIVE',tf:'5m',researchOnly:true,autoOrders:false,liveDelivery:false},transport:{botToken:TELEGRAM_BOT_TOKEN,chatId:TELEGRAM_CHAT_ID,fetchFn:safeFetch,renderChart:workerChartPng},ledger,channels:{telegram:true,mobile:false},provider:'GITHUB',deliver,primary,clock:()=>now};
 try{
  const result=await deliverCombined629(args);
  check(result.sent&&claimed.size>=2&&finished.size===claimed.size&&[...finished.values()].every(Boolean),'DELIVERY_UNCONFIRMED');
  check(!(await deliverCombined629(args)).sent&&deliveries===1,'DUPLICATE');
  const a=accepted.filter(x=>x.current===action);
  check(a.filter(x=>x.method==='sendMessage').length===1&&a.filter(x=>x.method==='sendPhoto').length===1,'RECEIPTS');
  confirmedActions.push(action);
  console.log('629_LIFECYCLE_CONFIRMED '+JSON.stringify({action,textCount:1,photoCount:1,frames,duplicateSuppressed:true,autoOrders:false}));
 }catch(e){
  console.log('629_LIFECYCLE_UNCONFIRMED '+JSON.stringify({action,accepted:accepted.filter(x=>x.current===action).map(x=>x.method),reason:e.message}));
  // Do not retry uncertain writes. Stop subsequent sends if one fails.
  break;
 }
}
console.log('629_LIFECYCLE_RESULTS '+JSON.stringify({confirmedActions,missing}));
check(confirmedActions.length===4,'INCOMPLETE_UAT');
