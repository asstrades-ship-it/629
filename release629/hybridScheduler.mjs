import {readSwitches629,visible629} from './alertSwitches629.mjs';
import {advance629} from './cycle629.mjs';
import {imageOne629} from './imageOne629.mjs';
import {MARKETS} from '../core/constants.mjs';
import {freshEntry} from './freshEntry629.mjs';
export {freshEntry} from './freshEntry629.mjs';
import {combinedPreview} from './combinedPreview.mjs';
import {sharedAlertSnapshot,validateSharedSnapshot} from './sharedAlertSnapshot.mjs';
import {workerChartPng} from './workerChartPng.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {remoteDeliveryLedger} from './remoteDeliveryLedger.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {coordinateDelivery} from './deliveryCoordinator.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';
import {standaloneReports629} from './standaloneDelivery629.mjs';
import {deliverCombined629} from './combinedDelivery629.mjs';

const base='https://629.asstrades.workers.dev';
const slotOf=now=>Math.floor(now/300000)*300000;
const safe=s=>s?.account==='ASSTRADES'&&s.mode==='GITHUB_ACTIVE'&&s.researchOnly===true&&s.autoOrders===false&&s.liveDelivery===false&&['5m','15m'].includes(s.tf);
export async function runHybrid(env,{fetchFn=fetch,previewFn=combinedPreview,transportFactory=cloudTransport,deliver=coordinateDelivery,clock=Date.now}={}){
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
   const saved=previous?.fastCloses;
   const lastCloses={...Object.fromEntries(['1m','3m'].map(frame=>[frame,saved?.[frame]??previous?.generatedAt??begin-300000])),...saved};
   const preview=await previewFn({market,tf,nowMs:begin,fetchFn,monitorOptions:selected,lastCloses,previousPlan:previous?.researchPlan,previousDirection:previous?.directionCheckpoint??null,previousMissed:previous?.missedEntry??null,eventTimeCharts:true});
   const monitor=preview.monitor;
   const snapshot=sharedAlertSnapshot(preview,begin);
   const {action,reason,plan,checks}=monitor.decision;
   Object.assign(snapshot,{fastCloses:monitor.fastCloses,missedEntry:monitor.missedEntry??null,directionCheckpoint:monitor.nextDirection??previous?.directionCheckpoint??null,entryFrame:selected.signalTf,entryStrategies:selected.strategies,entryChecks:checks??{},researchPlan:plan??null,signal:{action,reason:reason??action},finalDecision:{...snapshot.finalDecision,decision:action,candidate:action,reason:reason??action},summary:monitor.text,mtfSummary:''});
   const old=previous?.finalDecision?.zone629;
   const panels=monitor.charts?.find(c=>c.pageNumber===1)?.panels;
   if(old)snapshot.finalDecision.zone629=old;
   if(panels){
    const cycle=advance629({prior:old,market,at:slot,panels,decision:monitor.decision});
    if(cycle.state.cursor===slot&&!cycle.reason){
     snapshot.finalDecision.zone629=cycle.state;
     monitor.zone629=cycle;
    }else console.warn('629 ZONE WAIT',cycle.reason);
   }
   if(!validateSharedSnapshot(snapshot,{market,tf,nowMs:clock()}))throw Error('INVALID_SNAPSHOT');
   const {settings:current}=await call('settings'),latest=(await call('monitor')).settings;
   if(!safe(current)||current.tf!==tf||JSON.stringify(selected)!==JSON.stringify(latest)||clock()>=slot+300000){outcomes.push({market,reason:'SETTINGS_CHANGED_OR_EXPIRED'});continue;}
   const ack=await call('snapshot',snapshot,{'X-Expected-Generation':String(previous?.generatedAt??'null')});
   if(ack.ok!==true)throw Error('PUBLISH_REJECTED');
   const outcome={market,scanned:true,published:true,elapsedMs:clock()-begin,sent:false};
   outcomes.push(outcome);
   const entry=freshEntry(monitor,clock());
   if(!entry&&!monitor.zone629?.events.length&&!standaloneReports629(
    monitor,market,selected,clock()
   ).length)continue;
   const final=(await call('settings')).settings,preferences=(await call('notifications')).preferences;
   const finalMonitor=(await call('monitor')).settings;
   if(!safe(final)||final.tf!==tf||!finalMonitor.markets.includes(market)||clock()>=slot+300000)continue;
   const channels=notificationChannels(final,preferences,'GITHUB');
   if(!channels.telegram&&!channels.mobile)continue;
   const flags=readSwitches629(await call('alert-switches'));
   const visible=visible629(monitor,flags);
   if(!visible||clock()>=slot+300000)continue;
   if(!flags.wma&&(!monitor.zone629?.events?.length||!channels.telegram))continue;
   if(!flags.zone&&!entry&&!standaloneReports629(monitor,market,finalMonitor,clock()).length)continue;
   const deliveryMonitor={...visible,report:{...monitor.report,charts:(monitor.report.charts??[]).filter(c=>[1,2,3].includes(c.pageNumber)&&enabledAlertPhoto(c,finalMonitor))}};
   const transport=await transportFactory(env,{...channels,mobile:channels.mobile&&flags.wma&&!!entry},{fetchFn});
   transport.renderChart=chart=>{
    const cycle=monitor.zone629,active=cycle?.state.plan;
    const aligned=cycle&&chart.panels?.find(p=>p.tf==='5m')?.closedAt===cycle.state.cursor;
    const lane=aligned?(cycle.completed?.action??(active&&active.closed<slot?'HOLD '+active.side:null)):null;
    if(!flags.zone||!flags.wma)chart={...chart,alertSwitches629:flags};
    return imageOne629(lane?{...chart,activeZone629:lane}:chart,monitor.decision,market,finalMonitor.maZoneShading!==false,workerChartPng);
   };
   const remote=remoteDeliveryLedger({baseUrl:base,token,fetchFn});
   if(flags.wma&&entry&&channels.mobile&&clock()<slot+300000){
   const identity=e=>({...e,id:['ASSTRADES-V10',market,'ENTRY',entry.frame,entry.closed,entry.action,e.channel].join(':')});
   const ledger={claim:(e,t)=>remote.claim(identity(e),t),finish:(e,ok)=>remote.finish(identity(e),ok)};
   // A fresh fast-frame event can legitimately share a reporting candle.
   // The event-specific D1 claim, not the report candle, owns delivery.
   const result=await deliver({monitor:deliveryMonitor,snapshot,previous:null,ledger,settings:final,transport,channels:{telegram:false,mobile:true},approved:true,automatic:true,provider:'GITHUB',nowMs:clock()});
   outcome.sent=result.sent===true;
   outcome.results=result.results??[];
   }

   const standalone=await deliverCombined629({
    monitor:visible,snapshot,prefs:finalMonitor,primary:flags.wma?entry:null,
    settings:final,transport,ledger:remote,
    channels,provider:'GITHUB',deliver,
    clock,deadline:slot+300000
   });

   outcome.sent=outcome.sent||standalone.sent;
   outcome.results=[
    ...(outcome.results??[]),
    ...standalone.results
   ];
  }catch{outcomes.push({market,reason:'MARKET_SCAN_OR_DELIVERY_FAILED'});}
 }
 return {scanned:outcomes.some(m=>m.scanned),outcomes,elapsedMs:clock()-started,autoOrders:false};
}
