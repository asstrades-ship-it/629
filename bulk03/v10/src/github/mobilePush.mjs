import {chartUrl} from './chartUrl.mjs';
import {decisionText} from './strategyDecision.mjs';
export function mobilePushPayload(s){
 if(s?.account!=='ASSTRADES'||s.researchOnly!==true||s.autoOrders!==false||s.liveDelivery!==false||!['5m','15m'].includes(s.tf)||!['BTCUSD','ETHUSD'].includes(s.market)||!Number.isFinite(s.candleTs)||!Number.isFinite(s.price))throw Error('INVALID_SNAPSHOT');
 const raw=typeof s.signal==='string'?s.signal:s.signal?.action;
 const action=['BUY','SELL','WAIT','SL','EXIT','TARGET','MIXED','CHOPPY'].includes(raw)?raw:'WAIT';
 return {title:'ASSTRADES V11 TEST | '+s.market+' | '+s.tf+' | '+decisionText(s).decision,body:decisionText(s).text,data:{url:chartUrl(s)},tag:'ASSTRADES-V10:'+s.market+':'+s.tf+':'+s.candleTs+':'+action};
}
export async function sendMobilePushTest({snapshot,subscription,sendNotification,approved=false}){
 if(approved!==true)throw Error('TEST_NOT_APPROVED');
 if(typeof sendNotification!=='function'||!subscription?.endpoint||!subscription?.keys?.p256dh||!subscription?.keys?.auth)throw Error('INVALID_PUSH_CONFIG');
 const payload=mobilePushPayload(snapshot);
 await sendNotification(subscription,JSON.stringify(payload),{TTL:120});
 return {testDeliveredToPushService:true,tag:payload.tag,liveDelivery:false,autoOrders:false};
}
