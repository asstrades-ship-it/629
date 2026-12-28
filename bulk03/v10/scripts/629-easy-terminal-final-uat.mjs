import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {confirmed} from '../src/github/telegramClient.mjs';
import {deliverCombined629,combinedReport629} from '../src/github/combinedDelivery629.mjs';
import {freshEntry} from '../src/github/hybridScheduler.mjs';
import {standaloneReports629} from '../src/github/standaloneDelivery629.mjs';
import {coordinateDelivery} from '../src/github/deliveryCoordinator.mjs';
import {sharedAlertSnapshot} from '../src/github/sharedAlertSnapshot.mjs';
import {chartEntryReason629} from '../src/github/chartStatus629.mjs';
const {CONTROL_TOKEN,TELEGRAM_BOT_TOKEN,TELEGRAM_CHAT_ID,GITHUB_REPOSITORY,GITHUB_REF,GITHUB_RUN_ATTEMPT}=process.env;
const check=(ok,name)=>{if(!ok)throw Error(name);};
check(GITHUB_REPOSITORY==='asstrades-ship-it/629'&&GITHUB_REF==='refs/heads/629-easy-alert-final-2026-12-28'&&GITHUB_RUN_ATTEMPT==='1','GUARD');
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
check(JSON.stringify(enabledPages)==='[1]','IMAGE_1_ONLY_REQUIRED');
let current='PREFLIGHT',label='',injectPhotoReject=false,injected=0;
const accepted=[];
const safeFetch=async(input,init)=>{
 const u=new URL(input);
 check(u.protocol==='https:'&&u.hostname==='api.telegram.org','UNEXPECTED_TELEGRAM_URL');
 const method=u.pathname.split('/').at(-1);
 if(method==='sendMessage'||method==='sendPhoto'){
  // Production sender validation has already succeeded. Label only the
  // outbound TEST payload; never alter actual alert classification.
  if(method==='sendMessage'){
   const body=JSON.parse(init.body);
   check(/^SIGNAL ALERT|^TRADE MANAGEMENT ALERT|^MARKET UPDATE/.test(body.text),'PRODUCTION_HEADING_INVALID');
   body.text='TEST ALERT — NOT A LIVE SIGNAL\n'+label+'\n'+body.text;
   init={...init,body:JSON.stringify(body)};
  }else{
   const form=init.body;
   check(form instanceof FormData,'PHOTO_PAYLOAD_INVALID');
   if(!String(form.get('caption')).startsWith('TEST • NOT A LIVE SIGNAL'))form.set('caption',('TEST • NOT A LIVE SIGNAL • '+label+'\n'+form.get('caption')).slice(0,1024));
   if(injectPhotoReject){
    injectPhotoReject=false;injected++;
    console.log('629_TEST_INJECTED_EXPLICIT_429 '+current);
    return Response.json({ok:false,error_code:429,parameters:{retry_after:1}},{status:429});
   }
  }
  const visible=method==='sendMessage'?JSON.parse(init.body).text:init.body.get('caption');
  if(method==='sendMessage')
   console.log('629_ACTUAL_TEST_TEXT '+JSON.stringify({current,text:visible}));

  check(/^TEST\b/.test(visible)&&visible.includes('NOT A LIVE SIGNAL'),'VISIBLE_TEST_LABEL_INVALID');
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

const stamp=(day,time)=>Date.parse(day+'T'+time+':00+05:30');
const opts=(at,previousPlan)=>({market:'BTCUSD',tf:'5m',nowMs:at+30000,monitorOptions:settings,lastCloses:{'5m':at-300000,'1m':at-300000,'3m':at-300000},...(previousPlan?{previousPlan}:{}),eventTimeCharts:true});
const pack=async(at,previousPlan)=>{
 const now=at+30000,v=await combinedPreview(opts(at,previousPlan)),monitor=v.monitor;
 check(v.snapshot?.autoOrders===false&&v.liveDelivery===false,'UNSAFE_PREVIEW');
 return {v,monitor,primary:freshEntry(monitor,now),now,at};
};

const sell=await pack(stamp('2026-12-28','12:10'));

check(
 sell.primary?.action==='SELL'&&
 sell.monitor.decision.plan.entry===48289.5,
 'HISTORICAL_SELL_NOT_REPRODUCED'
);

const stopped=await pack(
 stamp('2026-12-28','12:30'),
 sell.monitor.decision.plan
);

check(
 stopped.primary?.action==='SL'&&
 stopped.monitor.decision.completedPlan.closed===sell.monitor.decision.plan.closed&&
 stopped.monitor.decision.price.toFixed(2)==='48404.54',
 'HISTORICAL_STOP_NOT_REPRODUCED'
);

const anchor=await pack(stamp('2026-12-25','19:25'));

const rows=anchor.monitor.report.charts
 .find(c=>c.pageNumber===1)?.panels
 .find(p=>p.tf==='5m')?.candles;

check(rows?.length>=20,'MISSING_HISTORY');

const span=300000;
const fixtures={};

const wma=i=>rows.slice(i-11,i+1)
 .reduce((sum,c,j)=>sum+c.close*(j+1),0)/78;

for(let i=12;i<rows.length;i++){
 const p=rows[i-1],b=rows[i];

 if(b.ts!==p.ts+span)continue;

 const entry=p.close,start=b.ts;

 const plan=(side,risk)=>{
  const sign=side==='BUY'?1:-1;
  return {
   market:'BTCUSD',side,entry,risk,
   stop:entry-sign*risk,
   target:entry+sign*3*risk,
   frame:'5m',closed:start,rr:3,
   signalOnly:true,
   reason:'SIMULATED_LIFECYCLE_TEST',
   managementState:'NORMAL',
   managementClosed:start
  };
 };

 for(const side of ['BUY','SELL']){
  const adverse=side==='BUY'?
   Math.max(0,entry-b.low):Math.max(0,b.high-entry);

  const favorable=side==='BUY'?
   b.high-entry:entry-b.low;

  if(favorable/3>Math.max(1,adverse)+0.01){
   const risk=(favorable/3+Math.max(1,adverse))/2;
   fixtures.TARGET={plan:plan(side,risk),close:b.ts+span};
  }
 }

 const exitSide=
  p.close>=wma(i-1)&&b.close<wma(i)?'BUY':
  p.close<=wma(i-1)&&b.close>wma(i)?'SELL':null;

 if(exitSide){
  const risk=Math.max(
   1,Math.abs(b.high-entry),Math.abs(b.low-entry)
  )+10;

  fixtures.EXIT={
   plan:plan(exitSide,risk),close:b.ts+span
  };
 }
}

const cases=[{
 ...stopped,
 kind:'SL',
 provider:'CLOUD',
 simulated:false,
 label:'HISTORICAL STOP LOSS — SELL CLOSED'
}];

for(const action of ['EXIT','TARGET']){
 const f=fixtures[action];
 check(f,'MISSING_FIXTURE_'+action);

 const item=await pack(f.close,f.plan);

 check(
  item.primary?.action===action&&
  item.monitor.decision.completedPlan.closed===f.plan.closed,
  'TERMINAL_REPLAY_MISMATCH_'+action
 );

 cases.push({
  ...item,
  kind:action,
  provider:'GITHUB',
  simulated:true,
  label:'SIMULATED HISTORICAL '+action+' — CLOSED CYCLE TEST'
 });
}

for(const c of cases){
 const {monitor,primary,now,kind}=c;const others=standaloneReports629(monitor,'BTCUSD',settings,now);
 const claims=[...(primary?[{primary:true,report:monitor.report,frame:primary.frame,close:primary.closed}]:[]),...others.map(report=>({report,frame:report.frame,close:report.eventClose}))];
 const combined=combinedReport629({market:'BTCUSD',claims,prefs:settings,monitor});
 const chart=combined?.charts?.find(c=>c.pageNumber===1),msg=combined?.messages?.[0]??'';
 check(combined?.messages?.length===1&&msg.length<=1800&&chart?.panels?.length===10&&chart.panels.every(p=>p.missing||p.closedAt<=chart.eventSnapshotClose),'COMPACT_OR_CHART_INVALID_'+kind);
 check(JSON.stringify(combined.charts.map(c=>c.pageNumber))===JSON.stringify(enabledPages),'IMAGE_CONTROLS_MISMATCH');
 check(msg.includes('ALL TIMEFRAMES')&&!msg.includes('Additional chart detail omitted.'),'TRUNCATED_FORMAT');

 check(msg.includes('CYCLE CLOSED')&&
  msg.includes('NO NEW ENTRY')&&
  msg.includes('Closed: '),'CLOSED_FORMAT_'+kind);

 if(kind==='SL')
  check(
   msg.includes('STOP LOSS')&&
   msg.includes('Original SELL: 48289.50')&&
   /T1: 48174\.46 \| HIT @/.test(msg),
   'STOP_TARGET_HISTORY'
  );

 if(kind==='EXIT')
  check(msg.includes('EXIT level:'),'EXIT_FORMAT');

 if(kind==='TARGET')
  check(/T3: [0-9.]+ \(FINAL\) \| HIT @/.test(msg),
   'FINAL_TARGET_FORMAT');

 for(const panel of chart.panels.filter(p=>!p.missing)){
  for(const [key,overlay] of Object.entries(panel.overlays??{})){
   if(settings.colors?.[key])check(overlay.color===settings.colors[key],'MA_COLOUR_MISMATCH');
   if(settings.styles?.[key])check(overlay.style===settings.styles[key],'MA_STYLE_MISMATCH');
   if(settings.widths?.[key])check(overlay.width===Math.min(5,settings.widths[key]),'MA_WIDTH_MISMATCH');
  }
 }
 console.log('629_COMPACT_READY '+JSON.stringify({kind,length:msg.length,pages:enabledPages,source:c.simulated===true?'SIMULATED_PRESENTATION_FIXTURE':'HISTORICAL_REPLAY',snapshot:c.at}));
}

// Only send when all three validation scenarios passed. No production ledger writes.
for(const c of cases){
 const {v,monitor,primary,now,kind,provider}=c;current=kind;label=c.label;injectPhotoReject=kind==='SL';
 const snapshot=sharedAlertSnapshot(v,now),claimed=new Set(),finished=new Map();
 const ledger={claim:async e=>{if(claimed.has(e.id))return false;claimed.add(e.id);return true;},finish:async(e,ok)=>finished.set(e.id,ok)};
 let deliveries=0;
 const deliver=async args=>{
  deliveries++;
  const report=args.monitor.report;check(report.messages.length===1&&report.charts.length===enabledPages.length,'INVALID_COMBINED');
  const frame=report.charts.find(c=>c.pageNumber===1),image=await workerChartPng({...frame,historicalTest:true});
  const view=new DataView(image.buffer,image.byteOffset,image.byteLength);
  check(view.getUint32(16)===2160&&view.getUint32(20)===4050,'HD_SIZE');
  console.log('629_HD_RENDER '+JSON.stringify({kind,width:2160,height:4050,pages:enabledPages,groups:claimed.size,provider}));
  return coordinateDelivery({...args,automatic:true});
 };
 const args={monitor,snapshot,prefs:settings,settings:{account:'ASSTRADES',mode:provider+'_ACTIVE',tf:'5m',researchOnly:true,autoOrders:false,liveDelivery:false},transport:{botToken:TELEGRAM_BOT_TOKEN,chatId:TELEGRAM_CHAT_ID,fetchFn:safeFetch,renderChart:workerChartPng},ledger,channels:{telegram:true,mobile:false},provider,deliver,primary,clock:()=>now};
 const result=await deliverCombined629(args);
 check(result.results.some(r=>r.status==='SENT'&&r.telegramParts?.text.every(p=>p.status==='SENT')&&r.telegramParts?.images.every(p=>p.status==='SENT')),'PART_RECEIPTS');
 check(result.sent&&finished.size===claimed.size&&[...finished.values()].every(Boolean),'DELIVERY_UNCONFIRMED_'+kind);
 check(!(await deliverCombined629(args)).sent&&deliveries===1,'DUPLICATE');
 const a=accepted.filter(x=>x.current===kind);
 check(a.filter(x=>x.method==='sendMessage').length===1&&a.filter(x=>x.method==='sendPhoto').length===enabledPages.length,'RECEIPTS');
 console.log('629_COMPACT_UAT_CONFIRMED '+JSON.stringify({kind,textCount:1,photoCount:enabledPages.length,duplicateSuppressed:true,autoOrders:false,simulated:c.simulated===true,provider,snapshot:c.at,photoRetryInjected:kind==='SL'}));
}

check(injected===1,'PHOTO_RETRY_NOT_EXERCISED');
