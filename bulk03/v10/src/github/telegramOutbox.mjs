import {cleanTelegramText629} from './telegramText629.mjs';
import {telegramClient,confirmed} from './telegramClient.mjs';
import {quietTime} from '../engine/studies.mjs';
import {readMonitor} from './monitorStore.mjs';
import {queuedAlertAction,enabledAlertPhoto} from './alertOutputPolicy.mjs';

const ttl=30*60000;
const active="EXISTS(SELECT 1 FROM v10_background_settings b JOIN v12_notification_settings n ON n.account=b.account WHERE b.account='ASSTRADES' AND b.mode='CLOUD_ACTIVE' AND b.tf=v16_telegram_outbox.tf AND n.automatic=1 AND n.telegram=1)";
export async function hasOutbox(db){
 return !!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='v16_telegram_outbox'").first();
}
// Runs inside the same D1 batch as the guarded publication. A rejected
// publication must never enqueue a report.
export function enqueue(db,s,report){
 // Preserve scan keys for periodic WAIT reports. A delayed or
 // cross-frame event needs the original signal identity across recovery scans.
 const key=report.eventKey??(s.tf+':'+s.candleTs);
 const id='ASSTRADES-V10:'+s.market+':'+key+':report';
 return db.prepare(`INSERT INTO v16_telegram_outbox(account,id,tf,created,due,state,payload)
 SELECT 'ASSTRADES',?,?,?,?,'READY',? FROM v10_latest_snapshot
 WHERE account='ASSTRADES' AND market=? AND tf=? AND generated_at=?
 ON CONFLICT(id) DO NOTHING`).bind(id,s.tf,s.generatedAt,s.generatedAt,JSON.stringify(report),s.market,s.tf,s.generatedAt);
}

export async function drain(db,transport,now=Date.now(),env={}){
 const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
 const result=status=>({channel:'telegram',status});
 await run("DELETE FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('DONE','FAILED') AND created<?",now-86400000);
 // A crash in a write leaves its outcome unknowable. Never replay that part.
 await run("UPDATE v16_telegram_outbox SET state='UNCERTAIN',payload='' WHERE account='ASSTRADES' AND state='SENDING' AND due<?",now-120000);
 await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND state='READY' AND created<?",now-ttl);
 const settings=await readMonitor({...env,CONTROL_DB:db});
 if(quietTime(settings,now))return result('MUTED');
 if(!settings.markets.length)return result('MUTED');
 const allowed=settings.markets.map(()=>'id LIKE ?').join(' OR ');
 const row=await db.prepare(`SELECT * FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state='READY'
  AND due<=? AND (${allowed}) AND ${active} ORDER BY created LIMIT 1`)
  .bind(now,...settings.markets.map(m=>'ASSTRADES-V10:'+m+':%')).first();
 if(!row)return result('EMPTY');
 const {id}=row;
 const job=JSON.parse(row.payload);
 // Quarantine legacy WAIT/status jobs without touching snapshots or other accounts.
 if(!queuedAlertAction(job)){
  await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=?",id,row.part);
  return result('FAILED');
 }
 const client=telegramClient(transport);
 if(job.charts?.some(c=>c.market&&c.market!==id.split(':')[1]))return result('MARKET_MISMATCH');
 const parts=[...job.messages,...job.charts];
 // Legacy text fallbacks must never run after a rejected WAIT photo.
 if(row.fallback||row.part>=parts.length){
  await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=?",id,row.part);
  return result('FAILED');
 }
 let verified=false;
 for(let i=row.part;i<parts.length;i++){
  const photo=typeof parts[i]!=='string';
  // The settings are authoritative at delivery, including for retries.
  const current=await readMonitor({...env,CONTROL_DB:db});
  if(!current.markets.includes(id.split(':')[1])||quietTime(current,now))return result('MUTED');
  if((photo&&!enabledAlertPhoto(parts[i],current))||(!photo&&current.telegramText===false)){
   const next=i+1,state=next===parts.length?'DONE':'READY';
   const saved=await run(`UPDATE v16_telegram_outbox SET state=?,part=?,attempts=0,payload=CASE WHEN ?='READY' THEN payload ELSE '' END
    WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=? AND ${active}`,state,next,state,id,i);
   if(!saved.meta.changes)return result('SKIPPED');
   if(state==='DONE')return result('DONE');
   continue;
  }
  const claim=await run(`UPDATE v16_telegram_outbox SET state='SENDING',due=? WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=? AND due<=? AND ${active}`,now,id,i,now);
  if(!claim.meta.changes)return result('SKIPPED');
  let state='READY',next=i+1,attempts=0,due=now;
  try{
   if(!verified){await client.verify();verified=true;}
   const msg=photo?await client.photo(parts[i]):await client.text(cleanTelegramText629(parts[i]));
   if(!confirmed(msg,photo))throw Object.assign(Error('NO_RECEIPT'),{uncertain:true});
  }catch(e){
   if(e.uncertain)state='UNCERTAIN';
   else if(e.retry&&(i!==row.part||row.attempts<2)){
    attempts=i===row.part?row.attempts+1:1;
    next=i;
    due=now+Math.max(30000*2**attempts,e.delay||0);
   }else state='FAILED';
  }
  if(state==='FAILED'||state==='UNCERTAIN')next=i;
  if(state==='READY'&&next>=parts.length)state='DONE';
  const saved=await run(`UPDATE v16_telegram_outbox SET state=?,part=?,attempts=?,due=?,fallback=0,payload=CASE WHEN ?='READY' THEN payload ELSE '' END
   WHERE account='ASSTRADES' AND id=? AND state='SENDING' AND part=?`,state,next,attempts,due,state,id,i);
  if(!saved.meta.changes)return result('UNCERTAIN');
  if(state!=='READY')return result(state==='DONE'?'SENT':state);
  if(next===i)return result('RETRY');
 }
 return result('EMPTY');
}
