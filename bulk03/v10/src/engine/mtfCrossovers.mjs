import {commonVwap,applyCommonVwap} from './commonVwap.mjs';
import {computeIndicatorBundle} from './indicators.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
import {STATUS_TFS} from './mtfStatus.mjs';
export const MA_PAIRS=[['wma12','wma144'],['wma12','ema21'],['wma12','ema50'],['wma12','ema200'],['wma12','dailyVwap'],['ema21','ema50'],['ema21','ema200'],['ema50','ema200']];
export function maCrossovers(market,tf,candles,nowMs=Date.now(),reference){
 if(!STATUS_TFS.includes(tf))return [];
 const v=validateCandles(candles,{timeframe:tf,nowMs}),span=RESOLUTION_MS[tf];
 if(!v.ok||v.candles.length<201||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span)return [];
 reference??=commonVwap(tf==='5m'?v.candles:[],nowMs);
 const b=applyCommonVwap(computeIndicatorBundle(v.candles),reference,v.candles,span,nowMs);
 return crossoversAt(market,tf,v.candles,b,v.candles.length-1);
}
export function crossoversAt(market,tf,rows,b,i){
 if(i<200)return [];
 const c=rows[i],p=rows[i-1];
 return MA_PAIRS.flatMap(([a,z])=>{
 if(z==='dailyVwap'&&Math.floor(c.ts/86400000)!==Math.floor(p.ts/86400000))return [];
 const x=b[a][i-1],y=b[z][i-1],u=b[a][i],w=b[z][i];
 if(![x,y,u,w].every(Number.isFinite))return [];
 const direction=x<=y&&u>w?'ABOVE':x>=y&&u<w?'BELOW':null;
 return direction?[{id:[market,tf,c.ts,a,z,direction].join(':'),market,tf,ts:c.ts,price:c.close,pair:[a,z],values:[u,w],direction,entryAuthorized:false}]:[];
 });
}
