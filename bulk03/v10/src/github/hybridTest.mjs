import {singleTelegramReport629} from './telegramText629.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {MARKETS} from '../core/constants.mjs';
import {combinedPreview} from './combinedPreview.mjs';
import {workerChartPng} from './workerChartPng.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {createDeliverySenders} from './deliverySenders.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';

const base='https://629.asstrades.workers.dev/background/';
export async function runHybridTest(env,{fetchFn=fetch,previewFn=combinedPreview,transportFactory=cloudTransport,senderFactory=createDeliverySenders,clock=Date.now}={}){
 const token=env.CONTROL_TOKEN,run=env.GITHUB_RUN_ID;
 if(env.ALLOW_629_HYBRID!=='true'||env.APPROVED_TEST!=='true'||env.GITHUB_RUN_ATTEMPT!=='1'||!/^\d{1,20}$/.test(run??'')||typeof token!=='string'||token.length<32)throw Error('TEST_NOT_APPROVED');
 async function call(path,body){
  const r=await fetchFn(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('CONTROL_HTTP_'+r.status);
  const d=await r.json();if(d.ok!==true)throw Error('CONTROL_REJECTED');return d;
 }
 const safe=x=>x?.account==='ASSTRADES'&&x.mode==='GITHUB_ACTIVE'&&x.autoOrders===false&&x.researchOnly===true&&x.liveDelivery===false&&['5m','15m'].includes(x.tf);
 const ready=await call('hybrid');
 if(ready.ready!==true||!safe(ready.settings))throw Error('HYBRID_NOT_READY');
 const {settings:initial,claimed}=await call('hybrid',{testRun:run});
 if(!claimed||!safe(initial))throw Error('TEST_ALREADY_CLAIMED_OR_STOPPED');
 const prefs=await call('monitor');
 if(prefs.telegram!==true)throw Error('TELEGRAM_DISABLED');
 const market=MARKETS.find(m=>prefs.settings?.markets?.includes(m));
 if(!market)throw Error('NO_ENABLED_MARKET');
 const nowMs=clock();
 const preview=await previewFn({market,tf:initial.tf,nowMs,fetchFn,monitorOptions:prefs.settings,lastCloses:{},manualStatus:true});
 if(preview.liveDelivery!==false||preview.snapshot?.account!=='ASSTRADES'||preview.snapshot.autoOrders!==false||preview.snapshot.market!==market)throw Error('UNSAFE_PREVIEW');
 const latest=await call('monitor'),{settings}=await call('settings');
 if(!safe(settings)||settings.tf!==initial.tf||latest.telegram!==true||JSON.stringify(prefs.settings)!==JSON.stringify(latest.settings))throw Error('SETTINGS_CHANGED');
 const charts=(preview.monitor?.charts??[]).filter(c=>[1,2,3].includes(c.pageNumber)&&c.market===market&&enabledAlertPhoto(c,latest.settings));
 const wanted=[['charts',1],['hdChart',2],['darkChart',3]].filter(([key])=>latest.settings[key]===true).map(([,n])=>n);
 if(wanted.some(n=>!charts.some(c=>c.pageNumber===n)))throw Error('TEST_IMAGE_UNAVAILABLE');
 const transport=await transportFactory(env,{telegram:true,mobile:false},{fetchFn});
 const sender=senderFactory({...transport,charts,testMode:true,renderChart:workerChartPng}).telegram;
 if(!sender)throw Error('TELEGRAM_NOT_CONFIGURED');
 const receipts=[];
 const d=preview.monitor?.decision;
 const c=preview.snapshot?.candle;
 const closed=d?.closed??d?.plan?.closed??(Number.isFinite(c?.ts)?c.ts+RESOLUTION_MS[initial.tf]:null);
 const compactReport=(preview.monitor?.report?.messages??[]).map(m=>String(m).split('\n').slice(1).join('\n')).join('\n');
 const body=['629 ASSTRADES PRO • '+market+' • HD delivery verification only','Auto orders OFF. No entry recommendation.',
  ...(compactReport?[compactReport]:[initial.tf+' • '+(d?.action??'WAIT'),...(Number.isFinite(closed)?['Candle close: '+formatIstTimestamp(closed)]:[]),...(Number.isFinite(c?.close)?['Close: '+c.close.toFixed(2)]:[]),...(d?.reason?['Reason: '+d.reason]:[])])].join('\n');
 const message='RESEARCH TEST — NOT A LIVE SIGNAL\n'+body;
 if(latest.settings.telegramText!==true&&!charts.length)
  return {ok:true,market,photoReceipts:0,autoOrders:false,silent:true};
 await sender({channel:'telegram',id:'ASSTRADES-V10:'+market+':TEST:'+run,messages:latest.settings.telegramText===true
  ?singleTelegramReport629(
    message.slice(0,message.indexOf('\n')),
    market,
    message.slice(message.indexOf('\n')+1)
   ):[],receipts});
 if(new Set(receipts).size!==charts.length)throw Error('TEST_PHOTOS_UNCONFIRMED');
 return {ok:true,market,photoReceipts:receipts.length,autoOrders:false};
}
