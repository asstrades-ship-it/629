import {RESOLUTION_MS} from '../core/dataValidator.mjs';

export function classify629Event(message){
 if(typeof message!=='string')return null;
 message=message.toUpperCase();

 if(/^RETEST_(BUY|SELL)\b/.test(message)||
    /^(?:VWAP|VWAPC|WMA(?:12|144)[HCL]|EMA21C|EMA(?:50|200)[HCL]) RETEST CONFIRMED (LONG|SHORT)\b/.test(message))
   return 'RETEST';

 if(/^(WAIT|HOLD|RECOVERY|HISTORICAL|MISSED)\b/.test(message))
   return null;

 if(/^WMA12 CLOSE CROSSOVER (ABOVE|UP|BUY)\b/.test(message)||
    /^VWAP CROSSOVER ABOVE\b/.test(message)||
    /^[A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+)+ crossed ABOVE\b/.test(message))
   return 'MA_CROSSOVER';

 if(/^WMA12 CLOSE CROSSOVER (BELOW|DOWN|SELL)\b/.test(message)||
    /^VWAP CROSSOVER BELOW\b/.test(message)||
    /^[A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+)+ crossed BELOW\b/.test(message))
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
