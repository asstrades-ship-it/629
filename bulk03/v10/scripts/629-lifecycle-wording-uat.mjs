import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {confirmed} from '../src/github/telegramClient.mjs';
import {createDeliverySenders} from '../src/github/deliverySenders.mjs';
import {lifecycleDeliveryRetry629} from '../src/github/deliveryCoordinator.mjs';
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

check(settings.directionAlerts===true&&settings.alerts?.includes('status'),'STATUS_CONTROL_DISABLED');
// Use real closed historical market candles; position fixtures are explicitly simulated.
const anchor=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:Date.parse('2026-12-25T18:50:30+05:30'),monitorOptions:settings,lastCloses:{},eventTimeCharts:true});
const rows=anchor.monitor?.charts?.find(x=>x.pageNumber===1)?.panels?.find(x=>x.tf==='5m')?.candles;
check(rows?.length>=20,'HISTORY_UNAVAILABLE');
const span=RESOLUTION_MS['5m'];
const wma=i=>rows.slice(i-11,i+1).reduce((sum,c,j)=>sum+c.close*(j+1),0)/78;
const candidates={HB:[],HS:[],EXIT:[]};
for(let i=12;i<rows.length;i++){
 const p=rows[i-1],b=rows[i],entry=p.close,start=p.ts+span,close=b.ts+span;
 if(b.ts!==start)continue;
 const plan=side=>({market:'BTCUSD',side,entry,stop:side==='BUY'?entry/2:entry*2,target:side==='BUY'?entry*2:entry/2,frame:'5m',closed:start,rr:3,signalOnly:true,reason:'SIMULATED_LIFECYCLE_TEST',managementState:'NORMAL',managementClosed:start});
 if(p.close>=wma(i-1)&&b.close>wma(i))candidates.HB.push({plan:plan('BUY'),close});
 if(p.close<=wma(i-1)&&b.close<wma(i))candidates.HS.push({plan:plan('SELL'),close});
 if(p.close>=wma(i-1)&&b.close<wma(i))candidates.EXIT.push({plan:plan('BUY'),close});
 if(p.close<=wma(i-1)&&b.close>wma(i))candidates.EXIT.push({plan:plan('SELL'),close});
}
const prepared=[];
// HB already accepted in the first run; never replay it.
for(const action of ['HS','EXIT']){
 const expected=action==='HB'?'HOLD_BUY':action==='HS'?'HOLD_SELL':'EXIT';
 let chosen;
 for(const fixture of candidates[action].slice(-3).reverse()){
  const at=fixture.close;
  const preview=await combinedPreview({market:'BTCUSD',tf:'5m',nowMs:at+30000,monitorOptions:settings,lastCloses:{'5m':fixture.plan.closed},previousPlan:fixture.plan,eventTimeCharts:true});
  const m=preview.monitor,d=m?.decision;
  check(preview.snapshot?.autoOrders===false&&preview.liveDelivery===false,'UNSAFE_PREVIEW');
  const terminal=action==='EXIT';
  const report=terminal?m?.report:m?.eventReports?.find(r=>r.frame==='5m'&&r.eventClose===at&&(r.actions??[r.action]).includes(expected));
  if(terminal?!(d?.action==='EXIT'&&d.closed===at&&d.completedPlan?.closed===fixture.plan.closed):!(d?.action==='WAIT'&&d.plan?.side===fixture.plan.side&&d.plan?.managementClosed===at))continue;
  if(report?.messages?.length!==1||report.charts?.length!==1||report.charts[0].pageNumber!==1)continue;
  const frame=report.charts[0];
  if(frame.eventSnapshotClose!==at||frame.panels?.length!==10||!frame.panels.every(p=>p.missing===true||(p.closedAt<=at&&p.candles.every(c=>c.ts+RESOLUTION_MS[p.tf]<=at))))continue;
  const panel=frame.panels.find(p=>p.tf==='5m');
  if(panel?.signal!==(terminal?'EXIT':'HOLD')||(!terminal&&panel.holdSide!==fixture.plan.side))continue;
  const original=report.messages[0];
  if(terminal?!['Entry candle close:','Exit candle close:','Trade status:'].every(x=>original.includes(x)):!['POSITION '+action,'Original '+fixture.plan.side+' candle close:','NOT A NEW ENTRY'].every(x=>original.includes(x)))continue;
  const text='RESEARCH TEST — NOT A LIVE SIGNAL\nSIMULATED HISTORICAL '+action+' — 629 lifecycle verification\n'+original.replace(/^AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n/,'');
  if(text.length>4096)continue;
  const caption=('SIMULATED HISTORICAL '+action+' • NOT A LIVE SIGNAL\n'+String(frame.caption??'')).slice(0,970);
  const image=await workerChartPng({...frame,historicalTest:true,caption});
  const v=new DataView(image.buffer,image.byteOffset,image.byteLength);
  check(image.length>0&&image.length<10_000_000&&v.getUint32(16)+v.getUint32(20)<=10000,'IMAGE_LIMIT');
  console.log('629_UAT_READY '+JSON.stringify({action,closed:at,entryClosed:fixture.plan.closed,width:v.getUint32(16),height:v.getUint32(20),simulated:true,autoOrders:false}));
  chosen={action,text,frame:{...frame,historicalTest:true,caption},entryDelivery:terminal&&lifecycleDeliveryRetry629(m)};
  break;
 }
 check(chosen,'FIXTURE_OR_EVENT_CHART_UNAVAILABLE_'+action);
 prepared.push(chosen);
}
for(const p of prepared){
 current=p.action;
 const sender=createDeliverySenders({botToken:TELEGRAM_BOT_TOKEN,chatId:TELEGRAM_CHAT_ID,fetchFn:safeFetch,renderChart:workerChartPng,charts:[p.frame],testMode:true,entryDelivery:p.entryDelivery}).telegram;
 const receipts=[];
 try{await sender({channel:'telegram',id:'ASSTRADES-V10:BTCUSD:UAT:LIFECYCLE:'+p.action,messages:[p.text],receipts});}
 catch(e){console.log('629_UAT_FAILURE '+JSON.stringify({action:p.action,diagnostic:e.telegramDiagnostic??null,confirmed:accepted.filter(a=>a.current===p.action)}));throw Error('TEST_DELIVERY_FAILED_'+p.action);}
 const a=accepted.filter(x=>x.current===p.action);
 check(a.filter(x=>x.method==='sendMessage').length===1&&a.filter(x=>x.method==='sendPhoto').length===1&&receipts.length===1,'TEST_RECEIPT_COUNT_'+p.action);
 console.log('629_UAT_CONFIRMED '+JSON.stringify({action:p.action,photoCount:1,textCount:1,simulated:true,autoOrders:false}));
}
