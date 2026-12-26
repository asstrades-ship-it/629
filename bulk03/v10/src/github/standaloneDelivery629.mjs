
import {splitTelegramReport629} from './telegramText629.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';
import {matchesTelegramMarket} from './sharedDelivery.mjs';

const approved=new Set([
 'RETEST','MA_CROSSOVER','MA_CROSSUNDER'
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

 const candidates=standaloneReports629(monitor,snapshot.market,prefs,clock());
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
  const charts=[...new Map(reports.flatMap(r=>r.charts).map(c=>[c.pageNumber,c])).values()].map(c=>({...c,caption:('629 '+snapshot.market+' | RESEARCH ONLY | SCAN CONTEXT\n'+reports.map(r=>r.charts.find(x=>x.pageNumber===c.pageNumber)?.caption??'').filter(Boolean).join('\n')).slice(0,1000)}));
  const report={...first,messages:body?splitTelegramReport629('AUTOMATIC RESEARCH — NOT A LIVE SIGNAL',snapshot.market,body):[],charts};
  const batchLedger={claim:async e=>e.id===claimed[0].event.id&&e.channel==='telegram',finish:async(e,ok)=>finish(ok)};
  const delivery=await deliver({monitor:{...monitor,report},snapshot,previous:null,ledger:batchLedger,settings,transport,channels:{telegram:true,mobile:false},approved:true,automatic:true,provider,nowMs:clock()});
  sent=delivery.sent===true;
  results.push(...(delivery.results??[]));
  await finish(sent);
  return {sent,results};
 }catch(error){await finish(false);throw error;}
}
