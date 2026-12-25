// The GitHub fallback owns a slot only in GITHUB_ACTIVE mode.
// The scheduled Cloudflare handler and this runner share the same report builder.
import {preview629 as combinedPreview,snapshot629 as sharedAlertSnapshot,chart629 as workerChartPng,deliver629 as coordinateDelivery} from '../worker/production-entry.mjs';
import {runBackground} from './backgroundRunner.mjs';
import {publishSnapshot} from './publishSnapshot.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {remoteDeliveryLedger} from './remoteDeliveryLedger.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {actionableAlert,enabledAlertPhoto} from './alertOutputPolicy.mjs';

const baseUrl='https://629.asstrades.workers.dev';
export function schedulerGate(token,settings){
 if(typeof token!=='string'||token.length<32)return 'CONTROL_TOKEN_MISSING_OR_SHORT';
 if(settings?.account!=='ASSTRADES'||settings.researchOnly!==true||settings.autoOrders!==false||
    settings.liveDelivery!==false||!['5m','15m'].includes(settings.tf))throw Error('UNSAFE_CONTROL_SETTINGS');
 switch(settings.mode){
  case 'STOP':return 'STOPPED_BY_SETTINGS';
  case 'CLOUD_ACTIVE':return 'CLOUD_ACTIVE_GITHUB_STANDBY';
  case 'GITHUB_ACTIVE':return 'GITHUB_ACTIVE';
  default:throw Error('UNKNOWN_PROVIDER');
 }
}
export async function scheduledResearch(env,{fetchFn=fetch,previewFn=combinedPreview}={}){
 if(env.CONTROL_URL&&env.CONTROL_URL!==baseUrl)throw Error('INVALID_CONTROL_URL');
 const token=env.CONTROL_TOKEN;
 const skip=reason=>({scanned:false,reason,autoOrders:false});
 if(!token||token.length<32)return skip(schedulerGate(token));
 async function get(path){
  const response=await fetchFn(baseUrl+'/background/'+path,{headers:{Authorization:'Bearer '+token},
   cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(path.startsWith('snapshot?')&&response.status===404)return null;
  if(!response.ok)throw Error('CONTROL_HTTP_'+response.status);
  const body=await response.json();
  if(!path.startsWith('snapshot?')&&body.ok!==true)throw Error('CONTROL_REJECTED');
  return body;
 }
 const gate=schedulerGate(token,(await get('settings')).settings);
 if(gate!=='GITHUB_ACTIVE')return skip(gate);
 const {settings:monitorOptions}=await get('monitor');
 if(!monitorOptions.markets.includes('BTCUSD'))return skip('MARKET_DISABLED');
 let previous,monitor;
 const result=await runBackground({baseUrl,token,fetchFn,exportFn:async({market,tf})=>{
  const settings=monitorOptions;
  previous=await get('snapshot?tf='+tf);
  if(previous&&(previous.account!=='ASSTRADES'||previous.market!==market||previous.tf!==tf||
     previous.researchOnly!==true||previous.autoOrders!==false||previous.liveDelivery!==false))throw Error('INVALID_PRIOR');
  const nowMs=Date.now();
  const preview=await previewFn({automatic:true,market,tf,nowMs,fetchFn,monitorOptions:settings,
   previousPlan:previous?.researchPlan,previousAlert:previous?.alertState,lastCloses:previous?.fastCloses??{'1m':nowMs-300000,'3m':nowMs-300000}});
  monitor=preview.monitor;
  const s=sharedAlertSnapshot(preview,nowMs);
  const {action,reason=action,plan}=monitor.decision;
  return {...s,fastCloses:monitor.fastCloses,alertState:monitor.alertState??previous?.alertState??null,researchPlan:plan??null,signal:{action,reason},
   finalDecision:{...s.finalDecision,decision:action,candidate:action,reason},summary:monitor.text,mtfSummary:''};
 }});
 if(!result.scanned)return skip(result.reason);
 const {snapshot}=result;
 await publishSnapshot({baseUrl,token,fetchFn,snapshot});
 const {settings}=await get('settings');
 const {preferences}=await get('notifications');
 if(preferences?.account!=='ASSTRADES')throw Error('ACCOUNT_MISMATCH');
 const test=env.APPROVED_TEST==='true'||env.APPROVED_PUSH==='true';
 const channels=test?{telegram:env.APPROVED_TEST==='true',mobile:env.APPROVED_PUSH==='true'}:notificationChannels(settings,preferences);
 const published={scanned:true,published:true,autoOrders:false};
 if(monitor.muted||monitor.report.silent||!actionableAlert(monitor.decision.action)||(!channels.telegram&&!channels.mobile))return {...published,reason:'DELIVERY_OFF'};
 const {settings:latestMonitor}=await get('monitor');
 if(!latestMonitor.markets.includes(snapshot.market))return {...published,reason:'MARKET_DISABLED'};
 monitor={...monitor,report:{...monitor.report,charts:(monitor.report.charts??[]).filter(c=>enabledAlertPhoto(c,latestMonitor))}};
 const transport=await cloudTransport(env,channels,{fetchFn});
 transport.renderChart=workerChartPng;
 const remote=remoteDeliveryLedger({baseUrl,token,fetchFn});
 // Remote claims use the published scan frame, even for a faster signal frame.
 const eventClose=monitor.report.eventClose??monitor.decision.closed??monitor.decision.plan?.closed;
 const slot=monitor.report.eventKey&&Number.isSafeInteger(eventClose)
  ?eventClose-(snapshot.tf==='5m'?300000:900000):snapshot.candleTs;
 const ledgerEvent=e=>({...e,id:['ASSTRADES-V10',snapshot.market,snapshot.tf,slot,snapshot.signal.action,e.channel].join(':')});
 const ledger={claim:(e,tf)=>remote.claim(ledgerEvent(e),tf),finish:(e,ok)=>remote.finish(ledgerEvent(e),ok)};
 const delivery=await coordinateDelivery({monitor,snapshot,previous,ledger,settings,transport,channels,
  approved:true,automatic:!test,provider:'GITHUB'});
 return {...published,sent:delivery.sent,results:delivery.results,reason:delivery.reason};
}
