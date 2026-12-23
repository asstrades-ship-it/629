import {cycleEntry,cycleCompletion} from './signalCycle.mjs';

export function cycleStore(db){
 if(!db?.prepare||!db?.batch)
  throw Error('CYCLE_DB_UNAVAILABLE');

 function event(c,type,at,price,now){
  const id=[c.cycleId,type,at].join(':');

  return db.prepare(`
   INSERT INTO v18_signal_cycle_events
   (event_id,cycle_id,event_type,candle_at,
    detected_at,price,details)
   SELECT ?,?,?,?,?,?,?
   WHERE EXISTS(
    SELECT 1 FROM v18_signal_cycles
    WHERE cycle_id=?
   )
   ON CONFLICT(event_id) DO NOTHING
  `).bind(id,c.cycleId,type,at,now,price,
   JSON.stringify({autoOrders:false}),c.cycleId);
 }

 function entryStatements(market,plan,now=Date.now()){
  const c=cycleEntry(market,plan);

  if(c.entryAt>now)
   throw Error('FUTURE_CYCLE_ENTRY');

  const state=c.entryType.startsWith('STRONG')
   ?'STRONG':'NORMAL';

  return [
   db.prepare(`
    INSERT INTO v18_signal_cycles
    (account,cycle_id,market,tf,side,
     entry_type,entry_price,stop_price,
     target_price,entry_at,state,
     management_state,last_event_at,updated_at)
    VALUES ('ASSTRADES',?,?,?,?,?,?,?,?,?,
     'ACTIVE',?,?,?)
    ON CONFLICT(cycle_id) DO NOTHING
   `).bind(c.cycleId,c.market,c.tf,c.side,
    c.entryType,c.entry,c.stop,c.target,
    c.entryAt,state,c.entryAt,now),

   event(c,c.side,c.entryAt,c.entry,now)
  ];
 }

 function completionStatements(market,decision,now=Date.now()){
  const c=cycleCompletion(market,decision);

  if(c.exitAt>now)
   throw Error('FUTURE_CYCLE_EXIT');

  return [
   db.prepare(`
    UPDATE v18_signal_cycles
    SET state='CLOSED',exit_type=?,
     exit_price=?,exit_at=?,
     last_event_at=?,updated_at=?
    WHERE cycle_id=? AND state='ACTIVE'
     AND last_event_at<=?
   `).bind(c.exitType,c.exitPrice,c.exitAt,
    c.exitAt,now,c.cycleId,c.exitAt),

   db.prepare(`
    INSERT INTO v18_signal_cycle_events
    (event_id,cycle_id,event_type,candle_at,
     detected_at,price,details)
    SELECT ?,?,?,?,?,?,?
    WHERE EXISTS(
     SELECT 1 FROM v18_signal_cycles
     WHERE cycle_id=? AND state='CLOSED'
      AND exit_type=? AND exit_at=?
      AND exit_price=?
    )
    ON CONFLICT(event_id) DO NOTHING
   `).bind(
    [c.cycleId,c.exitType,c.exitAt].join(':'),
    c.cycleId,c.exitType,c.exitAt,now,
    c.exitPrice,JSON.stringify({
     durationMs:c.durationMs,
     signalMovement:c.signalMovement,
     autoOrders:false
    }),
    c.cycleId,c.exitType,c.exitAt,c.exitPrice
   )
  ];
 }

 async function active(market){
  return db.prepare(`
   SELECT * FROM v18_signal_cycles
   WHERE account='ASSTRADES'
    AND market=? AND state='ACTIVE'
  `).bind(market).first();
 }

 async function history(market,limit=50){
  const n=Math.max(1,Math.min(100,
   Number.isInteger(limit)?limit:50));

  const r=await db.prepare(`
   SELECT * FROM v18_signal_cycles
   WHERE account='ASSTRADES'
    AND market=? AND state='CLOSED'
   ORDER BY exit_at DESC LIMIT ?
  `).bind(market,n).all();

  return r.results??[];
 }

 async function timeline(cycleId){
  const r=await db.prepare(`
   SELECT * FROM v18_signal_cycle_events
   WHERE cycle_id=?
   ORDER BY candle_at,event_id
  `).bind(cycleId).all();

  return r.results??[];
 }

 return {
  entryStatements,
  completionStatements,
  active,history,timeline
 };
}
