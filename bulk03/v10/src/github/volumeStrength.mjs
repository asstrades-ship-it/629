// Informational only; never blocks or authorizes an entry.
export function volumeStrength(candles,{tf,nowMs=Date.now(),volumeMA='SMA20'}={}){
 const duration={'1m':60000,'3m':180000,'6h':21600000,'1d':86400000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'2h':7200000,'4h':14400000}[tf];
 if(!duration||!Array.isArray(candles))return {status:'WAIT_DATA'};
 const closed=candles.filter(c=>Number.isFinite(c.ts)&&c.ts+duration<=nowMs).slice(-21);
 if(closed.length!==21||closed.some((c,i)=>!Number.isFinite(c.volume)||c.volume<0||(i>0&&c.ts-closed[i-1].ts!==duration)))return {status:'WAIT_DATA'};
 const avg=closed.slice(0,20).reduce((s,c)=>s+c.volume,0)/20;
 if(volumeMA!=='SMA20'&&volumeMA!=='EMA20')return {status:'WAIT_DATA'};
 let baseline=avg;
 if(volumeMA==='EMA20'){
  const history=candles.filter(c=>Number.isFinite(c.ts)&&c.ts+duration<=nowMs).slice(0,-1);
  if(history.length<20||history.some((c,i)=>!Number.isFinite(c.volume)||c.volume<0||(i>0&&c.ts-history[i-1].ts!==duration)))return {status:'WAIT_DATA'};
  baseline=history.slice(0,20).reduce((s,c)=>s+c.volume,0)/20;
  for(const c of history.slice(20))baseline+=(c.volume-baseline)*2/21;
 }
 if(baseline<=0)return {status:'WAIT_DATA'};
 const ratio=closed[20].volume/baseline;
 return {status:'OK',tf,candleTs:closed[20].ts,ratio,averageVolume:baseline,volumeMA,strength:ratio<0.8?'WEAK':ratio<1.2?'NORMAL':ratio<1.5?'STRONG':'VERY_STRONG',informationalOnly:true};
}
