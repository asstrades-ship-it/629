import {loadProduct09} from './product09.mjs';
import {readMonitor} from './monitorStore.mjs';
import {monitorSettings} from './telegramMonitor.mjs';
import {combinedPreview} from './combinedPreview.mjs';
import {sharedAlertSnapshot,validateSharedSnapshot} from './sharedAlertSnapshot.mjs';
import {backgroundStore} from './backgroundStore.mjs';
import {notificationChannels} from './backgroundSettings.mjs';

// Worker-compatible research scanner. No filesystem, orders or direct delivery.
export async function scanCloud({env,nowMs=Date.now(),fetchFn=fetch,previewFn=combinedPreview,market='BTCUSD',claimed=false,selected}={}){
 if(!env?.CONTROL_DB)throw Error('DB_UNAVAILABLE');
 const store=backgroundStore(env.CONTROL_DB);
 const safe=s=>s?.account==='ASSTRADES'&&s.mode==='CLOUD_ACTIVE'&&s.researchOnly===true&&s.autoOrders===false&&s.liveDelivery===false&&['5m','15m'].includes(s.tf);
 const s=await store.read();
 if(!safe(s))return {scanned:false,reason:'INACTIVE'};
 if(!claimed&&!await store.claim('CLOUD',nowMs))return {scanned:false,reason:'ALREADY_CLAIMED_OR_STOPPED'};
 const current=claimed?s:await store.read();
 if(!safe(current)||current.tf!==s.tf)return {scanned:false,reason:'SETTINGS_CHANGED'};
 let monitorOptions,invalid=false;
 try{monitorOptions=selected??await readMonitor(env);}
 catch{
  invalid=true;
  console.warn('ASSTRADES_INVALID_ALERT_SETTINGS_TELEGRAM_MUTED');
  monitorOptions=monitorSettings();
 }
 // Checkpoint and events are published together. Failed or partial scans
 // must not consume the missing frame's pending closes.
 const prior=await env.CONTROL_DB.prepare("SELECT generated_at,payload FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?").bind(market,s.tf).first();
 const previous=prior?JSON.parse(prior.payload):null;
 if(previous&&(previous.account!=='ASSTRADES'||previous.market!==market||previous.tf!==s.tf||
    previous.autoOrders!==false||previous.researchOnly!==true||previous.liveDelivery!==false))throw Error('INVALID_SNAPSHOT');
 const saved=previous?.fastCloses;
 const lastCloses={...Object.fromEntries(['1m','3m'].map(frame=>[frame,saved?.[frame]??prior?.generated_at??nowMs-300000])),...saved};
 const product=await loadProduct09(market,fetchFn);
 const preview=await previewFn({market,product,tf:s.tf,nowMs,fetchFn,monitorOptions,lastCloses,previousPlan:previous?.researchPlan,previousDirection:previous?.directionCheckpoint??null,previousMissed:previous?.missedEntry??null});
 const snapshot=sharedAlertSnapshot(preview,nowMs);
 if(preview.monitor){
  if(invalid)preview.monitor.muted=true;
  snapshot.fastCloses=preview.monitor.fastCloses;
  snapshot.missedEntry=preview.monitor.missedEntry??null;
  snapshot.directionCheckpoint=preview.monitor.nextDirection??previous?.directionCheckpoint??null;
  snapshot.entryFrame=monitorOptions.signalTf;
  snapshot.entryStrategies=monitorOptions.strategies;
  snapshot.entryChecks=preview.monitor.decision.checks??{};
  snapshot.researchPlan=preview.monitor.decision.plan??null;
  const {action,reason}=preview.monitor.decision;
  snapshot.finalDecision={...snapshot.finalDecision,decision:action,candidate:action,reason:reason??action};
  snapshot.signal={action,reason:reason??action};
  snapshot.summary=preview.monitor.text;
  snapshot.mtfSummary="";
 }
 if(!validateSharedSnapshot(snapshot,{market,tf:s.tf,nowMs:Date.now()}))throw Error('INVALID_SNAPSHOT');
 const final=await store.read();
 if(!safe(final)||final.tf!==s.tf)return {scanned:false,reason:'SETTINGS_CHANGED_AFTER_SCAN'};
 const channels=notificationChannels(final,await store.readNotifications(),'CLOUD');
 return {scanned:true,checkedSettings:final,snapshot,previous,expectedGeneration:prior?.generated_at??null,monitor:preview.monitor,channels,published:false,liveDelivery:false,autoOrders:false};
}
