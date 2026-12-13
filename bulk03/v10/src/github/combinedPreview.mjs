import {hlcOverlays,overlayPreferences} from '../engine/hlc.mjs';
import {dashboardSnapshot,heikinAshi} from '../engine/dashboardSnapshot.mjs';
import {dashboardText} from './dashboardText.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
import {calcAtr} from '../engine/indicators.mjs';
export async function combinedPreview({market='BTCUSD',tf='15m',chartType='candle',preferences={},fetchFn=fetch,nowMs=Date.now()}={}){
 if(!['BTCUSD','ETHUSD','SOLUSD','XRPUSD','XAUTUSD','SLVONUSD','OILUSD'].includes(market)||!['5m','15m','30m','1h'].includes(tf)||!['candle','ha'].includes(chartType))throw Error('INVALID_SETTINGS');
 async function load(t){const span=RESOLUTION_MS[t];if(!span)throw Error('UNSUPPORTED_TF');const end=Math.floor(nowMs/span)*span;const u=new URL('https://api.india.delta.exchange/v2/history/candles');for(const [k,v] of Object.entries({symbol:market,resolution:t,start:(end-260*span)/1000,end:end/1000-1}))u.searchParams.set(k,v);const r=await fetchFn(u.toString(),{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('UPSTREAM_HTTP_'+r.status);const body=await r.json();const rows=body.result.map(c=>({...c,ts:Number(c.time)*1000})).filter(c=>c.ts<end).sort((a,b)=>a.ts-b.ts);const d=validateCandles(rows,{timeframe:t,nowMs});if(!d.ok||d.candles.length<200||d.candles.at(-1).ts!==end-span)throw Error('INVALID_OR_STALE_HISTORY');return d.candles;}
 const candles=await load(tf),mtf={};
 for(const t of ['5m','15m','30m','1h','4h','1d']){try{const c=t===tf?candles:await load(t);const atr=calcAtr(c).at(-1),price=c.at(-1).close;mtf[t]={atr,low:price-atr,high:price+atr};}catch{mtf[t]=null;}}
 const snapshot=dashboardSnapshot(candles,{market,tf,mtf});
 const overlays=overlayPreferences(hlcOverlays(candles),preferences);
 const hlcText=Object.entries(overlays).filter(([,v])=>v.enabled).map(([k,v])=>{const n=v.values.at(-1);return k+' '+(Number.isFinite(n)?n.toFixed(2)+' | '+(snapshot.candle.close>n?'ABOVE':snapshot.candle.close<n?'BELOW':'AT'):'Unavailable');}).join('\n');
 return {snapshot,text:dashboardText(snapshot)+'\nENABLED HLC OVERLAYS\n'+hlcText,chart:{overlays:Object.fromEntries(Object.entries(overlays).map(([k,v])=>[k,{...v,values:v.values.slice(-60)}])),type:chartType,candles:(chartType==='ha'?heikinAshi(candles):candles).slice(-60),series:Object.fromEntries(Object.entries(snapshot.series).map(([k,v])=>[k,v.slice(-60)]))},liveDelivery:false};
}
