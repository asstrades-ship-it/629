import {waitRange,stepWaitRange} from '../engine/waitRange.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
export async function trackRange({market,tf,status,candles,ma,ledger,nowMs=Date.now()}){
 if(!ledger||typeof ledger.read!=='function'||typeof ledger.commit!=='function')throw Error('DURABLE_LEDGER_REQUIRED');
 if(!/^[A-Z0-9]{3,20}$/.test(market)||!RESOLUTION_MS[tf])throw Error('INVALID_MARKET_TF');
 const v=validateCandles(candles,{timeframe:tf,nowMs}),span=RESOLUTION_MS[tf];
 if(!v.ok||!v.candles.length||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span)return {status:'WAIT_DATA',events:[]};
 const key='ASSTRADES:RANGE:'+market+':'+tf,old=await ledger.read(key),last=v.candles.at(-1);
 if(old&&last.ts<=old.lastTs)return {status:'UNCHANGED',events:[]};
 let state=old,events=[];
 if(old&&['WAIT','BREAKOUT','BREAKDOWN'].includes(old.phase)){
 const fresh=v.candles.filter(c=>c.ts>old.lastTs);
 if(fresh[0]?.ts!==old.lastTs+span)return {status:'WAIT_HISTORY_GAP',events:[]};
 for(const c of fresh){const next=stepWaitRange(state,c);state=next.state;if(next.event)events.push({...next.event,id:key+':'+next.event.id,market,tf});if(!['WAIT','BREAKOUT','BREAKDOWN'].includes(state.phase))break;}
 }else{
 state=waitRange({status,candles:v.candles,ma,tf});
 if(!state)return {status:'NO_RANGE',events:[]};
 events.push({id:key+':'+state.ts+':RANGE_OPEN',market,tf,phase:'RANGE_OPEN',price:state.price,high:state.high,low:state.low,reason:state.reason,entryAuthorized:false});
 }
 const committed=await ledger.commit(key,old?.lastTs??null,state,events);
 return {status:committed?'SAVED':'CONFLICT',state:committed?state:null,events:committed?events:[],liveDelivery:false};
}
export function formatRangeEvent(e){
 return ['ASSTRADES | '+e.market+' | '+e.tf,e.phase,'Price: '+e.price.toFixed(2),'Frozen range: '+e.low.toFixed(2)+' — '+e.high.toFixed(2),e.reason??'Completed candle range transition','Entry: recheck independent WMA12 / EMA21; not authorized'].join('\n');
}
