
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

 for(const report of standaloneReports629(
  monitor,snapshot.market,prefs,clock()
 )){
  if(clock()>=deadline)break;

  const delivery=await deliver({
   monitor:{...monitor,report},
   snapshot,
   previous:null,
   ledger,settings,transport,
   channels:{telegram:true,mobile:false},
   approved:true,
   automatic:true,
   provider,
   nowMs:clock()
  });

  sent=sent||delivery.sent===true;
  results.push(...(delivery.results??[]));
 }

 return {sent,results};
}
