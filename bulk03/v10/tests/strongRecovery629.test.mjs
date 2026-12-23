import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reportPlan} from '../src/github/reportPlan.mjs';

const source=readFileSync(
 new URL('../src/worker/production-entry.mjs',import.meta.url),
 'utf8'
);
const worker=await import(
 'data:text/javascript;base64,'+
 Buffer.from(source+'\nexport {reportPlan};').toString('base64')
);

for(const side of ['BUY','SELL']){
 test('629 strong warning recovery '+side,()=>{
  const span=300000;
  const d=side==='BUY'?1:-1;
  const rows=Array.from({length:300},(_,i)=>({
   ts:1700000100000+i*span,
   open:90000,
   close:90000,
   high:90010,
   low:89990,
   volume:100
  }));

  const previous={
   side,frame:'5m',entry:90000,
   stop:90000-d*150,
   target:90000+d*450,
   closed:rows.at(-1).ts+span
  };

  function append(price){
   rows.push({
    ts:rows.at(-1).ts+span,
    open:price,close:price,
    high:price+10,low:price-10,
    volume:100
   });
  }

  function run(plan){
   const input={
    rows,frame:'5m',
    previous:plan,
    signal:{action:'WAIT'},
    atr:20,rr:3,signalOnly:true,
    nowMs:rows.at(-1).ts+span
   };
   const result=reportPlan(input);
   assert.deepEqual(worker.reportPlan(input),result);
   return result;
  }

  append(90000+d*40);
  const strong=run(previous);
  assert.equal(strong.managementEvent,
   side==='BUY'?'STRONG_LONG':'STRONG_SHORT');

  append(90000+d*10);
  const warning=run(strong.plan);
  assert.equal(warning.managementEvent,'WAIT_FOR_EXIT');

  append(90000+d*45);
  const recovery=run(warning.plan);
  assert.equal(recovery.managementEvent,'RECOVERY');

  const restored=JSON.parse(JSON.stringify(recovery.plan));
  const duplicate=run(restored);
  assert.equal(duplicate.managementEvent,undefined);

  assert.equal(recovery.plan.entry,previous.entry);
  assert.equal(recovery.plan.stop,previous.stop);
  assert.equal(recovery.plan.target,previous.target);
 });
}

for(const [side,reason,type,state] of [
 ['BUY','WMA12_CLOSE_LONG','LONG','NORMAL'],
 ['SELL','WMA12_CLOSE_SHORT','SHORT','NORMAL'],
 ['BUY','WMA12_HIGH_BREAKOUT','STRONG_LONG','STRONG'],
 ['SELL','WMA12_LOW_BREAKDOWN','STRONG_SHORT','STRONG']
]){
 test('629 initial entry classification '+type,()=>{
  const span=300000;
  const rows=Array.from({length:300},(_,i)=>({
   ts:1700000100000+i*span,
   open:90000,close:90000,
   high:90010,low:89990,volume:100
  }));

  const closed=rows.at(-1).ts+span;

  const input={
   rows,frame:'5m',
   signal:{action:side,reason},
   atr:20,rr:3,
   signalOnly:true,nowMs:closed
  };

  const result=reportPlan(input);

  assert.deepEqual(worker.reportPlan(input),result);
  assert.equal(result.action,side);
  assert.equal(result.entryType,type);
  assert.equal(result.plan.entryType,type);
  assert.equal(result.plan.managementState,state);
  assert.equal(result.plan.managementClosed,closed);
  assert.equal(result.plan.entry,90000);
  assert.equal(result.plan.stop,side==='BUY'?89970:90030);
  assert.equal(result.plan.target,side==='BUY'?90090:89910);

  const restored=JSON.parse(JSON.stringify(result.plan));
  const repeat=reportPlan({...input,previous:restored});

  assert.equal(repeat.action,'WAIT');
  assert.equal(repeat.managementEvent,undefined);
 });
}

for(const side of ['BUY','SELL']){
 test('629 chronological recovery '+side,()=>{
  const span=300000;
  const d=side==='BUY'?1:-1;

  function fixture(){
   const rows=Array.from({length:300},(_,i)=>({
    ts:1700000100000+i*span,
    open:90000,close:90000,
    high:90010,low:89990,volume:100
   }));

   const previous={
    side,frame:'5m',entry:90000,
    stop:90000-d*150,
    target:90000+d*450,
    closed:rows.at(-1).ts+span
   };

   function append(price,high,low){
    rows.push({
     ts:rows.at(-1).ts+span,
     open:rows.at(-1).close,
     close:price,high,low,volume:100
    });
    return rows.at(-1).ts+span;
   }

   function verify(action,at,price){
    const input={
     rows,frame:'5m',previous,
     signal:{action:'WAIT'},
     atr:20,rr:3,signalOnly:true,
     nowMs:rows.at(-1).ts+span
    };

    const result=reportPlan(input);
    assert.deepEqual(worker.reportPlan(input),result);
    assert.equal(result.action,action);
    assert.equal(result.closed,at);
    assert.equal(result.price,price);
    assert.deepEqual(result.completedPlan,previous);
   }

   return {append,verify,previous};
  }

  {
   const f=fixture();
   const price=90000-d*20;
   const at=f.append(price,90025,89975);
   f.append(90000,90500,89500);
   f.verify('EXIT',at,price);
  }

  {
   const f=fixture();
   const at=f.append(
    90000+d*100,
    side==='BUY'?90450:90010,
    side==='BUY'?89990:89550
   );
   f.append(90000-d*20,90110,89890);
   f.verify('TARGET',at,f.previous.target);
  }

  {
   const f=fixture();
   const at=f.append(90000,90500,89500);
   f.verify('SL',at,f.previous.stop);
  }

  {
   const f=fixture();
   const at=f.append(
    90000,
    side==='BUY'?90010:90150,
    side==='BUY'?89850:89990
   );
   f.append(90000+d*100,90500,89500);
   f.verify('SL',at,f.previous.stop);
  }
 });
}

for(const side of ['BUY','SELL']){
 test('629 missed management candles '+side,()=>{
  const span=300000;
  const d=side==='BUY'?1:-1;
  const rows=Array.from({length:300},(_,i)=>({
   ts:1700000100000+i*span,
   open:90000,close:90000,
   high:90010,low:89990,volume:100
  }));

  const previous={
   side,frame:'5m',entry:90000,
   stop:90000-d*150,
   target:90000+d*450,
   closed:rows.at(-1).ts+span,
   managementState:'NORMAL',
   managementClosed:rows.at(-1).ts+span
  };

  for(const offset of [40,10,45]){
   const price=90000+d*offset;
   rows.push({
    ts:rows.at(-1).ts+span,
    open:price,close:price,
    high:price+10,low:price-10,
    volume:100
   });
  }

  const input={
   rows,frame:'5m',previous,
   signal:{action:'WAIT'},
   atr:20,rr:3,signalOnly:true,
   nowMs:rows.at(-1).ts+span
  };

  const result=reportPlan(input);
  assert.deepEqual(worker.reportPlan(input),result);

  assert.deepEqual(
   result.managementEvents.map(e=>e.type),
   [
    side==='BUY'?'STRONG_LONG':'STRONG_SHORT',
    'WAIT_FOR_EXIT',
    'RECOVERY'
   ]
  );

  assert.deepEqual(
   result.managementEvents.map(e=>e.closed),
   [1,2,3].map(i=>previous.closed+i*span)
  );

  assert.equal(result.plan.managementState,'STRONG');
  assert.equal(result.plan.entry,previous.entry);
  assert.equal(result.plan.stop,previous.stop);
  assert.equal(result.plan.target,previous.target);

  const restored=JSON.parse(JSON.stringify(result.plan));
  const repeat=reportPlan({...input,previous:restored});

  assert.equal(repeat.managementEvents?.length??0,0);
  assert.equal(repeat.managementEvent,undefined);
 });
}

for(const side of ['BUY','SELL']){
 for(const action of ['SL','TARGET','EXIT']){
  test('629 terminal management history '+side+' '+action,()=>{
   const span=300000;
   const d=side==='BUY'?1:-1;
   const rows=Array.from({length:300},(_,i)=>({
    ts:1700000100000+i*span,
    open:90000,close:90000,
    high:90010,low:89990,volume:100
   }));

   const previous={
    side,frame:'5m',entry:90000,
    stop:90000-d*150,
    target:90000+d*450,
    closed:rows.at(-1).ts+span,
    managementState:'NORMAL',
    managementClosed:rows.at(-1).ts+span
   };

   function append(price,high=price+10,low=price-10){
    rows.push({
     ts:rows.at(-1).ts+span,
     open:price,close:price,high,low,volume:100
    });
    return rows.at(-1).ts+span;
   }

   for(const offset of [40,10,45]){
    append(90000+d*offset);
   }

   let price,at;

   if(action==='SL'){
    price=previous.stop;
    at=append(price);
   }else if(action==='TARGET'){
    price=previous.target;
    at=append(price);
   }else{
    price=90000-d*20;
    at=append(price);
   }

   append(90000+d*60);

   const input={
    rows,frame:'5m',previous,
    signal:{action:'WAIT'},
    atr:20,rr:3,signalOnly:true,
    nowMs:rows.at(-1).ts+span
   };

   const result=reportPlan(input);

   assert.deepEqual(worker.reportPlan(input),result);
   assert.equal(result.action,action);
   assert.equal(result.price,price);
   assert.equal(result.closed,at);

   assert.deepEqual(
    result.managementEvents.map(e=>e.type),
    [
     side==='BUY'?'STRONG_LONG':'STRONG_SHORT',
     'WAIT_FOR_EXIT',
     'RECOVERY'
    ]
   );

   assert.deepEqual(
    result.managementEvents.map(e=>e.closed),
    [1,2,3].map(i=>previous.closed+i*span)
   );

   assert.ok(result.managementEvents.every(e=>e.closed<at));
   assert.deepEqual(result.completedPlan,previous);
  });
 }
}
