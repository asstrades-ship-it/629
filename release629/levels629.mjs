export function prices(p,market){
 const fmt=v=>Number.isFinite(v)?v.toFixed(['XRPUSD','SOLUSD'].includes(market)?4:2):'-';
 return [fmt(p.nearestSupports?.[0]?.value),fmt(p.nearestResistances?.[0]?.value)];
}
export function withLevels(text,panels,market,at){
 const rows=['5m','15m','1h','4h','1d','30m','2h','6h','3m','1m'].flatMap(tf=>{
 const p=panels.find(x=>x.tf===tf&&!x.missing&&x.closedAt<=at);
 if(!p)return [];
 const [s,r]=prices(p,market);
 return s==='-'&&r==='-'?[]:[tf.toUpperCase()+' '+s+' / '+r];
 });
 if(!rows.length)return text;
 const title='\n\nNearest support / resistance by timeframe close';
 let out=text+title;
 for(const row of rows){
 if(out.length+row.length+1>1024)break;
 out+='\n'+row;
 }
 return out===text+title?text:out;
}
