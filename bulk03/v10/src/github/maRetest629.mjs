// Research-only retest: extend the existing VWAP close-confirmation rule.
export function maRetests629(rows, overlays, indicators, i, span, nowMs){
 const prior=rows[i-1], candle=rows[i];
 if(!prior||!candle||candle.ts-prior.ts!==span||candle.ts+span>nowMs)return [];
 const result=[];
 for(const name of new Set(indicators)){
  const values=overlays[name]?.values;
  const previous=values?.[i-1], value=values?.[i];
  if(![previous,value,prior.close,candle.low,candle.high,candle.close].every(Number.isFinite))continue;
  const epsilon=Number.EPSILON*64*Math.max(1,Math.abs(previous),Math.abs(value),Math.abs(prior.close),Math.abs(candle.close));
  const unchanged=['open','high','low','close'].every(k=>
   Number.isFinite(prior[k])&&Number.isFinite(candle[k])&&Math.abs(prior[k]-candle[k])<=epsilon);
  if(unchanged)continue;
  const long=prior.close-previous>epsilon&&candle.low<=value+epsilon&&candle.close-value>epsilon;
  const short=previous-prior.close>epsilon&&candle.high>=value-epsilon&&value-candle.close>epsilon;
  if(long||short)result.push({indicator:name,value,side:long?'BUY':'SELL',close:candle.ts+span,price:candle.close});
 }
 return result;
}
