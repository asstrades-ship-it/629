import {getDailySessionStartMs,getAvwap15mAnchorMs,getAvwap1hAnchorMs,getAvwap4hAnchorMs} from '../core/istTime.mjs';
const fiveMinutes=300000;
const anchors={VWAP_STANDARD:getDailySessionStartMs,AVWAP15M:getAvwap15mAnchorMs,AVWAP30M:t=>Math.floor(t/1800000)*1800000,AVWAP1H:getAvwap1hAnchorMs,AVWAP4H:getAvwap4hAnchorMs};
// Only complete, contiguous five-minute histories produce a value.
export function commonVwap(rows,nowMs){
 const states={},out=new Map();
 for(const c of [...rows].sort((a,b)=>a.ts-b.ts)){
  if(!Number.isFinite(c.ts)||c.ts%fiveMinutes||c.ts+fiveMinutes>nowMs)continue;
  const values={};
  for(const [key,anchorFn] of Object.entries(anchors)){
   const anchor=anchorFn(c.ts);
   let s=states[key];
   if(!s||s.anchor!==anchor)s=states[key]={anchor,next:anchor,pv:0,vol:0,valid:true};
   if(c.ts!==s.next||![c.high,c.low,c.close,c.volume].every(Number.isFinite)||c.volume<0)s.valid=false;
   s.next=c.ts+fiveMinutes;
   s.pv+=(c.high+c.low+c.close)/3*c.volume;s.vol+=c.volume;
   values[key]=s.valid&&s.vol>0?s.pv/s.vol:null;
  }
  out.set(c.ts+fiveMinutes,values);
 }
 return out;
}
export function projectCommonVwap(reference,rows,span,nowMs=Infinity){
 return Object.fromEntries(Object.entries(anchors).map(([key,anchor])=>[key,rows.map(c=>{
  const end=c.ts+span,closed=Math.floor(end/fiveMinutes)*fiveMinutes;
  if(end>nowMs||anchor(closed-fiveMinutes)!==anchor(end-1))return null;
  return reference.get(closed)?.[key]??null;
 })]));
}

export function applyCommonVwap(bundle,reference,rows,span,nowMs){
 const series=projectCommonVwap(reference,rows,span,nowMs);
 for(const [key,values] of Object.entries(series)){
  bundle[key==='VWAP_STANDARD'?'dailyVwap':key.toLowerCase()]=values;
 }
 return bundle;
}
