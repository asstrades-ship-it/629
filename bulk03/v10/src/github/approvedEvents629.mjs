import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';

export function classify629Event(message){
 if(typeof message!=='string')return null;
 message=message.toUpperCase();
 if(/^EMA200 ALIGNMENT LONG\b/.test(message))return 'MA_CROSSOVER';
 if(/^EMA200 ALIGNMENT SHORT\b/.test(message))return 'MA_CROSSUNDER';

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
   // Fast frames notify only when all configured MAs newly align around EMA200C.
   // Target lifecycle events remain valid regardless of the active entry timeframe.
   if(['1m','3m'].includes(event.frame)&&!/^EMA200 ALIGNMENT (LONG|SHORT)\b/i.test(event.message??'')&&!/^TARGET_[123]$/.test(action??''))continue;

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

export const fastAlignmentMa629=Object.freeze(['WMA12H','WMA12C','WMA12L','WMA144H','WMA144C','WMA144L','EMA21C','EMA50H','EMA50C','EMA50L']);
// Presentation/notification only; never used by the entry strategy.
export function ema200Trend629({overlays,indicators=[...fastAlignmentMa629,'EMA200C'],index=-1,length}={}){
 const keys=fastAlignmentMa629.filter(k=>indicators.includes(k));
 if(!keys.length||!indicators.includes('EMA200C'))return 'WAIT DATA';
 const series=k=>overlays?.[k]?.values;
 const ref=series('EMA200C'),ma=keys.map(series);
 if(!ref?.length||ma.some(a=>!a?.length||a.length!==ref.length)||(Number.isSafeInteger(length)&&ref.length!==length))return 'WAIT DATA';
 const base=ref.at(index),values=ma.map(a=>a.at(index));
 if(!Number.isFinite(base)||!values.every(Number.isFinite))return 'WAIT DATA';
 return values.every(v=>v>base)?'LONG':values.every(v=>v<base)?'SHORT':'MIXED';
}
export function fastAlignmentEvent629({frame,rows,overlays,indicators,index,span,nowMs}){
 if(!['1m','3m'].includes(frame)||!Number.isSafeInteger(index)||index<1||rows?.length<=index||span!==RESOLUTION_MS[frame])return null;
 const keys=fastAlignmentMa629.filter(k=>indicators?.includes(k));
 if(!keys.length||!indicators?.includes('EMA200C'))return null;
 const current=rows[index],prior=rows[index-1],close=current.ts+span;
 if(current.ts!==prior.ts+span||close>nowMs||nowMs-close>300000)return null;
 const side=i=>ema200Trend629({overlays,indicators,index:i,length:rows.length});
 const prev=side(index-1),next=side(index);
 if(prev==='WAIT DATA'||!['LONG','SHORT'].includes(next)||next===prev)return null;
 return {frame,close,message:'EMA200 ALIGNMENT '+next+' | '+keys.length+'/'+keys.length+' selected MAs '+(next==='LONG'?'ABOVE':'BELOW')+' EMA200 CLOSE '+overlays.EMA200C.values[index].toFixed(2)+' | NOT A NEW ENTRY'};
}
