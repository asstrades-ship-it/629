import {scanCloud} from './cloudScanner.mjs';
import {backgroundStore} from './backgroundStore.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {deliveryLedger} from './deliveryLedger.mjs';
import {coordinateDelivery} from './deliveryCoordinator.mjs';

// Explicit readiness lock: no transport is enabled merely by deploying this module.
export async function cloudScheduled(controller,env,ctx,{scan=scanCloud,log=console,transportFactory}={}){
 const task=(async()=>{
  try{
   if(env.CLOUD_SCAN_READY!=='true')return {scanned:false,reason:'NOT_READY'};
   const result=await scan({env});
   if(!result.scanned)return result;
   const store=backgroundStore(env.CONTROL_DB);
   const settings=await store.read();
   const channels=notificationChannels(settings,await store.readNotifications(),'CLOUD');
   let delivery={sent:false,reason:'TRANSPORT_NOT_READY'};
   if(env.CLOUD_DELIVERY_READY==='true'&&typeof transportFactory==='function'&&(channels.mobile||channels.telegram)){
    const transport=await transportFactory(env,channels);
    const latest=await store.read();
    const prefs=notificationChannels(latest,await store.readNotifications(),'CLOUD');
    delivery=await coordinateDelivery({snapshot:result.snapshot,settings:latest,channels:{mobile:channels.mobile&&prefs.mobile,telegram:channels.telegram&&prefs.telegram},transport,ledger:deliveryLedger(env.CONTROL_DB,'CLOUD'),approved:true,automatic:true,provider:'CLOUD'});
   }
   log.log(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',scanned:true,published:false,sent:delivery.sent===true,reason:delivery.reason??null,autoOrders:false}));
   return {...result,delivery};
  }catch{
   log.error('ASSTRADES_CLOUD_CRON_FAILED');
   throw Error('CLOUD_SCAN_FAILED');
  }
 })();
 if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);
 return task;
}
