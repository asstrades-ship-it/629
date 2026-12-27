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
check(GITHUB_REPOSITORY==='asstrades-ship-it/629'&&GITHUB_REF==='refs/heads/629-lifecycle-symbol-restore-2026-12-27'&&GITHUB_RUN_ATTEMPT==='1','GUARD');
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
 try{r=await fetch(input,init);}catch(e){console.log('629_TELEGRAM_DIAG '+JSON.stringify({current,method,reason:['AbortError','TimeoutError'].includes(e?.name)?'TIMEOUT':'NETWORK_FAILURE'}));throw Error('TELEGRAM_NETWORK_FAILURE');}
 let body;try{body=await r.clone().json();}catch{}
 const desc=String(body?.description??'').toLowerCase();
 const reason=body?.ok===true?'ACCEPTED':[/photo_invalid_dimensions|photo dimensions|image dimensions/,'DIMENSIONS',/file is too big|file too large|entity too large/,'FILE_SIZE',/caption is too long|caption too long/,'CAPTION_LENGTH',/wrong file identifier|wrong type of the web page content|wrong type of file/,'FILE_TYPE',/failed to get http url content|wrong http url/,'URL_CONTENT',/not enough rights|forbidden|bot was blocked/,'PERMISSION',/too many requests|retry after/,'RATE_LIMIT',/image_process_failed|image process|failed to process/,'IMAGE_PROCESSING',/there is no photo|photo is empty|no photo/,'MISSING_PHOTO'].reduce((acc,x,i,a)=>i%2===0&&acc==='TELEGRAM_REJECTED'&&x.test(desc)?a[i+1]:acc,'TELEGRAM_REJECTED');
 if(['sendMessage','sendPhoto'].includes(method)&&confirmed(body?.result,method==='sendPhoto'))accepted.push({current,method});
 console.log('629_TELEGRAM_DIAG '+JSON.stringify({current,method,status:r.status,errorCode:Number.isFinite(body?.error_code)?body.error_code:null,reason,photoReceipt:method==='sendPhoto'?confirmed(body?.result,true):undefined}));
 return r;
};


const prepared=[],missing=[];
const anchor=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:Date.parse('2026-12-25T18:50:30+05:30'),monitorOptions:settings,lastCloses:{},eventTimeCharts:true});
const panels=anchor.monitor?.charts?.find(x=>x.pageNumber===1)?.panels;
const rows=panels?.find(x=>x.tf==='5m')?.candles;
check(rows?.length>=25,'HISTORY_UNAVAILABLE');
const span=RESOLUTION_MS['5m'],rr=settings.rr;
check([3,5].includes(rr),'UNSUPPORTED_RR');
function fixture(side,entry,risk,closed){const sign=side==='BUY'?1:-1;return {market:'BTCUSD',side,entry,risk,stop:entry-sign*risk,target:entry+sign*risk*rr,frame:'5m',closed,rr,signalOnly:true,reason:'SIMULATED_LIFECYCLE_TEST',managementState:'NORMAL',managementClosed:closed};}
async function prepare(action,report,at,terminal,m){
 if(report?.messages?.length!==1||report.charts?.length!==1||report.charts[0].pageNumber!==1)return false;
 const frame=report.charts[0];
 if(frame.eventSnapshotClose!==at||frame.panels?.length!==10||!frame.panels.every(p=>p.missing===true||(p.closedAt<=at&&p.candles.every(c=>c.ts+RESOLUTION_MS[p.tf]<=at))))return false;
 const original=report.messages[0];
 const text='RESEARCH TEST — NOT A LIVE SIGNAL\n'+(action.startsWith('ALIGNMENT')?'HISTORICAL CLOSED-CANDLE ':'SIMULATED HISTORICAL ')+action+' — 629 event-only verification\n'+original.replace(/^AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n/,'');
 if(text.length>4096)return false;
 const caption=((action.startsWith('ALIGNMENT')?'HISTORICAL ':'SIMULATED HISTORICAL ')+action+' • NOT A LIVE SIGNAL\n'+String(frame.caption??'')).slice(0,970);
 const image=await workerChartPng({...frame,historicalTest:true,caption});
 const v=new DataView(image.buffer,image.byteOffset,image.byteLength);
 check(image.length>0&&image.length<10_000_000&&v.getUint32(16)+v.getUint32(20)<=10000,'IMAGE_LIMIT');
 console.log('629_EVENT_READY '+JSON.stringify({action,closed:at,width:v.getUint32(16),height:v.getUint32(20),autoOrders:false}));
 prepared.push({action,text,frame:{...frame,historicalTest:true,caption},entryDelivery:terminal&&lifecycleDeliveryRetry629(m)});
 return true;
}
for(const n of [1,2,3]){
 const action='TARGET '+n,candidates=[];
 // Prefer distinct first-hit candles with earlier milestones already passed.
 for(let i=rows.length-1;i>=14;i--)for(let j=i;j>=Math.max(12,i-5);j--)for(const side of ['BUY','SELL']){
  const sign=side==='BUY'?1:-1,entry=rows[j-1].close,at=rows[i].ts+span;
  const active=rows.slice(j,i+1),earlier=active.slice(0,-1);
  const favorable=c=>sign>0?c.high-entry:entry-c.low;
  const adverse=c=>sign>0?entry-c.low:c.high-entry;
  const past=Math.max(0,...earlier.map(favorable)),exc=favorable(active.at(-1)),bad=Math.max(0,...active.map(adverse));
  if(!(exc>past&&exc>1))continue;
  const lo=Math.max(0.5,bad+0.01,past/n+0.01,n<3?exc/(n+1)+0.01:0);
  const hi=Math.min(exc/n-0.01,n>1&&j<i?past/(n-1):Infinity);
  if(!(hi>lo))continue;
  const plan=fixture(side,entry,(lo+hi)/2,rows[j].ts);
  plan.managementClosed=rows[i].ts;
  const prior={...plan};
  const predicted=reportPlan({market:'BTCUSD',rows:rows.slice(0,i+1),frame:'5m',nowMs:at+30000,previous:prior,signal:{action:'WAIT'},signalOnly:true});
  if(!['WAIT','TARGET'].includes(predicted.action))continue;
  const ev=activeTargetEvents629({decision:predicted,previous:prior,rows:rows.slice(0,i+1),settings,nowMs:at+30000});
  if(!ev.some(e=>e.message.startsWith('TARGET '+n+' REACHED')))continue;
  candidates.push({plan:prior,at,distinct:ev.length===1});
 }
 candidates.sort((a,b)=>Number(b.distinct)-Number(a.distinct));
 let done=false;
 for(const f of candidates.slice(0,5)){
  const v=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:f.at+30000,monitorOptions:settings,lastCloses:{'5m':f.at-span},previousPlan:f.plan,eventTimeCharts:true});
  const m=v.monitor,d=m?.decision,terminal=d?.action==='TARGET';
  check(v.snapshot?.autoOrders===false&&v.liveDelivery===false,'UNSAFE_PREVIEW');
  const report=terminal?m.report:m?.eventReports?.find(r=>r.frame==='5m'&&r.eventClose===f.at&&(r.actions??[r.action]).includes('TARGET_'+n));
  if(!report?.messages?.[0]?.includes('TARGET '+n+' REACHED'))continue;
  if(await prepare(action,report,f.at,terminal,m)){done=true;break;}
 }
 if(!done){missing.push(action);console.log('629_EVENT_NOT_PREPARED '+JSON.stringify({action}));}
}
// New historical EXIT fixture; previous partially accepted HB is never replayed.
const wma=i=>rows.slice(i-11,i+1).reduce((sum,c,j)=>sum+c.close*(j+1),0)/78;
let exits=[];
for(let i=12;i<rows.length;i++){
 const p=rows[i-1],b=rows[i],entry=p.close,at=b.ts+span;
 const side=p.close>=wma(i-1)&&b.close<wma(i)?'BUY':p.close<=wma(i-1)&&b.close>wma(i)?'SELL':null;
 if(side)exits.push({plan:fixture(side,entry,entry/(rr+2),b.ts),at});
}
let exitDone=false;
for(const f of exits.slice(-4,-1).reverse()){
 const v=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:f.at+30000,monitorOptions:settings,lastCloses:{'5m':f.plan.closed},previousPlan:f.plan,eventTimeCharts:true});
 const m=v.monitor,d=m?.decision;
 if(d?.action!=='EXIT'||d.closed!==f.at||!m.report?.messages?.[0]?.includes('Exit candle close:'))continue;
 if(await prepare('EXIT',m.report,f.at,true,m)){exitDone=true;break;}
}
if(!exitDone){missing.push('EXIT');console.log('629_EVENT_NOT_PREPARED {"action":"EXIT"}');}
// Actual historical complete-alignment events only, never fabricate candles.
for(const [frame,side] of [['1m','LONG'],['3m','SHORT']]){
 const action='ALIGNMENT '+frame+' '+side;let done=false;
 const p=panels.find(x=>x.tf===frame),step=RESOLUTION_MS[frame];
 const candles=p?.candles??[],overlays=p?.overlays??{};
 const candidates=[];
 for(let i=1;i<candles.length;i++){
  const at=candles[i].ts+step;
  const event=fastAlignmentEvent629({frame,rows:candles,overlays,indicators:settings.indicators,index:i,span:step,nowMs:at+30000});
  if(event?.message.startsWith('EMA200 ALIGNMENT '+side))candidates.push(at);
 }
 for(const at of candidates.slice(-3).reverse()){
  const v=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:at+30000,monitorOptions:settings,lastCloses:{[frame]:at-step},eventTimeCharts:true});
  const m=v.monitor,report=m.eventReports.find(r=>r.frame===frame&&r.eventClose===at&&r.messages?.[0]?.includes('EMA200 ALIGNMENT '+side));
  if(await prepare(action,report,at,false,m)){done=true;break;}
 }
 if(!done){missing.push(action);console.log('629_EVENT_NOT_PREPARED '+JSON.stringify({action}));}
}
check(prepared.length>0,'NO_VALID_TEST_FIXTURES');
for(const p of prepared){
 current=p.action;
 const sender=createDeliverySenders({botToken:TELEGRAM_BOT_TOKEN,chatId:TELEGRAM_CHAT_ID,fetchFn:safeFetch,renderChart:workerChartPng,charts:[p.frame],testMode:true,entryDelivery:p.entryDelivery}).telegram;
 const receipts=[];
 try{await sender({channel:'telegram',id:'ASSTRADES-V10:BTCUSD:UAT:EVENT_ONLY:'+p.action,messages:[p.text],receipts});}
 catch(e){console.log('629_EVENT_FAILURE '+JSON.stringify({action:p.action,diagnostic:e.telegramDiagnostic??null,confirmed:accepted.filter(a=>a.current===p.action)}));throw Error('TEST_DELIVERY_FAILED_'+p.action);}
 const a=accepted.filter(x=>x.current===p.action);
 check(a.filter(x=>x.method==='sendMessage').length===1&&a.filter(x=>x.method==='sendPhoto').length===1&&receipts.length===1,'TEST_RECEIPT_COUNT_'+p.action);
 console.log('629_EVENT_CONFIRMED '+JSON.stringify({action:p.action,photoCount:1,textCount:1,autoOrders:false}));
}
console.log('629_UAT_MISSING '+JSON.stringify(missing));
