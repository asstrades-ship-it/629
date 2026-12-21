import {getDailySessionStartMs,getAvwap15mAnchorMs,getAvwap1hAnchorMs,getAvwap4hAnchorMs} from '../core/istTime.mjs';
const minute=300000;
const anchors={VWAP_STANDARD:getDailySessionStartMs,AVWAP15M:getAvwap15mAnchorMs,AVWAP30M:t=>Math.floor(t/1800000)*1800000,AVWAP1H:getAvwap1hAnchorMs,AVWAP4H:getAvwap4hAnchorMs};
// Only complete, contiguous five-minute histories produce a value.
export function commonVwap(rows,nowMs){
 const states={},out=new Map();
 for(const c of [...rows].sort((a,b)=>a.ts-b.ts)){
  if(!Number.isFinite(c.ts)||c.ts%minute||c.ts+minute>nowMs)continue;
  const values={};
  for(const [key,anchorFn] of Object.entries(anchors)){
   const anchor=anchorFn(c.ts);
   let s=states[key];
   if(!s||s.anchor!==anchor)s=states[key]={anchor,next:anchor,pv:0,vol:0,valid:true};
   if(c.ts!==s.next||![c.high,c.low,c.close,c.volume].every(Number.isFinite)||c.volume<0)s.valid=false;
   s.next=c.ts+minute;
   s.pv+=(c.high+c.low+c.close)/3*c.volume;s.vol+=c.volume;
   values[key]=s.valid&&s.vol>0?s.pv/s.vol:null;
  }
  out.set(c.ts+minute,values);
 }
 return out;
}
export function projectCommonVwap(reference,rows,span){
 return Object.fromEntries(Object.keys(anchors).map(key=>[key,rows.map(c=>reference.get(Math.floor((c.ts+span)/minute)*minute)?.[key]??null)]));
}
