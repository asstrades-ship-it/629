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
