import {hasOutbox,drain} from './telegramOutbox.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {snapshotApi} from './snapshotApi.mjs';
import {readMonitor} from './monitorStore.mjs';
import {actionableAlert,enabledAlertPhoto} from './alertOutputPolicy.mjs';
import {scanCloud} from './cloudScanner.mjs';
import {backgroundStore} from './backgroundStore.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
import {deliveryLedger} from './deliveryLedger.mjs';
import {coordinateDelivery} from './deliveryCoordinator.mjs';
import {deliverCombined629} from './combinedDelivery629.mjs';
import {freshEntry} from './freshEntry629.mjs';

// Explicit readiness lock: no transport is enabled merely by deploying this module.
// The normal slot claim deduplicates retries. This separate expiring lease
// excludes another slot while a slow multi-market invocation is running.
async function lease09(db,now){
 const id='629:cloud:scanner:lease';
 const row=await db.prepare(`INSERT INTO v10_background_events(account,event_id,created_at)
  SELECT 'ASSTRADES',?,? WHERE EXISTS(SELECT 1 FROM v10_background_settings WHERE account='ASSTRADES' AND mode='CLOUD_ACTIVE')
  ON CONFLICT(account,event_id) DO UPDATE SET created_at=excluded.created_at
  WHERE v10_background_events.created_at<=?`).bind(id,now,now-300000).run();
 if(row.meta?.changes!==1)return null;
 return ()=>db.prepare("DELETE FROM v10_background_events WHERE account='ASSTRADES' AND event_id=? AND created_at=?").bind(id,now).run();
}
export async function cloudScheduled(controller,env,ctx,{scan=scanCloud,log=console,transportFactory=cloudTransport}={}){
 const task=(async()=>{
  let stage='SCAN';
  try{
   if(env.CLOUD_SCAN_READY!=='true')return {scanned:false,reason:'NOT_READY'};
   const nowMs=Date.now();
   // Do not load monitor preferences, acquire a lease or drain outbox when inactive.
   if(scan===scanCloud&&(await backgroundStore(env.CONTROL_DB).read()).mode!=='CLOUD_ACTIVE')return {scanned:false,reason:'INACTIVE'};
   const selected=scan===scanCloud?await readMonitor(env):null;
   const markets=selected?.markets??['BTCUSD'];
   if(!markets.length)return {scanned:false,reason:'NO_MARKETS'};
   const release=selected?await lease09(env.CONTROL_DB,nowMs):null;
   if(selected&&!release)return {scanned:false,reason:'ALREADY_CLAIMED_OR_STOPPED'};
   try{
   if(selected&&!await backgroundStore(env.CONTROL_DB).claim('CLOUD',nowMs))
    return {scanned:false,reason:'ALREADY_CLAIMED_OR_STOPPED'};
   let queued=false,recovery;
   if(env.CONTROL_DB?.prepare&&env.CLOUD_DELIVERY_READY==='true'){
    queued=await hasOutbox(env.CONTROL_DB);
    if(queued){
     const db=env.CONTROL_DB;
     const pending=await db.prepare("SELECT id FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('READY','SENDING') LIMIT 1").first();
     if(pending)recovery=await drain(db,await transportFactory(env,{telegram:true,mobile:false}),Date.now(),env);
    }
   }
   const outcomes=[];
   for(const market of markets){
    const start=Date.now();
    stage='SCAN';
    try{
     const expired=()=>Date.now()>=nowMs+300000;
     if(expired()){outcomes.push({market,scanned:false,reason:'EXPIRED_SLOT'});continue}
     let requests=0;
     const fetchFn=(url,options)=>{requests++;return fetch(url,options)};
     const result=await scan({env,market,claimed:!!selected,selected,nowMs,fetchFn});
     if(expired()){outcomes.push({market,scanned:false,reason:'EXPIRED_SLOT'});continue}
     const scanMs=Date.now()-start;
     if(!result.scanned){outcomes.push({...result,market});continue;}
   stage='PUBLISH';
   const store=backgroundStore(env.CONTROL_DB);
   const settings=result.checkedSettings??await store.read();
   if(settings.mode!=='CLOUD_ACTIVE'||settings.tf!==result.snapshot.tf)return {scanned:false,reason:'SETTINGS_CHANGED_BEFORE_PUBLISH'};
   const channels=result.channels??notificationChannels(settings,await store.readNotifications(),'CLOUD');
   // A disabled market must stay silent even if settings changed during the scan.
   const latestMonitor=selected?await readMonitor(env):null;
   const muted=result.monitor?.muted||!actionableAlert(result.monitor?.decision?.action??result.snapshot?.signal?.action)||(latestMonitor&&!latestMonitor.markets.includes(market));
   const deliveryMonitor=result.monitor?.report&&latestMonitor?{...result.monitor,report:{...result.monitor.report,charts:(result.monitor.report.charts??[]).filter(c=>enabledAlertPhoto(c,latestMonitor))}}:result.monitor;
   const report=!latestMonitor&&queued&&env.CLOUD_DELIVERY_READY==='true'&&channels.telegram&&!muted&&!deliveryMonitor?.report?.silent?{...deliveryMonitor.report,action:result.monitor?.decision?.action??result.snapshot?.signal?.action}:null;
   const response=await snapshotApi(new Request('https://629.asstrades.workers.dev/background/snapshot',{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(result.snapshot)}),env,'CLOUD',result.expectedGeneration,report);
   if(!response.ok){log.error(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',stage,status:response.status}));outcomes.push({scanned:true,published:false,reason:'PUBLISH_REJECTED'});continue;}
   stage='DELIVERY';
   let delivery={sent:false,reason:'TRANSPORT_NOT_READY'};
   if(latestMonitor){
    // Production native Cloudflare and GitHub share exact event identities,
    // event-time charts, sender, compact wording and delivery claims.
    // Existing legacy outbox rows are drained above; do not enqueue new
    // duplicate primary reports alongside the new combined sender.
    if(!expired()&&env.CLOUD_DELIVERY_READY==='true'){
     const final=await store.read(),prefs=notificationChannels(final,await store.readNotifications(),'CLOUD');
     const finalMonitor=await readMonitor(env);
     if(final.mode==='CLOUD_ACTIVE'&&final.tf===result.snapshot.tf&&finalMonitor.markets.includes(market)&&!result.monitor?.muted){
      const active={telegram:channels.telegram&&prefs.telegram,mobile:channels.mobile&&prefs.mobile};
      const primary=freshEntry(result.monitor,Date.now());
      const ledger=deliveryLedger(env.CONTROL_DB,'CLOUD');
      if(active.telegram||active.mobile){
       const transport=await transportFactory(env,active);
       if(primary&&active.mobile){
        const identity=e=>({...e,id:['ASSTRADES-V10',market,'ENTRY',primary.frame,primary.closed,primary.action,e.channel].join(':')});
        const mobileLedger={claim:(e,t)=>ledger.claim(identity(e),t),finish:(e,ok)=>ledger.finish(identity(e),ok)};
        delivery=await coordinateDelivery({monitor:deliveryMonitor,snapshot:result.snapshot,previous:null,ledger:mobileLedger,settings:final,transport,channels:{mobile:true,telegram:false},approved:true,automatic:true,provider:'CLOUD'});
       }
       const batch=await deliverCombined629({monitor:result.monitor,snapshot:result.snapshot,prefs:finalMonitor,settings:final,transport,ledger,channels:active,provider:'CLOUD',deliver:coordinateDelivery,primary,deadline:nowMs+300000});
       delivery={...delivery,sent:delivery.sent||batch.sent,results:[...(delivery.results??[]),...batch.results]};
      }
     }
    }
   }else{
    // Compatibility for scanner adapters that do not provide monitor settings.
   if(!muted&&!result.monitor?.report?.silent&&env.CLOUD_DELIVERY_READY==='true'&&typeof transportFactory==='function'&&(channels.mobile||channels.telegram)){
    const transport=await transportFactory(env,channels);
    const latest=await store.read();
    const prefs=notificationChannels(latest,await store.readNotifications(),'CLOUD');
    delivery=await coordinateDelivery({monitor:deliveryMonitor,snapshot:result.snapshot,previous:result.previous,settings:latest,channels:{mobile:channels.mobile&&prefs.mobile,telegram:!queued&&channels.telegram&&prefs.telegram},transport,ledger:deliveryLedger(env.CONTROL_DB,'CLOUD'),approved:true,automatic:true,provider:'CLOUD'});
    if(report&&prefs.telegram&&recovery?.status!=='RETRY'){
     const sent=await drain(env.CONTROL_DB,transport,Date.now(),env);
     delivery={...delivery,sent:delivery.sent||sent.status==='SENT',results:[...(delivery.results??[]),sent],reason:sent.status};
    }
   }
   }

   if(recovery)log.log(JSON.stringify({component:'ASSTRADES_RECOVERY',status:recovery.status}));
   log.log(JSON.stringify({component:'ASSTRADES_CLOUD_CRON',scanned:true,published:true,sent:delivery.sent===true,reason:delivery.reason??null,results:(delivery.results??[]).map(r=>({channel:r.channel,status:r.status,errorCode:r.errorCode??null,...(r.telegramDiagnostic?{telegramDiagnostic:r.telegramDiagnostic}:{}),...(r.telegramParts?{telegramParts:r.telegramParts}:{})})),autoOrders:false}));
        const diagnostics={market,scanMs,elapsedMs:Date.now()-start,plannedImages:result.monitor?.report?.charts?.length??0,
       timing:'wall_ms',dataRequests:requests,cpuMs:null,memoryBytes:null,wait:result.monitor?.dataReasons};
     log.log(JSON.stringify({component:'629_MARKET_SCAN',...diagnostics}));
     outcomes.push({...result,market,published:true,delivery,diagnostics});
    }catch(e){
     const reason=e.waitReason??'MARKET_SCAN_FAILED';
     log.error(JSON.stringify({component:'ASSTRADES_MARKET_SCAN_FAILED',market,stage,reason}));
     outcomes.push({market,scanned:false,reason});
    }
   }
   return outcomes.length===1?outcomes[0]:{scanned:outcomes.some(x=>x.scanned),markets:outcomes,autoOrders:false};
   }finally{if(release)await release()}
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
