import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';

export function classify629Event(message){
 if(typeof message!=='string')return null;
 message=message.toUpperCase();

 if(/^RETEST_(BUY|SELL)\b/.test(message)||
    /^(?:VWAP|VWAPC|WMA(?:12|144)[HCL]|EMA21C|EMA(?:50|200)[HCL]) RETEST CONFIRMED (LONG|SHORT)\b/.test(message))
   return 'RETEST';

 if(/^TARGET ([123]) REACHED\b/.test(message))return 'TARGET_'+message.match(/^TARGET ([123])/)[1];
 if(/^(WAIT|HOLD|RECOVERY|HISTORICAL|MISSED)\b/.test(message))
   return null;

 if(/^WMA12 CLOSE CROSSOVER (ABOVE|UP|BUY)\b/.test(message)||
    /^VWAP CROSSOVER ABOVE\b/.test(message)||
    /^[A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+)+ CROSSED ABOVE\b/.test(message))
   return 'MA_CROSSOVER';

 if(/^WMA12 CLOSE CROSSOVER (BELOW|DOWN|SELL)\b/.test(message)||
    /^VWAP CROSSOVER BELOW\b/.test(message)||
    /^[A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+)+ CROSSED BELOW\b/.test(message))
   return 'MA_CROSSUNDER';

 return null;
}

export function approved629Events(events,nowMs){
 if(!Number.isFinite(nowMs))return [];

 const seen=new Set();
 const result=[];

 for(const event of events??[]){
   const action=classify629Event(event.message);
   const span=RESOLUTION_MS[event.frame];

   if(!action||!span||
      !Number.isSafeInteger(event.close)||
      event.close%span!==0||
      event.close>nowMs||
      nowMs-event.close>600000)
     continue;

   const eventKey=[
     event.frame,
     event.close-span,
     action
   ].join(':');

   const identity=eventKey+':'+event.message;

   if(seen.has(identity))continue;

   seen.add(identity);

   result.push({...event,action,eventKey});
 }

 return result.sort((a,b)=>a.close-b.close);
}

// Existing 1R/2R/3R levels only: immutable original risk, bounded by final target.
// Full entry-to-event history is required to distinguish first hit from an old hit.
export function targetLevels629(plan){
 const sign=plan?.side==='BUY'?1:plan?.side==='SELL'?-1:0;
 const {entry,risk,target}=plan??{};
 if(!sign||![entry,risk,target].every(Number.isFinite)||risk<=0||entry<=0||target<=0||sign*(target-entry)<=0)return [];
 const tolerance=Math.max(1e-8,Math.abs(target)*1e-12);
 return [1,2,3].flatMap(n=>{
  const price=entry+sign*risk*n;
  return price>0&&sign*(price-target)<=tolerance?[{n,price,final:Math.abs(price-target)<=tolerance}]:[];
 });
}
export function targetMilestones629({plan,rows=[],span,decision}){
 if(!Number.isSafeInteger(span)||span<=0||!Number.isSafeInteger(plan?.closed)||!Number.isFinite(plan?.stop))return [];
 const start=rows.findIndex(c=>c.ts===plan.closed);
 if(start<0)return [];
 const sign=plan.side==='BUY'?1:-1,levels=targetLevels629(plan);
 if(!levels.length)return [];
 const hit=new Set(),out=[];
 const terminal=['SL','EXIT','TARGET'].includes(decision?.action)?decision.closed:null;
 for(let i=start;i<rows.length;i++){
  const c=rows[i],at=c.ts+span;
  if(c.ts!==plan.closed+(i-start)*span||![c.high,c.low].every(Number.isFinite)||c.high<c.low)return [];
  if(Number.isFinite(terminal)&&at>terminal)break;
  // Preserve existing conservative SL-first rule; do not infer intrabar ordering.
  if((sign>0?c.low<=plan.stop:c.high>=plan.stop)||(at===terminal&&decision.action==='SL'))break;
  for(const level of levels){
   if(hit.has(level.n)||!(sign>0?c.high>=level.price:c.low<=level.price))continue;
   if(level.final&&!(at===terminal&&decision.action==='TARGET'))continue;
   hit.add(level.n);out.push({...level,closedAt:at});
  }
  if(at===terminal)break;
 }
 return out;
}
export function activeTargetEvents629({decision,previous,rows,settings,nowMs}){
 const plan=decision?.completedPlan??decision?.plan,span=RESOLUTION_MS[plan?.frame];
 if(!plan||!previous||plan.market!==previous.market||plan.side!==previous.side||plan.closed!==previous.closed||
   !span||/^WAIT.DATA/.test(decision.reason??''))return [];
 const close=Math.floor(nowMs/span)*span;
 const cursor=previous.managementClosed??previous.closed;
 return targetMilestones629({plan,rows,span,decision}).filter(m=>m.closedAt===close&&m.closedAt>cursor).map(m=>({
  frame:plan.frame,close:m.closedAt,
  message:'TARGET '+m.n+' REACHED | '+plan.side+' | NOT A NEW ENTRY\nOriginal '+plan.side+' candle close: '+formatIstTimestamp(plan.closed)+'\nEntry: '+plan.entry.toFixed(2)+' | T'+m.n+': '+m.price.toFixed(2)+' | SL: '+plan.stop.toFixed(2)+' | Final target: '+plan.target.toFixed(2)
 }));
}
