import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';

export function classify629Event(message){
 if(typeof message!=='string')return null;
 message=message.toUpperCase();

 if(/^RETEST_(BUY|SELL)\b/.test(message)||
    /^(?:VWAP|VWAPC|WMA(?:12|144)[HCL]|EMA21C|EMA(?:50|200)[HCL]) RETEST CONFIRMED (LONG|SHORT)\b/.test(message))
   return 'RETEST';

 if(/^POSITION HB\b/.test(message))return 'HOLD_BUY';
 if(/^POSITION HS\b/.test(message))return 'HOLD_SELL';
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

// Existing management state transitions only; do not create entries or
// emit ordinary WAIT/unchanged HOLD snapshots. Existing status control owns this.
export function activeManagementEvents629({decision,previous,close,price,settings,nowMs}){
 const p=decision?.plan,span=RESOLUTION_MS[p?.frame];
 if(decision?.action!=='WAIT'||!p||!previous||p.market!==previous.market||p.side!==previous.side||p.closed!==previous.closed||
   !['BUY','SELL'].includes(p.side)||!settings?.directionAlerts||!settings.alerts?.includes('status')||
   !span||!Number.isSafeInteger(close)||close%span||close!==Math.floor(nowMs/span)*span||
   p.managementClosed!==close||close<= (previous.managementClosed??previous.closed)||
   ![price,p.entry,p.stop,p.target].every(Number.isFinite)||/^WAIT.DATA/.test(decision.reason??''))return [];
 const events=(decision.managementEvents??[]).filter(e=>e.frame===p.frame&&e.closed===close&&['STRONG_LONG','STRONG_SHORT','WAIT_FOR_EXIT','RECOVERY'].includes(e.type));
 const first=(previous.managementClosed??previous.closed)===previous.closed;
 if(!events.length&&!first)return [];
 const type=events.at(-1)?.type??'HOLD';
 const tag=p.side==='BUY'?'HB':'HS';
 const status=type==='WAIT_FOR_EXIT'?'EXIT WARNING':type==='RECOVERY'?'RECOVERY / HOLD':type.replaceAll('_',' ');
 const message='POSITION '+tag+' | '+status+' | NOT A NEW ENTRY\nOriginal '+p.side+' candle close: '+formatIstTimestamp(p.closed)+'\nEntry: '+p.entry.toFixed(2)+' | Current close: '+price.toFixed(2)+'\nSL: '+p.stop.toFixed(2)+' | Target: '+p.target.toFixed(2);
 return [{frame:p.frame,close,message}];
}
