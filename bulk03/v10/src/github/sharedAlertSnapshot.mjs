export function sharedAlertSnapshot(preview,nowMs=Date.now()){
 if(preview?.snapshot?.account!=='ASSTRADES'||preview.liveDelivery!==false||preview.snapshot.autoOrders!==false)throw Error('SAFETY_LOCK');
 const s=preview.snapshot;
 if(!Number.isFinite(s.candle?.close)||!Number.isFinite(s.candle?.ts))throw Error('INVALID_SNAPSHOT');
 return {version:1,account:'ASSTRADES',market:s.market,tf:s.tf,candleTs:s.candle.ts,generatedAt:nowMs,price:s.candle.close,marketZone:s.zone,signal:s.signal,finalDecision:preview.finalDecision??null,plans:preview.plans??[],ranges:preview.ranges??[],changes:preview.changes??[],summary:preview.text,mtfSummary:preview.mtfText,chart:preview.chart,researchOnly:true,autoOrders:false,liveDelivery:false};
}
export function snapshotCandleFresh(s,nowMs=Date.now()){
 const span={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000}[s?.tf];
 const t=s?.candleTs;
 return Number.isFinite(span)&&Number.isFinite(t)&&Number.isFinite(nowMs)&&t%span===0&&t+span<=nowMs&&nowMs-(t+span)<=span+60000;
}
export function validateSharedSnapshot(s,{market,tf,nowMs=Date.now(),maxAgeMs=900000}={}){
 return !!(s?.version===1&&s.account==='ASSTRADES'&&s.researchOnly===true&&s.autoOrders===false&&s.liveDelivery===false&&s.market===market&&s.tf===tf&&snapshotCandleFresh(s,nowMs)&&Number.isFinite(s.price)&&Number.isFinite(s.generatedAt)&&s.generatedAt<=nowMs&&nowMs-s.generatedAt<=maxAgeMs);
}
