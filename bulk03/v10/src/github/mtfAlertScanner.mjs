import {commonVwap} from '../engine/commonVwap.mjs';
import {STATUS_TFS,timeframeStatus,statusTransition} from '../engine/mtfStatus.mjs';
import {maCrossovers} from '../engine/mtfCrossovers.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
export async function scanMtf({market='BTCUSD',timeframes=STATUS_TFS,ledger,fetchFn=fetch,nowMs=Date.now()}={}){
 if(!ledger||typeof ledger.read!=='function'||typeof ledger.commit!=='function')throw Error('DURABLE_LEDGER_REQUIRED');
 if(!/^[A-Z0-9]{3,20}$/.test(market))throw Error('INVALID_MARKET');
 let reference;
 async function history(tf){
   const span=RESOLUTION_MS[tf],end=Math.floor(nowMs/span)*span;
   const u=new URL('https://api.india.delta.exchange/v2/history/candles');
   for(const [k,v] of Object.entries({symbol:market,resolution:tf,start:(end-(tf==='5m'?500:260)*span)/1000,end:end/1000-1}))u.searchParams.set(k,v);
   const r=await fetchFn(u.toString(),{signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('UPSTREAM_HTTP_'+r.status);
   const body=await r.json();
   return body.result.map(c=>({...c,ts:Number(c.time)*1000})).filter(c=>c.ts<end).sort((a,b)=>a.ts-b.ts);
 }
 const results=[];
 for(const tf of new Set(timeframes)){
  if(!STATUS_TFS.includes(tf))throw Error('INVALID_TIMEFRAME');
  const key='ASSTRADES:'+market+':'+tf,span=RESOLUTION_MS[tf],end=Math.floor(nowMs/span)*span;
  try{
   const previous=await ledger.read(key);
   if(previous?.ts===end-span){results.push({tf,skipped:true});continue;}
   const candles=await history(tf);
   if(tf==='5m')reference=commonVwap(candles,nowMs);
   if(previous&&!reference){
    try{reference=commonVwap(await history('5m'),nowMs);}
    catch{reference=new Map();} // Other MA pairs remain usable.
   }
   const current=timeframeStatus(candles,tf,nowMs);
   if(!current)throw Error('INVALID_OR_STALE_HISTORY');
   const events=previous?[statusTransition(market,previous,current),...maCrossovers(market,tf,candles,nowMs,reference)].filter(Boolean):[];
   const committed=await ledger.commit(key,previous?.ts??null,current,events);
   results.push({tf,current,events:committed?events:[],committed:!!committed});
  }catch(e){results.push({tf,error:String(e.message)});}
 }
 return {account:'ASSTRADES',researchOnly:true,liveDelivery:false,autoOrders:false,results};
}
export function formatMtfEvent(e){
 const f=n=>Number.isFinite(n)?n.toFixed(2):'Unavailable';
 const names={wma12:'WMA12',wma144:'WMA144',ema21:'EMA21',ema50:'EMA50',ema200:'EMA200',dailyVwap:'VWAP'};
 return ['ASSTRADES PRO | '+e.market+' | '+e.tf,new Date(e.ts+RESOLUTION_MS[e.tf]).toLocaleString('en-GB',{timeZone:'Asia/Kolkata'})+' IST (closed)',e.pair?names[e.pair[0]]+' crossed '+e.direction+' '+names[e.pair[1]]:e.previousStatus+' → '+e.status,'Price: USD '+f(e.price),...(e.pair?e.pair.map((p,i)=>names[p]+': '+f(e.values[i])):['WMA12: '+f(e.wma12),'EMA21: '+f(e.ema21),'ADX: '+f(e.adx)]),'Entry: WAIT — independent indicator event'].join('\n');
}
