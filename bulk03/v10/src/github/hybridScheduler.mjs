import {MARKETS} from '../core/constants.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {combinedPreview} from './combinedPreview.mjs';
import {sharedAlertSnapshot,validateSharedSnapshot} from './sharedAlertSnapshot.mjs';
import {loadProduct09} from './product09.mjs';
import {workerChartPng} from './workerChartPng.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {remoteDeliveryLedger} from './remoteDeliveryLedger.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {coordinateDelivery} from './deliveryCoordinator.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';

const base='https://629.asstrades.workers.dev';
const slotOf=now=>Math.floor(now/300000)*300000;
const safe=s=>s?.account==='ASSTRADES'&&s.mode==='GITHUB_ACTIVE'&&s.researchOnly===true&&s.autoOrders===false&&s.liveDelivery===false&&['5m','15m'].includes(s.tf);
export function freshEntry(monitor,now){
 const action=monitor?.decision?.action,frame=monitor?.decision?.plan?.frame,closed=monitor?.decision?.closed??monitor?.decision?.plan?.closed;
 const span=RESOLUTION_MS[frame];
 if(!['BUY','SELL'].includes(action)||monitor.muted||monitor.report?.silent!==false||!Number.isSafeInteger(closed)||!span||closed%span||closed>now||now-closed>600000)return null;
 const reportFrame=monitor.report.eventKey?.split(':')[0],reportSpan=RESOLUTION_MS[reportFrame];
 if(!reportSpan||monitor.report.eventKey!==reportFrame+':'+(closed-reportSpan)||!monitor.report.messages?.[0]?.startsWith('SIGNAL ALERT — FRESH '+action+' — AUTO ORDERS OFF'))return null;
 return {action,frame,closed};
}
export async function runHybrid(env,{fetchFn=fetch,previewFn=combinedPreview,productFn=loadProduct09,transportFactory=cloudTransport,deliver=coordinateDelivery,clock=Date.now}={}){
 const token=env.CONTROL_TOKEN;
 const skip=reason=>({scanned:false,reason,autoOrders:false});
 if(env.CONTROL_URL&&env.CONTROL_URL!==base)throw Error('INVALID_CONTROL_URL');
 if(env.ALLOW_629_HYBRID!=='true'||typeof token!=='string'||token.length<32)return skip('HYBRID_DISABLED');
 const started=clock(),slot=env.HYBRID_SLOT?Number(env.HYBRID_SLOT):slotOf(started);
 if(!Number.isSafeInteger(slot)||slot!==slotOf(started))return skip('STALE_SLOT');
 const call=async(path,body,extra={})=>{
  const r=await fetchFn(base+'/background/'+path,{method:body===undefined?'GET':'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(path.startsWith('snapshot?')&&r.status===404)return null;
  if(!r.ok)throw Error('CONTROL_HTTP_'+r.status);
  return r.json();
 };
 const ready=await call('hybrid');
 if(ready.ready!==true||ready.autoOrders!==false||!safe(ready.settings))return skip('INACTIVE');
 const {settings:initial,claimed}=await call('hybrid',{slot});
 if(!claimed||!safe(initial))return skip('ALREADY_CLAIMED_OR_STOPPED');
 const selected=(await call('monitor')).settings;
 if(!Array.isArray(selected?.markets)||selected.markets.some(m=>!MARKETS.includes(m)))throw Error('INVALID_MARKETS');
 const outcomes=[];
 for(const market of MARKETS.filter(m=>selected.markets.includes(m))){
  const begin=clock();
  if(begin>=slot+300000){outcomes.push({market,reason:'EXPIRED_SLOT'});continue;}
  try{
   const tf=initial.tf;
   const previous=await call('snapshot?tf='+tf+'&market='+market+'&checkpoint=1');
   if(previous&&(previous.account!=='ASSTRADES'||previous.market!==market||previous.tf!==tf||previous.autoOrders!==false||previous.researchOnly!==true||previous.liveDelivery!==false))throw Error('INVALID_PRIOR');
   const product=await productFn(market,fetchFn);
   const saved=previous?.fastCloses;
   const lastCloses={...Object.fromEntries(['1m','3m'].map(frame=>[frame,saved?.[frame]??previous?.generatedAt??begin-300000])),...saved};
   const preview=await previewFn({market,product,tf,nowMs:begin,fetchFn,monitorOptions:selected,lastCloses,previousPlan:previous?.researchPlan,previousDirection:previous?.directionCheckpoint??null,previousMissed:previous?.missedEntry??null});
   const monitor=preview.monitor;
   const snapshot=sharedAlertSnapshot(preview,begin);
   const {action,reason,plan,checks}=monitor.decision;
   Object.assign(snapshot,{fastCloses:monitor.fastCloses,missedEntry:monitor.missedEntry??null,directionCheckpoint:monitor.nextDirection??previous?.directionCheckpoint??null,entryFrame:selected.signalTf,entryStrategies:selected.strategies,entryChecks:checks??{},researchPlan:plan??null,signal:{action,reason:reason??action},finalDecision:{...snapshot.finalDecision,decision:action,candidate:action,reason:reason??action},summary:monitor.text,mtfSummary:''});
   if(!validateSharedSnapshot(snapshot,{market,tf,nowMs:clock()}))throw Error('INVALID_SNAPSHOT');
   const {settings:current}=await call('settings'),latest=(await call('monitor')).settings;
   if(!safe(current)||current.tf!==tf||JSON.stringify(selected)!==JSON.stringify(latest)||clock()>=slot+300000){outcomes.push({market,reason:'SETTINGS_CHANGED_OR_EXPIRED'});continue;}
   const ack=await call('snapshot',snapshot,{'X-Expected-Generation':String(previous?.generatedAt??'null')});
   if(ack.ok!==true)throw Error('PUBLISH_REJECTED');
   const outcome={market,scanned:true,published:true,elapsedMs:clock()-begin,sent:false};
   outcomes.push(outcome);
   const entry=freshEntry(monitor,clock());
   if(!entry)continue;
   const final=(await call('settings')).settings,preferences=(await call('notifications')).preferences;
   const finalMonitor=(await call('monitor')).settings;
   if(!safe(final)||final.tf!==tf||!finalMonitor.markets.includes(market)||clock()>=slot+300000)continue;
   const channels=notificationChannels(final,preferences,'GITHUB');
   if(!channels.telegram&&!channels.mobile)continue;
   const deliveryMonitor={...monitor,report:{...monitor.report,charts:(monitor.report.charts??[]).filter(c=>[1,2,3].includes(c.pageNumber)&&enabledAlertPhoto(c,finalMonitor))}};
   const transport=await transportFactory(env,channels,{fetchFn});
   transport.renderChart=workerChartPng;
   const remote=remoteDeliveryLedger({baseUrl:base,token,fetchFn});
   const identity=e=>({...e,id:['ASSTRADES-V10',market,'ENTRY',entry.frame,entry.closed,entry.action,e.channel].join(':')});
   const ledger={claim:(e,t)=>remote.claim(identity(e),t),finish:(e,ok)=>remote.finish(identity(e),ok)};
   // A fresh fast-frame event can legitimately share a reporting candle.
   // The event-specific D1 claim, not the report candle, owns delivery.
   const result=await deliver({monitor:deliveryMonitor,snapshot,previous:null,ledger,settings:final,transport,channels,approved:true,automatic:true,provider:'GITHUB',nowMs:clock()});
   outcome.sent=result.sent===true;outcome.results=result.results??[];
  }catch{outcomes.push({market,reason:'MARKET_SCAN_OR_DELIVERY_FAILED'});}
 }
 return {scanned:outcomes.some(m=>m.scanned),outcomes,elapsedMs:clock()-started,autoOrders:false};
}
