import {computeIndicatorBundle,calcWma,evaluateMaZone} from './indicators.mjs';
import {evaluateStrategySignal} from './strategies26.mjs';
export function dashboardSnapshot(candles,{tf='15m',market='BTCUSD',mtf={}}={}){
 if(candles.length<200)throw Error('INSUFFICIENT_WARMUP');
 const b=computeIndicatorBundle(candles),i=candles.length-1,c=candles[i],p=candles[i-1];
 const high=calcWma(candles.map(x=>x.high),12),low=calcWma(candles.map(x=>x.low),12);
 const ma={WMA12H:high[i],WMA12:b.wma12[i],WMA12L:low[i],WMA144:b.wma144[i],EMA21:b.ema21[i],EMA50:b.ema50[i],EMA200:b.ema200[i],VWAP:b.dailyVwap[i]};
 const orb=b.orbByIndex[i],signal=evaluateStrategySignal('S01',{i,candles,...b,orb});
 const zone=evaluateMaZone(c.close,b.wma12[i],b.ema21[i]),atr=b.atr14[i],risk=atr*1.5;
 const side=signal.action==='BUY'&&zone.allowedSide==='LONG'?1:signal.action==='SELL'&&zone.allowedSide==='SHORT'?-1:0;
 return {account:'ASSTRADES',researchOnly:true,autoOrders:false,telegramLive:false,market,tf,candle:c,previousHigh:p.high,previousLow:p.low,ma,direction:Object.fromEntries(Object.entries(ma).map(([k,v])=>[k,!Number.isFinite(v)?'UNAVAILABLE':c.close>v?'ABOVE':c.close<v?'BELOW':'AT'])),zone,signal,orb:orb?{...orb,mid:(orb.high+orb.low)/2}:null,rsi:b.rsi14[i],adx:b.adx14[i],atr,volume:c.volume,volumeSma20:b.volSma20[i],volumeRatio:b.volSma20[i]>0?c.volume/b.volSma20[i]:null,mtf,plan:side&&risk>0?{status:'RESEARCH_CANDIDATE',entry:c.close,sl:c.close-side*risk,targets:[1,2,3,5].map(r=>c.close+side*risk*r),exit:'Opposite completed WMA12 crossover'}:{status:'WAIT',entry:null,sl:null,targets:[]},series:{...b,wma12High:high,wma12Low:low}};
}
export function heikinAshi(candles){let prev;return candles.map(c=>{const close=(c.open+c.high+c.low+c.close)/4,open=prev?(prev.open+prev.close)/2:(c.open+c.close)/2;return prev={...c,open,close,high:Math.max(c.high,open,close),low:Math.min(c.low,open,close)};});}
