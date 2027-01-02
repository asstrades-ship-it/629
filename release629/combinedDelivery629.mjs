import {withLevels} from './levels629.mjs';
import {dualBody629,closedNotes629} from './dualText629.mjs';
import {standaloneReports629} from './standaloneDelivery629.mjs';
import {matchesTelegramMarket} from './sharedDelivery.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {singleTelegramReport629} from './telegramText629.mjs';
import {compactGroups629,compactMtf629} from './compactAlert629.mjs';

// Normalize the legacy green HOLD badge only at Telegram presentation.
const holdColour=text=>text.replace(/🟢 HOLD SELL\b/g,'🔴 HOLD SELL');
const date=t=>Number.isSafeInteger(t)?formatIstTimestamp(t):'WAIT DATA';
export function combinedReport629({market,claims,prefs,monitor}){
 if(!claims.length)return null;
 const first=claims[0], latest=[...claims].sort((a,b)=>b.close-a.close||Number(b.primary)-Number(a.primary))[0];
 const at=latest.close;
 const eventCharts=(latest.report.charts??[]).filter(c=>[1,2,3].includes(c.pageNumber)&&
   (c.eventSnapshotClose===at||(!c.eventSnapshotClose&&(c.panels??c.summary)?.every(p=>p.missing===true||(Number.isSafeInteger(p.closedAt)&&p.closedAt<=at)))));
 const page=eventCharts.find(c=>c.pageNumber===1)??eventCharts.find(c=>c.pageNumber===2)??eventCharts.find(c=>c.pageNumber===3);
 // Snapshot status is always tied to the event-time image.
 const panels=page?.panels??page?.summary??[];
 const {notes:originalNotes,labels}=compactGroups629({market,claims,prefs,monitor,panels,at});
 const notes=closedNotes629(originalNotes,monitor?.decision,market,panels);
 // Keep existing authenticated primary heading and dedup identities. Only the
 // user-visible body and per-page caption are simplified.
 const management=claims.some(c=>c.zone&&monitor.zone629?.events?.some(e=>['T1','T2','T3','SL','TARGET','EXIT'].includes(e.action)))||labels.some(l=>l.includes('— EXISTING SIGNAL'))||claims.some(c=>(c.report.actions??[c.report.action]).some(a=>/^TARGET_[123]$/.test(a??'')));
 const zoneEntry=monitor.alertSwitches629?.zone!==false&&monitor.zone629?.state.cursor===at&&monitor.zone629?.events?.find(e=>['BUY','SELL'].includes(e.action));
 const heading=zoneEntry?'SIGNAL ALERT — FRESH '+zoneEntry.action+' — AUTO ORDERS OFF':first.primary?(first.report.messages?.[0]?.split('\n')[0]??'SIGNAL UPDATE — AUTO ORDERS OFF'):(management?'TRADE MANAGEMENT ALERT — NOT A NEW ENTRY — AUTO ORDERS OFF':'MARKET UPDATE — NOT A NEW ENTRY — AUTO ORDERS OFF');
 const prefix='Snapshot: '+date(at);
 const context=compactMtf629(panels,at).join('\n');
 const body=monitor.zone629&&monitor.zone629.state.cursor===at?dualBody629({notes,monitor,at,market,claims}):[prefix,...notes,context,...(/AUTO ORDERS OFF/i.test(heading)?[]:['Auto orders OFF'])].join('\n\n');
 const charts=eventCharts.filter(c=>enabledAlertPhoto(c,prefs)).map(c=>{
  const caption=monitor.zone629&&monitor.zone629.state.cursor===at?("629 "+market+" | "+date(at)+" | Auto orders OFF"+(prefs.telegramText?"":"\n"+body)).slice(0,970):['629 '+market+' | '+date(at),...labels,({1:'Image 1 • Main Chart',2:'Image 2 • HD MTF',3:'Image 3 • MTF Summary'})[c.pageNumber],'Auto orders OFF',...(prefs.telegramText===true?[]:notes)].join('\n').slice(0,970);
  return {...c,caption:!prefs.telegramText&&c.pageNumber===1?withLevels(holdColour(caption),panels,market,at):holdColour(caption),dual629:!!monitor.zone629&&monitor.zone629.state.cursor===at&&c.pageNumber===1};
 });
 const messages=prefs.telegramText===true?singleTelegramReport629(heading,market,body).map(m=>withLevels(holdColour(m),panels,market,at)):[];
 // No silent truncation of actual events: retain explicit count/overflow warning
 // from singleTelegramReport629; never send a second text or another image.
 return {...first.report,compact629:true,charts,messages,silent:!messages.length&&!charts.length};
}

export async function deliverCombined629({monitor,snapshot,prefs,settings,transport,ledger,channels,provider,deliver,primary,clock=Date.now,deadline=Infinity}){
 const results=[];
 if(channels?.telegram!==true||monitor?.muted||!prefs?.markets?.includes(snapshot.market)||clock()>=deadline)return {sent:false,results};
 const market=snapshot.market,candidates=[];
 const wma=monitor.alertSwitches629?.wma!==false;
 if(wma&&primary&&monitor.report?.silent===false){
  const report={...monitor.report,messages:prefs.telegramText===true?monitor.report.messages:[],charts:(monitor.report.charts??[]).filter(c=>[1,2,3].includes(c.pageNumber)&&enabledAlertPhoto(c,prefs))};
  if(matchesTelegramMarket(market,report)&&(report.messages.length||report.charts.length))
   candidates.push({primary:true,report,frame:primary.frame,close:primary.closed,event:{channel:'telegram',id:['ASSTRADES-V10',market,'ENTRY',primary.frame,primary.closed,primary.action,'telegram'].join(':')}});
 }
 for(const report of wma?standaloneReports629(monitor,market,prefs,clock()):[]){
  candidates.push({report,frame:report.frame,close:report.eventClose,event:{channel:'telegram',id:'ASSTRADES-V10:'+market+':'+report.eventKey+':telegram'}});
 }
 const zone=monitor.alertSwitches629?.zone===false?null:monitor.zone629;
 if(zone?.events?.length){
  const close=zone.state.cursor;
  const charts=(monitor.charts??[]).filter(c=>c.pageNumber===1&&prefs.charts===true).map(c=>({...c,market,eventSnapshotClose:close,caption:'629 '+market+' | MA Zone'}));
  if(prefs.telegramText===true||charts.length){
   const key='ZONE15:'+close;
   candidates.push({zone:true,frame:'15m',close,report:{eventKey:key,action:'ZONE',messages:[],charts},event:{channel:'telegram',id:'ASSTRADES-V10:'+market+':'+key+':telegram'}});
  }
 }
 // A flat dual scanner should not send a photo for context alone.
 const flat=monitor.decision?.action==='WAIT'&&!monitor.decision.plan&&!monitor.decision.completedPlan
  &&monitor.zone629?.state&&!monitor.zone629.state.plan&&!monitor.zone629.completed
  &&!monitor.zone629.events?.length&&!monitor.zone629.zone?.confirmed;
 const infoOnly=c=>!c.primary&&!c.zone&&(c.report.actions??[c.report.action])
  .every(a=>['RETEST','MA_CROSSOVER','MA_CROSSUNDER'].includes(a));
 if(flat&&candidates.every(infoOnly))return {sent:false,results};
 const claimed=[];
 let finished=false;
 const finish=async ok=>{if(finished)return;finished=true;for(const x of claimed)await ledger.finish(x.event,ok);};
 try{
  for(const c of candidates){if(clock()>=deadline)break;if(await ledger.claim(c.event,snapshot.tf))claimed.push(c);else results.push({channel:'telegram',status:'SKIPPED'});}
  if(!claimed.length)return {sent:false,results};
  const laneChanged=candidates.some(c=>c.zone)&&!claimed.some(c=>c.zone);
  const wmaSkipped=candidates.some(c=>!c.zone)&&!claimed.some(c=>!c.zone);
  const display=laneChanged||wmaSkipped?{...monitor,alertSwitches629:{
   wma:!wmaSkipped&&wma,zone:!laneChanged&&!!zone}}:monitor;
  const report=combinedReport629({market,claims:claimed,prefs,monitor:display});
  if(clock()>=deadline||!report||report.silent){await finish(false);return {sent:false,results};}
  let used=false;
  const batchLedger={claim:async e=>{if(used||e.channel!=='telegram')return false;used=true;return true;},finish:async(e,ok)=>finish(ok)};
  const combinedMonitor={...monitor,report};
  const outcome=await deliver({monitor:combinedMonitor,snapshot,previous:null,ledger:batchLedger,settings,transport,channels:{telegram:true,mobile:false},approved:true,automatic:true,provider,nowMs:clock()});
  await finish(outcome.sent===true);
  return {sent:outcome.sent===true,results:[...results,...(outcome.results??[])]};
 }catch(e){await finish(false);throw e;}
}
