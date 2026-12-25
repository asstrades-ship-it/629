// All prices use the same quote currency. Signal index is a completed candle.
export function auditEntry({candles,signalIndex,side,stop,target,delayBars=0,maxBars=96,lots=10,contractSize=.001,fx=85,charges=0}){
 if(!Array.isArray(candles)||!Number.isInteger(signalIndex)||signalIndex<0||!Number.isInteger(delayBars)||delayBars<0||!Number.isInteger(maxBars)||maxBars<1||!['BUY','SELL'].includes(side)||![stop,target,lots,contractSize,fx,charges].every(Number.isFinite)||Math.min(stop,target,lots,contractSize,fx)<=0||charges<0)throw Error('INVALID_AUDIT');
 const start=signalIndex+1+delayBars,first=candles[start],sign=side==='BUY'?1:-1;
 if(!first)return {status:'WAIT_HISTORY'};
 const entry=first.open,risk=sign*(entry-stop),reward=sign*(target-entry);
 if(!(risk>0&&reward>0))return {status:'MISSED_OR_INVALID',entry,signalIndex,start};
 let mfe=0,mae=0,exit=null,end=null,reason='OPEN';
 for(let i=start;i<Math.min(candles.length,start+maxBars);i++){
 const c=candles[i];
 const sl=sign===1?c.low<=stop:c.high>=stop,tp=sign===1?c.high>=target:c.low<=target;
 if(sl||tp){exit=sl?(sign*(c.open-stop)<0?c.open:stop):(sign*(c.open-target)>0?c.open:target);end=i;reason=sl?(tp?'AMBIGUOUS_STOP_FIRST':'SL_HIT'):'TARGET_HIT';break;}
 mfe=Math.max(mfe,sign*((sign===1?c.high:c.low)-entry));mae=Math.max(mae,sign*(entry-(sign===1?c.low:c.high)));
 if(i===start+maxBars-1){exit=c.close;end=i;reason='TIME_EXIT';}
 }
 const points=exit===null?null:sign*(exit-entry),net=points===null?null:points*lots*contractSize*fx-charges;
 return {status:reason,side,signalIndex,start,end,entry,stop,target,risk,reward,rr:reward/risk,points,net,mfeBeforeExitBar:mfe,maeBeforeExitBar:mae,day:new Date(first.ts+19800000).toISOString().slice(0,10),chart:candles.slice(Math.max(0,signalIndex-30),end===null?Math.min(candles.length,start+maxBars):end+1),researchOnly:true};
}
export function dailyAudit(entries){
 const days={};
 for(const e of entries){if(!e.day)continue;const d=days[e.day]??={entries:0,closed:0,wins:0,losses:0,net:0,points:0};d.entries++;if(e.net===null||!Number.isFinite(e.net))continue;d.closed++;d.wins+=Number(e.net>0);d.losses+=Number(e.net<0);d.net+=e.net;d.points+=e.points;}
 return days;
}
