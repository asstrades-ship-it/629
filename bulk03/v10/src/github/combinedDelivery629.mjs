import {standaloneReports629} from './standaloneDelivery629.mjs';
import {matchesTelegramMarket} from './sharedDelivery.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {singleTelegramReport629} from './telegramText629.mjs';
import {targetLevels629} from './approvedEvents629.mjs';

const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
const date=t=>Number.isSafeInteger(t)?formatIstTimestamp(t):'WAIT DATA';
const scope=p=>p.signalScope==='ENTRY'?'ENTRY FRAME':'CHART ONLY';
export function combinedReport629({market,claims,prefs,monitor}){
 if(!claims.length)return null;
 const first=claims[0], latest=[...claims].sort((a,b)=>b.close-a.close||Number(b.primary)-Number(a.primary))[0];
 const at=latest.close;
 const page=(latest.report.charts??[]).find(c=>c.pageNumber===1&&c.eventSnapshotClose===at)
   ??(latest.report.charts??[]).find(c=>c.pageNumber===1&&c.panels?.every(p=>p.missing===true||(Number.isSafeInteger(p.closedAt)&&p.closedAt<=at)));
 // Status uses the same snapshot as the delivered image, not a newer scan.
 const panels=page?.panels??[];
 const status=frames.map(tf=>{
  const p=panels.find(x=>x.tf===tf);
  if(!p||p.missing||!Number.isSafeInteger(p.closedAt)||p.closedAt>at)return tf+' | WAIT DATA';
  const signal=p.signal==='HOLD'?'HOLD '+(p.holdSide??''):p.signal??'WAIT';
  return tf+' | '+(p.direction??'WAIT DATA')+' | '+signal+' | '+scope(p)+' | '+date(p.closedAt);
 });
 const notes=claims.flatMap(x=>(x.report.messages??[]).map(m=>{
  const lines=m.split('\n');
  const detail=lines.slice(1).filter(l=>l!=='629 '+market&&l!=='Auto orders OFF');
  const plan=x.primary?(monitor?.decision?.completedPlan??monitor?.decision?.plan):null;
  if(plan){
   const levels=targetLevels629(plan);
   const levelsLine=[1,2,3].map(n=>{
    const level=levels.find(t=>t.n===n);
    return 'T'+n+': '+(level?level.price.toFixed(2):'N/A');
   }).join(' | ');
   const i=detail.findIndex(l=>/^Target:/.test(l));
   detail.splice(i<0?detail.length:i,0,levelsLine);
  }
  return x.frame.toUpperCase()+' | '+date(x.close)+' | FRESH EVENT\n'+detail.join('\n');
 }));
 const heading=first.primary?(first.report.messages?.[0]?.split('\n')[0]??'AUTOMATIC RESEARCH — NOT A LIVE SIGNAL'):'AUTOMATIC RESEARCH — NOT A LIVE SIGNAL';
 const prefix=['COMBINED MULTI-TIMEFRAME ALERT','Snapshot: '+date(at),'Auto orders OFF','FRESH EVENTS: '+claims.length+' candle group(s)'].join('\n');
 const context=['ALL TIMEFRAMES — STATUS ONLY (not new entries)',...status].join('\n');
 // The fresh trade comes first; reference timeframes remain clearly chart-only.
 const body=[prefix,...(first.primary?notes.slice(0,1):[]),context,...(first.primary?notes.slice(1):notes)].join('\n\n');
 const caption=['629 '+market+' | COMBINED MULTI-TIMEFRAME ALERT','Chart snapshot: '+date(at),'Fresh: '+claims.map(x=>x.frame+' '+(x.report.actions??[x.report.action??monitor?.decision?.action]).filter(Boolean).join('+')+' @ '+date(x.close)).join(' / '),'Image 1 • Main Chart','Auto orders OFF'].join('\n').slice(0,970);
 const charts=page&&enabledAlertPhoto(page,prefs)?[{...page,caption}]:[];
 const messages=prefs.telegramText===true?singleTelegramReport629(heading,market,body):[];
 // No silent truncation of actual events: retain explicit count/overflow warning
 // from singleTelegramReport629; never send a second text or another image.
 return {...first.report,charts,messages,silent:!messages.length&&!charts.length};
}

export async function deliverCombined629({monitor,snapshot,prefs,settings,transport,ledger,channels,provider,deliver,primary,clock=Date.now,deadline=Infinity}){
 const results=[];
 if(channels?.telegram!==true||monitor?.muted||!prefs?.markets?.includes(snapshot.market)||clock()>=deadline)return {sent:false,results};
 const market=snapshot.market,candidates=[];
 if(primary&&monitor.report?.silent===false){
  const report={...monitor.report,messages:prefs.telegramText===true?monitor.report.messages:[],charts:(monitor.report.charts??[]).filter(c=>c.pageNumber===1&&enabledAlertPhoto(c,prefs))};
  if(matchesTelegramMarket(market,report)&&(report.messages.length||report.charts.length))
   candidates.push({primary:true,report,frame:primary.frame,close:primary.closed,event:{channel:'telegram',id:['ASSTRADES-V10',market,'ENTRY',primary.frame,primary.closed,primary.action,'telegram'].join(':')}});
 }
 for(const report of standaloneReports629(monitor,market,prefs,clock())){
  candidates.push({report,frame:report.frame,close:report.eventClose,event:{channel:'telegram',id:'ASSTRADES-V10:'+market+':'+report.eventKey+':telegram'}});
 }
 const claimed=[];
 let finished=false;
 const finish=async ok=>{if(finished)return;finished=true;for(const x of claimed)await ledger.finish(x.event,ok);};
 try{
  for(const c of candidates){if(clock()>=deadline)break;if(await ledger.claim(c.event,snapshot.tf))claimed.push(c);else results.push({channel:'telegram',status:'SKIPPED'});}
  if(!claimed.length)return {sent:false,results};
  const report=combinedReport629({market,claims:claimed,prefs,monitor});
  if(clock()>=deadline||!report||report.silent){await finish(false);return {sent:false,results};}
  let used=false;
  const batchLedger={claim:async e=>{if(used||e.channel!=='telegram')return false;used=true;return true;},finish:async(e,ok)=>finish(ok)};
  const combinedMonitor={...monitor,report};
  const outcome=await deliver({monitor:combinedMonitor,snapshot,previous:null,ledger:batchLedger,settings,transport,channels:{telegram:true,mobile:false},approved:true,automatic:true,provider,nowMs:clock()});
  await finish(outcome.sent===true);
  return {sent:outcome.sent===true,results:[...results,...(outcome.results??[])]};
 }catch(e){await finish(false);throw e;}
}
