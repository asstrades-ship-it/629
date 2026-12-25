export function waitRange({status,candles,ma,tf}){
 if(!['CHOPPY','MIXED'].includes(status)||!candles?.length)return null;
 const c=candles.at(-1),values=Object.values(ma??{}).filter(x=>Number.isFinite(x)&&x>0);
 const recent=candles.slice(-12);
 if(status==='MIXED'&&values.length<2||status==='CHOPPY'&&recent.length<12)return null;
 const high=status==='MIXED'?Math.max(...values):Math.max(...recent.map(x=>x.high));
 const low=status==='MIXED'?Math.min(...values):Math.min(...recent.map(x=>x.low));
 if(![high,low,c.close].every(Number.isFinite)||high<=low||low<=0||c.close<=0)return null;
 return {tf,ts:c.ts,lastTs:c.ts,status,phase:'WAIT',high,low,price:c.close,width:high-low,widthPct:100*(high-low)/c.close,reason:status==='MIXED'?'MA cluster disagreement':'ADX choppy; last 12 completed candles',ma:{...ma}};
}
export function stepWaitRange(saved,c){
 if(!saved||!c||c.ts<=saved.lastTs||!['WAIT','BREAKOUT','BREAKDOWN'].includes(saved.phase))return {state:saved,event:null};
 const s={...saved,lastTs:c.ts,price:c.close};let phase=s.phase;
 if(phase==='WAIT')phase=c.close>s.high?'BREAKOUT':c.close<s.low?'BREAKDOWN':'WAIT';
 else if(phase==='BREAKOUT')phase=c.close<=s.high?'FAILED_BREAKOUT':c.low<=s.high?'RETEST_BUY':phase;
 else if(phase==='BREAKDOWN')phase=c.close>=s.low?'FAILED_BREAKDOWN':c.high>=s.low?'RETEST_SELL':phase;
 s.phase=phase;
 return {state:s,event:phase===saved.phase?null:{id:[s.tf,s.ts,c.ts,phase].join(':'),phase,price:c.close,high:s.high,low:s.low,entryAuthorized:false}};
}
export function formatWaitRange(r){
 if(!r)return 'WAIT RANGE: unavailable';
 const f=x=>x.toFixed(2);
 return [r.tf+' '+r.status+' | '+r.reason,'Range H '+f(r.high)+' / L '+f(r.low)+' | Width '+f(r.width)+' ('+f(r.widthPct)+'%)','Close above '+f(r.high)+' → BUY watch + retest','Close below '+f(r.low)+' → SELL watch + retest','Inside range → WAIT'].join('\n');
}
