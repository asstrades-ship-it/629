import {cloudTransport} from './cloudTransport.mjs';
import {snapshotApi} from './snapshotApi.mjs';
import {scanCloud} from './cloudScanner.mjs';
import {backgroundStore} from './backgroundStore.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {deliveryLedger} from './deliveryLedger.mjs';
import {coordinateDelivery} from './deliveryCoordinator.mjs';

// Explicit readiness lock: no transport is enabled merely by deploying this module.
export async function cloudScheduled(controller,env,ctx,{scan=scanCloud,log=console,transportFactory=cloudTransport}={}){
 const task=(async()=>{
  try{
   if(env.CLOUD_SCAN_READY!=='true')return {scanned:false,reason:'NOT_READY'};
   const result=await scan({env});
   if(!result.scanned)return result;
   const store=backgroundStore(env.CONTROL_DB);
   const settings=await store.read();
   if(settings.mode!=='CLOUD_ACTIVE'||settings.tf!==result.snapshot.tf)return {scanned:false,reason:'SETTINGS_CHANGED_BEFORE_PUBLISH'};
   const response=await snapshotApi(new Request('https://delta-monitor-pro-v10.asstrades.workers.dev/background/snapshot',{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(result.snapshot)}),env,'CLOUD');
   if(!response.ok)return {scanned:true,published:false,reason:'PUBLISH_REJECTED'};
   const channels=notificationChannels(settings,await store.readNotifications(),'CLOUD');
   let delivery={sent:false,reason:'TRANSPORT_NOT_READY'};
   if(env.CLOUD_DELIVERY_READY==='true'&&typeof transportFactory==='function'&&(channels.mobile||channels.telegram)){
    const transport=await transportFactory(env,channels);
    const latest=await store.read();
    const prefs=notificationChannels(latest,await store.readNotifications(),'CLOUD');
    delivery=await coordinateDelivery({snapshot:result.snapshot,settings:latest,channels:{mobile:channels.mobile&&prefs.mobile,telegram:channels.telegram&&prefs.telegram},transport,ledger:deliveryLedger(env.CONTROL_DB,'CLOUD'),approved:true,automatic:true,provider:'CLOUD'});
   }
   log.log(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',scanned:true,published:true,sent:delivery.sent===true,reason:delivery.reason??null,autoOrders:false}));
   return {...result,published:true,delivery};
  }catch{
   log.error('ASSTRADES_CLOUD_CRON_FAILED');
   throw Error('CLOUD_SCAN_FAILED');
  }
 })();
 if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);
 return task;
}
