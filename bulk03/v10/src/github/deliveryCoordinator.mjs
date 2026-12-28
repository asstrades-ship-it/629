import {planSharedDelivery} from './sharedDelivery.mjs';
import {deliverResearchEvents} from './deliveryLedger.mjs';
import {createDeliverySenders} from './deliverySenders.mjs';
export function lifecycleDeliveryRetry629(monitor){
 const action=monitor?.decision?.action,key=monitor?.report?.eventKey??'';
 return (['BUY','SELL'].includes(action)&&/^\w+:\d+$/.test(key))||
  (['EXIT','SL','TARGET'].includes(action)&&!!monitor?.decision?.completedPlan&&key.match(/^\w+:\d+:(EXIT|SL|TARGET)$/)?.[1]===action);
}
export async function coordinateDelivery({monitor,snapshot,previous,ledger,settings,transport,approved=false,channels,automatic=false,provider='GITHUB',nowMs=Date.now()}={}){
 if(approved!==true)return {sent:false,reason:'NOT_APPROVED'};
 if(!['GITHUB','CLOUD'].includes(provider))return {sent:false,reason:'INVALID_PROVIDER'};
 if(settings?.account!=='ASSTRADES'||settings.mode!==provider+'_ACTIVE'||settings.tf!==snapshot?.tf||settings.researchOnly!==true||settings.autoOrders!==false||settings.liveDelivery!==false)return {sent:false,reason:'INACTIVE_OR_UNSAFE'};
 const events=planSharedDelivery(snapshot,previous,{nowMs,monitor}).filter(e=>!channels||(e.channel==='push'?channels.mobile===true:channels.telegram===true)).map(e=>automatic?(e.channel==='push'?{...e,payload:{...e.payload,title:e.payload.title.replace(/ASSTRADES V\d+ TEST/,'ASSTRADES V12 AUTO RESEARCH')}}:{...e,messages:e.messages.map(m=>m.replace('RESEARCH TEST — NOT A LIVE SIGNAL','AUTOMATIC RESEARCH — NOT A LIVE SIGNAL').replace(/ASSTRADES V\d+ TEST/g,'ASSTRADES V12 AUTO RESEARCH'))}):e);
 if(!events.length)return {sent:false,reason:'NO_CHANGE'};
 const entryDelivery=lifecycleDeliveryRetry629(monitor);
 const senders=createDeliverySenders({...transport,entryDelivery,compactDelivery:monitor?.report?.compact629===true,testMode:!automatic,charts:monitor?.report?.charts??monitor?.charts,chart:snapshot.chart});
 const results=await deliverResearchEvents({events,tf:snapshot.tf,ledger,senders,approved:true});
 return {sent:results.some(r=>r.status==='SENT'),results,autoOrders:false,liveDelivery:false};
}
