import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {cycleStore} from '../src/github/signalCycleStore.mjs';

const closed=1800000000000;
const span=300000;
const now=closed+span*30;

function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(readFileSync(
  'migrations/0018_signal_cycles.sql','utf8'
 ));

 const db={
  prepare(query){
   const stmt=sql.prepare(query);
   return {
    bind(...args){
     return {
      run:()=>stmt.run(...args),
      first:()=>stmt.get(...args)??null,
      all:()=>({results:stmt.all(...args)})
     };
    }
   };
  },
  async batch(statements){
   sql.exec('BEGIN');
   try{
    const results=statements.map(s=>s.run());
    sql.exec('COMMIT');
    return results;
   }catch(e){
    sql.exec('ROLLBACK');
    throw e;
   }
  }
 };

 return {sql,db,store:cycleStore(db)};
}

function plan(side='BUY'){
 const d=side==='BUY'?1:-1;
 return {
  side,frame:'5m',closed,
  entry:90000,
  stop:90000-d*300,
  target:90000+d*900
 };
}

for(const side of ['BUY','SELL']){
 test('629 persistent cycle '+side,async()=>{
  const {sql,db,store}=fixture();

  try{
   const p=plan(side);

   await db.batch(store.entryStatements(
    'BTCUSD',p,now
   ));

   const active=await store.active('BTCUSD');
   assert.equal(active.side,side);
   assert.equal(active.state,'ACTIVE');
   assert.equal(active.tf,'5m');

   await db.batch(store.entryStatements(
    'BTCUSD',p,now
   ));

   assert.equal(
    (await store.timeline(active.cycle_id)).length,1
   );

   const restored=cycleStore(db);
   assert.equal(
    (await restored.active('BTCUSD')).cycle_id,
    active.cycle_id
   );

   const decision={
    action:'TARGET',
    completedPlan:p,
    price:p.target,
    closed:closed+span*18
   };

   await db.batch(restored.completionStatements(
    'BTCUSD',decision,now
   ));

   await db.batch(restored.completionStatements(
    'BTCUSD',decision,now
   ));

   assert.equal(await restored.active('BTCUSD'),null);

   const history=await restored.history('BTCUSD');
   assert.equal(history.length,1);
   assert.equal(history[0].state,'CLOSED');
   assert.equal(history[0].exit_type,'TARGET');

   const events=await restored.timeline(active.cycle_id);
   assert.equal(events.length,2);
   assert.equal(events[0].event_type,side);
   assert.equal(events[1].event_type,'TARGET');
   assert.equal(
    JSON.parse(events[1].details).signalMovement,900
   );
  }finally{
   sql.close();
  }
 });
}

test('629 one active cycle and rollback',async()=>{
 const {sql,db,store}=fixture();

 try{
  const p=plan();

  await db.batch(store.entryStatements(
   'BTCUSD',p,now
  ));

  await assert.rejects(()=>db.batch(
   store.entryStatements('BTCUSD',{
    ...p,closed:closed+span
   },now)
  ));

  const active=await store.active('BTCUSD');
  assert.equal(active.entry_at,closed);

  assert.equal(
   sql.prepare(
    'SELECT count(*) AS n FROM v18_signal_cycles'
   ).get().n,1
  );

  assert.equal(
   (await store.timeline(active.cycle_id)).length,1
  );
 }finally{
  sql.close();
 }
});

test('629 independent market cycles',async()=>{
 const {sql,db,store}=fixture();

 try{
  await db.batch(store.entryStatements(
   'BTCUSD',plan(),now
  ));

  await db.batch(store.entryStatements(
   'ETHUSD',plan('SELL'),now
  ));

  assert.equal(
   (await store.active('BTCUSD')).side,'BUY'
  );

  assert.equal(
   (await store.active('ETHUSD')).side,'SELL'
  );
 }finally{
  sql.close();
 }
});

test('629 first terminal event preserved',async()=>{
 const {sql,db,store}=fixture();

 try{
  const p=plan();

  await db.batch(store.entryStatements(
   'BTCUSD',p,now
  ));

  await db.batch(store.completionStatements(
   'BTCUSD',{
    action:'SL',completedPlan:p,
    price:p.stop,closed:closed+span
   },now
  ));

  await db.batch(store.completionStatements(
   'BTCUSD',{
    action:'TARGET',completedPlan:p,
    price:p.target,closed:closed+span*2
   },now
  ));

  const history=await store.history('BTCUSD');
  assert.equal(history.length,1);
  assert.equal(history[0].exit_type,'SL');

  const events=await store.timeline(history[0].cycle_id);
  assert.equal(events.length,2);
  assert.equal(events[1].event_type,'SL');
 }finally{
  sql.close();
 }
});

for(const side of ['BUY','SELL']){
 test('629 permanent management history '+side,async()=>{
  const {sql,db,store}=fixture();

  try{
   const p=plan(side);
   const d=side==='BUY'?1:-1;

   await db.batch(store.entryStatements('BTCUSD',p,now));

   const active=await store.active('BTCUSD');

   const events=[
    {
     type:side==='BUY'?'STRONG_LONG':'STRONG_SHORT',
     frame:'5m',closed:closed+span,
     price:90000+d*40,managementState:'STRONG'
    },
    {
     type:'WAIT_FOR_EXIT',
     frame:'5m',closed:closed+span*2,
     price:90000+d*10,managementState:'EXIT_WARNING'
    },
    {
     type:'RECOVERY',
     frame:'5m',closed:closed+span*3,
     price:90000+d*45,managementState:'STRONG'
    }
   ];

   await db.batch(store.managementStatements(
    'BTCUSD',p,events,now
   ));

   await db.batch(store.managementStatements(
    'BTCUSD',p,events,now
   ));

   const restored=cycleStore(db);
   const current=await restored.active('BTCUSD');

   assert.equal(current.management_state,'STRONG');
   assert.equal(current.last_event_at,closed+span*3);
   assert.equal(current.entry_price,p.entry);
   assert.equal(current.stop_price,p.stop);
   assert.equal(current.target_price,p.target);

   const history=await restored.timeline(active.cycle_id);

   assert.deepEqual(
    history.map(e=>e.event_type),
    [side,events[0].type,'WAIT_FOR_EXIT','RECOVERY']
   );

   assert.deepEqual(
    history.map(e=>e.candle_at),
    [0,1,2,3].map(i=>closed+i*span)
   );

   assert.ok(history.every(e=>e.detected_at===now));

   const next={
    type:'WAIT_FOR_EXIT',
    frame:'5m',closed:closed+span*4,
    price:90000+d*15,
    managementState:'EXIT_WARNING'
   };

   await db.batch(restored.managementStatements(
    'BTCUSD',{...p,entry:p.entry+d},[next],now
   ));

   assert.equal(
    (await restored.timeline(active.cycle_id)).length,4
   );

   await db.batch(restored.completionStatements(
    'BTCUSD',{
     action:'TARGET',
     completedPlan:p,
     price:p.target,
     closed:closed+span*5
    },now
   ));

   await db.batch(restored.managementStatements(
    'BTCUSD',p,[{
     ...next,closed:closed+span*6
    }],now
   ));

   assert.equal(await restored.active('BTCUSD'),null);

   const finalHistory=await restored.timeline(active.cycle_id);

   assert.equal(finalHistory.length,5);
   assert.equal(finalHistory.at(-1).event_type,'TARGET');

   assert.equal(
    JSON.parse(finalHistory.at(-1).details).signalMovement,900
   );

  }finally{
   sql.close();
  }
 });
}

test('629 invalid management event protection',()=>{
 const {sql,store}=fixture();

 try{
  const p=plan();
  const e={
   type:'STRONG_LONG',
   frame:'5m',
   closed:closed+span,
   price:90040,
   managementState:'STRONG'
  };

  const invalid=[
   {...e,frame:'15m'},
   {...e,closed:closed},
   {...e,closed:closed+1},
   {...e,closed:now+span},
   {...e,price:NaN},
   {...e,price:-1},
   {...e,type:'UNKNOWN'},
   {...e,type:'STRONG_SHORT'},
   {...e,managementState:'NORMAL'}
  ];

  for(const event of invalid){
   assert.throws(
    ()=>store.managementStatements('BTCUSD',p,[event],now),
    /INVALID_MANAGEMENT_EVENT/
   );
  }

  assert.throws(
   ()=>store.managementStatements('BTCUSD',p,[e,e],now),
   /INVALID_MANAGEMENT_EVENT/
  );

 }finally{
  sql.close();
 }
});

for(const side of ['BUY','SELL']){
 test('629 frozen terminal safety '+side,async()=>{
  const {sql,db,store}=fixture();

  try{
   const p=plan(side);
   const d=side==='BUY'?1:-1;

   await db.batch(store.entryStatements('BTCUSD',p,now));

   const active=await store.active('BTCUSD');

   for(const action of ['SL','TARGET']){
    const price=action==='SL'?p.stop:p.target;

    assert.throws(
     ()=>store.completionStatements('BTCUSD',{
      action,completedPlan:p,
      price:price+d,
      closed:closed+span
     },now),
     /INVALID_TERMINAL_PRICE/
    );
   }

   const decision={
    action:'TARGET',
    completedPlan:p,
    price:p.target,
    closed:closed+span*5
   };

   for(const altered of [
    {...p,entry:p.entry+d},
    {...p,stop:p.stop-d},
    {...p,target:p.target+d},
    {...p,entryType:side==='BUY'?'STRONG_LONG':'STRONG_SHORT'}
   ]){
    await db.batch(store.completionStatements(
     'BTCUSD',{
      ...decision,
      completedPlan:altered,
      price:altered.target
     },now
    ));

    assert.equal(
     (await store.active('BTCUSD')).cycle_id,
     active.cycle_id
    );

    assert.equal(
     (await store.timeline(active.cycle_id)).length,1
    );
   }

   await db.batch(store.completionStatements(
    'BTCUSD',decision,now
   ));

   await db.batch(store.completionStatements(
    'BTCUSD',decision,now
   ));

   assert.equal(await store.active('BTCUSD'),null);

   const events=await store.timeline(active.cycle_id);

   assert.equal(events.length,2);
   assert.equal(events.at(-1).event_type,'TARGET');

   assert.equal(
    JSON.parse(events.at(-1).details).signalMovement,900
   );

  }finally{
   sql.close();
  }
 });
}
