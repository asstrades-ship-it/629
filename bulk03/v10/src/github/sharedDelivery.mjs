import {MARKETS} from '../core/constants.mjs';
import {chartUrl} from './chartUrl.mjs';
import {decisionText} from './strategyDecision.mjs';
import {mobilePushPayload} from './mobilePush.mjs';
import {validateSharedSnapshot} from './sharedAlertSnapshot.mjs';
export function matchesTelegramMarket(market,report){
 if(!MARKETS.includes(market)||!Array.isArray(report?.messages)||!Array.isArray(report?.charts))return false;
 const labelled=text=>{
  if(typeof text!=='string')return false;
  const symbols=text.toUpperCase().match(/\b[A-Z0-9]+USD\b/g)??[];
  return symbols.length>0&&symbols.every(symbol=>symbol===market);
 };
 return report.messages.every(labelled)&&report.charts.every(c=>c?.market===market&&labelled(c.caption));
}
export function planSharedDelivery(snapshot,previous,{monitor,nowMs=Date.now()}={}){
 if(!MARKETS.includes(snapshot?.market)||!validateSharedSnapshot(snapshot,{market:snapshot?.market,tf:snapshot?.tf,nowMs})||!['5m','15m'].includes(snapshot.tf))throw Error('INVALID_SNAPSHOT');
 if(previous?.account==='ASSTRADES'&&previous.market===snapshot.market&&previous.tf===snapshot.tf&&previous.candleTs>=snapshot.candleTs)return [];
 const report=monitor?.report;
 if(report&&!matchesTelegramMarket(snapshot.market,report))throw Error('MARKET_MISMATCH');
 if(snapshot.market!=='BTCUSD'){
  if(!report||report.silent||(!report.messages?.length&&!report.charts?.length))return [];
  const key=report.eventKey??(snapshot.tf+':'+snapshot.candleTs);
  return [{channel:'telegram',id:'ASSTRADES-V10:'+snapshot.market+':'+key+':telegram',messages:report.messages??[]}];
 }
  const push=mobilePushPayload(snapshot);
 const comparable=previous?.account==='ASSTRADES'&&previous.market===snapshot.market&&previous.tf===snapshot.tf;
 if(comparable&&previous.candleTs>=snapshot.candleTs)return [];
 if(monitor?.report?.silent===true)return [];
 if(monitor?.report?.silent===false||monitor?.report?.messages?.length&&['BUY','SELL','EXIT','SL','TARGET'].includes(monitor?.decision?.action)){
  const report=monitor.report;
  if(report.eventKey){
   push.tag='ASSTRADES-V10:'+snapshot.market+':'+report.eventKey;
   push.title='ASSTRADES V11 TEST | '+snapshot.market+' | '+(monitor.decision?.completedPlan?.frame??monitor.decision?.plan?.frame??snapshot.tf)+' | '+(monitor.decision?.action??snapshot.signal?.action??'WAIT');
   push.body=report.messages[0]?.split('\n').slice(1,11).join('\n')||push.body;
  }
  const id=push.tag;
  return [
   ...(report.messages.length||report.charts.length?[{channel:'telegram',id:report.eventKey?'ASSTRADES-V10:'+snapshot.market+':'+report.eventKey+':telegram':id+':telegram',messages:report.messages}]:[]),
   {channel:'push',id:id+':push',payload:push}
  ];
 }
 const status=s=>JSON.stringify([s?.marketZone,s?.signal?.action??s?.signal]);
 const changed=comparable&&status(previous)!==status(snapshot);
 const events=Array.isArray(snapshot.changes)?snapshot.changes:[];
 // Keep one notification per scan, including events that reversed before the latest bar.
 const pushTriggered=changed||events.length>0||!!monitor?.fastSummary;
 const telegramTriggered=monitor?monitor.triggered:pushTriggered;
 if(!telegramTriggered&&!pushTriggered)return [];
 const id=push.tag;
 const summary=[decisionText(snapshot).text,monitor?.text,...(monitor?.details===false||monitor?.text===snapshot.summary?[]:[snapshot.summary,snapshot.mtfSummary]),'Open Chart: '+chartUrl(snapshot)].filter(x=>typeof x==='string').join('\n\n');
 const chunks=[];let chunk='';
 for(const line of summary.split('\n')){for(const part of Array.from(line.matchAll(/.{1,3000}/gu),m=>m[0])){if(chunk.length+part.length+1>3500){chunks.push(chunk);chunk='';}chunk+=(chunk?'\n':'')+part;}}
 if(chunk)chunks.push(chunk);
 const final=push.title+'\n'+push.body+'\nOpen Chart: '+chartUrl(snapshot);
 if(chunks.length&&chunks.at(-1).length+final.length+2<=3500)chunks[chunks.length-1]+='\n\n'+final;
 else chunks.push(final);
 if(monitor?.fastSummary)push.body=monitor.fastSummary+"\n"+push.body;
 const deliveries=[{channel:'telegram',id:id+':telegram',messages:chunks.map(x=>'RESEARCH TEST — NOT A LIVE SIGNAL\n'+x)},{channel:'push',id:id+':push',payload:push}];
 return deliveries.filter(e=>e.channel==='telegram'?telegramTriggered:pushTriggered);
}
