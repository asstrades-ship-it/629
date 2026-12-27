
import {singleTelegramReport629} from './telegramText629.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';
import {matchesTelegramMarket} from './sharedDelivery.mjs';

const approved=new Set([
 'RETEST','MA_CROSSOVER','MA_CROSSUNDER','TARGET_1','TARGET_2','TARGET_3'
]);

export function standaloneReports629(
 monitor,market,prefs,nowMs
){
 if(monitor?.muted||
    !prefs?.markets?.includes(market))return [];

 const seen=new Set();
 const result=[];

 for(const r of monitor.eventReports??[]){
  const span=RESOLUTION_MS[r.frame];

  const actions=r.actions??[r.action];
  if(!Array.isArray(actions)||!actions.length||!actions.every(a=>approved.has(a))||
     (actions.length===1?r.action!==actions[0]:r.action!=='EVENTS')||
     r.silent!==false||
     !span||
     !Number.isSafeInteger(r.eventClose)||
     r.eventClose%span!==0||
     r.eventClose>nowMs||
     nowMs-r.eventClose>600000||
     r.eventKey!==[
      r.frame,r.eventClose-span,'EVENTS'
     ].join(':')||
     seen.has(r.eventKey))continue;

  const report={
   ...r,
   messages:prefs.telegramText===true
    ?(r.messages??[]):[],
   charts:(r.charts??[]).filter(c=>
    [1,2,3].includes(c.pageNumber)&&
    enabledAlertPhoto(c,prefs))
  };

  if(!report.messages.length&&!report.charts.length)
   continue;

  if(!matchesTelegramMarket(market,report))
   continue;

  seen.add(r.eventKey);
  result.push(report);
 }

 return result;
}

export async function deliverStandalone629({
 monitor,snapshot,prefs,settings,transport,
 ledger,channels,provider,deliver,
 clock=Date.now,deadline=Infinity
}){
 const results=[];
 let sent=false;

 if(channels?.telegram!==true)
  return {sent,results};

 const candidates=standaloneReports629(monitor,snapshot.market,prefs,clock()).sort((a,b)=>{
  const management=r=>(r.actions??[r.action]).some(x=>/^TARGET_[123]$/.test(x));
  return Number(management(b))-Number(management(a));
 });
 if(!candidates.length||clock()>=deadline)return {sent,results};
 const claimed=[];
 let finished=false;
 const finish=async success=>{
  if(finished)return;
  finished=true;
  for(const {event} of claimed)await ledger.finish(event,success);
 };
 try{
  for(const report of candidates){
   if(clock()>=deadline)break;
   const event={channel:'telegram',id:'ASSTRADES-V10:'+snapshot.market+':'+report.eventKey+':telegram'};
   if(await ledger.claim(event,snapshot.tf))claimed.push({event,report});
   else results.push({channel:'telegram',status:'SKIPPED'});
  }
  if(!claimed.length)return {sent,results};
  if(clock()>=deadline){await finish(false);return {sent,results};}
  const reports=claimed.map(x=>x.report);
  const first=reports[0];
  const body=reports.flatMap(r=>r.messages.map(m=>m.split('\n').slice(2).join('\n'))).join('\n\n');
  // Keep one image per page. The first claimed event owns its actual snapshot;
  // other event timestamps are listed in the consolidated text, not presented as the same chart.
  const chartByPage=new Map();
  for(const r of reports)for(const c of r.charts)if(!chartByPage.has(c.pageNumber))chartByPage.set(c.pageNumber,c);
  const charts=[...chartByPage.values()].map(c=>{
   const others=reports.flatMap(r=>r.charts.filter(x=>x.pageNumber===c.pageNumber&&x!==c));
   const otherNotes=c.eventSnapshotClose?others.map(x=>String(x.caption??'').split('\n').filter(l=>!l.startsWith('Chart snapshot:')&&!l.startsWith('Image ')&&!l.startsWith('629 '+snapshot.market+'\u0020Image')&&!l.includes('WAIT DATA')).join('\n')).filter(Boolean):others.map(x=>x.caption);
   const caption=['629 '+snapshot.market+' | RESEARCH ONLY | '+(c.eventSnapshotClose?'EVENT-TIME SNAPSHOT':'SCAN CONTEXT'),c.caption,...(prefs.telegramText===true&&c.eventSnapshotClose?[]:otherNotes.length?['Other event details (not shown in this image)',...otherNotes]:[])].join('\n').slice(0,1000);
   return {...c,caption};
  });
  const report={...first,messages:body?singleTelegramReport629('AUTOMATIC RESEARCH — NOT A LIVE SIGNAL',snapshot.market,body):[],charts};
  const batchLedger={claim:async e=>e.id===claimed[0].event.id&&e.channel==='telegram',finish:async(e,ok)=>finish(ok)};
  const delivery=await deliver({monitor:{...monitor,report},snapshot,previous:null,ledger:batchLedger,settings,transport,channels:{telegram:true,mobile:false},approved:true,automatic:true,provider,nowMs:clock()});
  sent=delivery.sent===true;
  results.push(...(delivery.results??[]));
  await finish(sent);
  return {sent,results};
 }catch(error){await finish(false);throw error;}
}
