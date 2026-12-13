import {planSharedDelivery} from './sharedDelivery.mjs';
import {deliverResearchEvents} from './deliveryLedger.mjs';
import {createDeliverySenders} from './deliverySenders.mjs';
export async function coordinateDelivery({snapshot,previous,ledger,settings,transport,approved=false,nowMs=Date.now()}={}){
 if(approved!==true)return {sent:false,reason:'NOT_APPROVED'};
 if(settings?.account!=='ASSTRADES'||settings.mode!=='GITHUB_ACTIVE'||settings.tf!==snapshot?.tf||settings.researchOnly!==true||settings.autoOrders!==false||settings.liveDelivery!==false)return {sent:false,reason:'INACTIVE_OR_UNSAFE'};
 const events=planSharedDelivery(snapshot,previous,{nowMs});
 if(!events.length)return {sent:false,reason:'NO_CHANGE'};
 const senders=createDeliverySenders(transport);
 const results=await deliverResearchEvents({events,tf:snapshot.tf,ledger,senders,approved:true});
 return {sent:results.some(r=>r.status==='SENT'),results,autoOrders:false,liveDelivery:false};
}
