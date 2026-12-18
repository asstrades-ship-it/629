import {hasOutbox,drain} from './telegramOutbox.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {snapshotApi} from './snapshotApi.mjs';
import {readMonitor} from './monitorStore.mjs';
import {scanCloud} from './cloudScanner.mjs';
import {backgroundStore} from './backgroundStore.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {deliveryLedger} from './deliveryLedger.mjs';
import {coordinateDelivery} from './deliveryCoordinator.mjs';

// Explicit readiness lock: no transport is enabled merely by deploying this module.
export async function cloudScheduled(controller,env,ctx,{scan=scanCloud,log=console,transportFactory=cloudTransport}={}){
 const task=(async()=>{
  let stage='SCAN';
  try{
   if(env.CLOUD_SCAN_READY!=='true')return {scanned:false,reason:'NOT_READY'};
   let queued=false,recovery;
   if(env.CONTROL_DB?.prepare&&env.CLOUD_DELIVERY_READY==='true'){
    queued=await hasOutbox(env.CONTROL_DB);
    if(queued){
     const db=env.CONTROL_DB;
     const pending=await db.prepare("SELECT id FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('READY','SENDING') LIMIT 1").first();
     if(pending)recovery=await drain(db,await transportFactory(env,{telegram:true,mobile:false}),Date.now(),env);
    }
   }
   const storeForMarkets=backgroundStore(env.CONTROL_DB);
   const controls=await storeForMarkets.readControls();
   const markets=scan===scanCloud?controls.markets:['BTCUSD','ETHUSD'];
   const outcomes=[];
   if(scan===scanCloud){const store=backgroundStore(env.CONTROL_DB);if(!await store.claim('CLOUD',Date.now()))return {scanned:false,reason:'ALREADY_CLAIMED_OR_STOPPED'};}
   for(const market of markets){
   try{
   const result=await scan({env,market,claimed:scan===scanCloud});
   if(!result.scanned){log.log(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',stage,reason:result.reason}));outcomes.push(result);continue;}
   stage='PUBLISH';
   const store=backgroundStore(env.CONTROL_DB);
   const settings=await store.read();
   if(settings.mode!=='CLOUD_ACTIVE'||settings.tf!==result.snapshot.tf)return {scanned:false,reason:'SETTINGS_CHANGED_BEFORE_PUBLISH'};
   const channels=notificationChannels(settings,await store.readNotifications(),'CLOUD');
   const muted=result.monitor?.muted;
   const report=queued&&env.CLOUD_DELIVERY_READY==='true'&&channels.telegram&&!muted&&!result.monitor?.report?.silent?result.monitor?.report:null;
   const response=await snapshotApi(new Request('https://629.asstrades.workers.dev/background/snapshot',{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(result.snapshot)}),env,'CLOUD',result.expectedGeneration,report);
   if(!response.ok){log.error(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',stage,status:response.status}));outcomes.push({scanned:true,published:false,reason:'PUBLISH_REJECTED'});continue;}
   stage='DELIVERY';
   let delivery={sent:false,reason:'TRANSPORT_NOT_READY'};
   if(!muted&&!result.monitor?.report?.silent&&env.CLOUD_DELIVERY_READY==='true'&&typeof transportFactory==='function'&&(channels.mobile||channels.telegram)){
    const transport=await transportFactory(env,channels);
    const latest=await store.read();
    const prefs=notificationChannels(latest,await store.readNotifications(),'CLOUD');
    delivery=await coordinateDelivery({monitor:result.monitor,snapshot:result.snapshot,previous:result.previous,settings:latest,channels:{mobile:channels.mobile&&prefs.mobile,telegram:!queued&&channels.telegram&&prefs.telegram},transport,ledger:deliveryLedger(env.CONTROL_DB,'CLOUD'),approved:true,automatic:true,provider:'CLOUD'});
    if(report&&prefs.telegram&&recovery?.status!=='RETRY'){
     const sent=await drain(env.CONTROL_DB,transport,Date.now(),env);
     delivery={...delivery,sent:delivery.sent||sent.status==='SENT',results:[...(delivery.results??[]),sent],reason:sent.status};
    }
   }
   if(recovery)log.log(JSON.stringify({component:'ASSTRADES_RECOVERY',status:recovery.status}));
   log.log(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',scanned:true,published:true,sent:delivery.sent===true,reason:delivery.reason??null,results:(delivery.results??[]).map(r=>({channel:r.channel,status:r.status,errorCode:r.errorCode??null})),autoOrders:false}));
   outcomes.push({...result,published:true,delivery});
   }catch(e){log.error(JSON.stringify({component:'ASSTRADES_MARKET_SCAN_FAILED',market,stage}));outcomes.push({market,scanned:false,reason:'MARKET_SCAN_FAILED'});}
   }
   return outcomes.length===1?outcomes[0]:{scanned:outcomes.some(x=>x.scanned),markets:outcomes};
  }catch(e){
   const msg=String(e?.message??'');
   const reason=/^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY|INVALID_SNAPSHOT|DB_UNAVAILABLE|INVALID_SETTINGS|UNSUPPORTED_TF)$/.test(msg)?msg:('ERROR_'+(e?.name==='TimeoutError'?'TIMEOUT':e?.name==='TypeError'?'TYPE':'OTHER'));
   log.error(JSON.stringify({component:'ASSTRADES_CLOUD_CRON_FAILED',stage,reason}));
   throw Error('CLOUD_SCAN_FAILED');
  }
 })();
 if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);
 return task;
}
