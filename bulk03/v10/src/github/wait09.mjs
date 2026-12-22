// Report the actual missing dependency; never use a reference newer than the panel.
export function anchorWait09(five,end,minutes){
 const step=300000,start=Math.floor((end-1)/(minutes*60000))*minutes*60000;
 const last=Math.floor(end/step)*step;
 if(last<=start)return 'MISSING COMPLETED 5m CANDLE';
 if(!five?.length||five[0].ts>start)return 'INSUFFICIENT CANDLE HISTORY';
 let next=start,volume=0;
 for(const c of five){
  if(c.ts<start)continue;
  if(c.ts>=last)break;
  if(c.ts!==next)return 'MISSING COMPLETED 5m CANDLE';
  next+=step;volume+=c.volume;
 }
 if(next!==last)return 'MISSING COMPLETED 5m CANDLE';
 return volume>0?null:minutes===1440?'ZERO-VOLUME VWAP':'ZERO-VOLUME AVWAP '+minutes+'m';
}
export function historyWait09(rows,span,end){
 if(!rows?.length)return 'INSUFFICIENT CANDLE HISTORY';
 if(rows.at(-1).ts<end-span)return 'STALE API RESPONSE';
 if(rows.at(-1).ts!==end-span||rows.some((r,i)=>r.ts%span||i&&r.ts!==rows[i-1].ts+span))return 'MISSING COMPLETED CANDLE';
 if(rows.length<200)return 'INSUFFICIENT INDICATOR WARM-UP ('+rows.length+'/200)';
 return null;
}
