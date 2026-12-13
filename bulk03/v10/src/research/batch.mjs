import {MARKETS,STRATEGIES_26,BACKTEST_ENTRY_TIMEFRAMES} from '../core/constants.mjs';
import {validateCandles} from '../core/dataValidator.mjs';
import {getCalendarPeriodRange} from '../core/istTime.mjs';
import {runBacktest} from '../engine/backtester.mjs';
const step=300000;
export async function fetchHistory(market,start,end,fetchFn=fetch){
 if(!MARKETS.includes(market)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start%step||end%step||end<=start||end>Date.now()) throw Error('INVALID_HISTORY_RANGE');
 const candles=[];
 for(let a=start;a<end;a+=500*step){
 const b=Math.min(end,a+500*step);const url=new URL('https://api.india.delta.exchange/v2/history/candles');
 url.search=new URLSearchParams({symbol:market,resolution:'5m',start:String(a/1000),end:String(Math.floor((b-1)/1000))});
 const r=await fetchFn(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(`HTTP_${r.status}`);
 const j=await r.json();if(j.success===false||!Array.isArray(j.result))throw Error('INVALID_API_RESPONSE');
 const rows=j.result.map(c=>({...c,ts:Number(c.time)*1000})).filter(c=>c.ts>=a&&c.ts<b).sort((x,y)=>x.ts-y.ts);
 const v=validateCandles(rows,{timeframe:'5m',nowMs:b,maxStaleMs:0});
 if(!v.ok||v.candles.length!==(b-a)/step||v.candles[0]?.ts!==a)throw Error(`INCOMPLETE_HISTORY:${v.reason}`);
 candles.push(...v.candles);
 }return candles;
}
export function* matrix(markets=MARKETS){for(const market of markets)for(const {id:strategyId} of STRATEGIES_26)for(const timeframe of BACKTEST_ENTRY_TIMEFRAMES)for(const netRr of [3,5])for(const mode of ['OFF','SMA20','EMA20'])yield {market,strategyId,timeframe,netRr,mode};}
export async function runBatch({markets=MARKETS,referenceMs,period='D',periodOffset=-1,specs={},usdInr,multiplier=1,load=fetchHistory,run=runBacktest,onProgress=()=>{}}={}){
 if(!Number.isFinite(referenceMs)||!Number.isFinite(usdInr)||usdInr<=0||![1,1.5,2].includes(multiplier)||markets.some(m=>!MARKETS.includes(m))||new Set(markets).size!==markets.length)throw Error('INVALID_BATCH_SETTINGS');
 const range=getCalendarPeriodRange(period,referenceMs,periodOffset),end=range.endMs,start=range.startMs-3000*step;if(end>referenceMs||referenceMs>Date.now())throw Error('PERIOD_NOT_CLOSED');
 const rows=[];const total=markets.length*624;for(const market of markets){let candles,error;const spec=specs[market];try{if(!spec||!['lotSize','tickSize','contractSizeUsd','marginRate'].every(k=>Number.isFinite(spec[k])&&spec[k]>0)||!['feeRate','slippagePct','fundingRatePer8h'].every(k=>Number.isFinite(spec[k])&&spec[k]>=0))throw Error('CONTRACT_SPEC_REQUIRED');candles=await load(market,start,end);const v=validateCandles(candles,{timeframe:'5m',nowMs:end,maxStaleMs:0});if(!v.ok||v.candles.length!==(end-start)/step||v.candles[0]?.ts!==start)throw Error('INCOMPLETE_HISTORY');candles=v.candles;}catch(e){error=e.message;}
 for(const cfg of matrix([market])){const row={...cfg,multiplier,period,startMs:range.startMs,endMs:end};try{if(error)throw Error(error);const r=run({...cfg,candles5m:candles,referenceMs,period,periodOffset,usdInr,contractSpec:spec,volumeFilter:{enabled:cfg.mode!=='OFF',maType:cfg.mode==='EMA20'?'EMA20':'SMA20',multiplier}});rows.push({...row,status:'OK',totalTrades:r.totalTrades,winRate:r.winRate,netPnlInr:r.netPnlInr,maxDrawdownInr:r.maxDrawdownInr,profitFactor:r.profitFactor,feesInr:r.feesInr,openPositions:r.openPositions});}catch(e){rows.push({...row,status:'WAIT_DATA',reason:e.message});}if(rows.length%24===0||rows.length===total){onProgress({completed:rows.length,total,market});await new Promise(resolve=>setTimeout(resolve,0));}}
 }return rows;
}
export function rank(rows){return rows.filter(r=>r.status==='OK'&&r.totalTrades>0&&r.openPositions===0&&Number.isFinite(r.netPnlInr)).sort((a,b)=>b.netPnlInr-a.netPnlInr||a.maxDrawdownInr-b.maxDrawdownInr);}
export function csv(rows){const keys=[...new Set(rows.flatMap(Object.keys))];const esc=v=>'"'+String(v??'').replace(/^[=+@-](?=\D)/,"'$&").replaceAll('"','""')+'"';return [keys.join(','),...rows.map(r=>keys.map(k=>esc(r[k])).join(','))].join('\n');}
