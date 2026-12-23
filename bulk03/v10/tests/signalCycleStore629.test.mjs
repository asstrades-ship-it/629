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
