import {computeIndicatorBundle,evaluateMaZone} from './indicators.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
export const STATUS_TFS=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
export function timeframeStatus(candles,tf,nowMs=Date.now()){
 const span=RESOLUTION_MS[tf];
 if(!STATUS_TFS.includes(tf))return null;
 const v=validateCandles(candles,{timeframe:tf,nowMs});
 if(!v.ok||v.candles.length<200||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span)return null;
 return statusAt(v.candles,tf,computeIndicatorBundle(v.candles),v.candles.length-1);
}
export function statusAt(rows,tf,b,i){
 if(i<199)return null;
 const c=rows[i],adx=b.adx14[i],wma=b.wma12[i],ema=b.ema21[i];
 if(![adx,wma,ema].every(Number.isFinite))return null;
 const zone=evaluateMaZone(c.close,wma,ema);
 return {tf,ts:c.ts,price:c.close,adx,wma12:wma,ema21:ema,status:adx<20?'CHOPPY':zone.allowedSide==='LONG'?'BULLISH':zone.allowedSide==='SHORT'?'BEARISH':'MIXED'};
}
export function statusTransition(market,previous,current){
 if(!current||!previous||previous.tf!==current.tf||current.ts<=previous.ts||current.status===previous.status)return null;
 return {id:[market,current.tf,current.ts,current.status].join(':'),market,...current,previousStatus:previous.status,entryAuthorized:false};
}
