import test from 'node:test';
import assert from 'node:assert/strict';
import {
 cycleIdentity,
 cycleEntry,
 cycleCompletion
} from '../src/github/signalCycle.mjs';

const span=300000;
const closed=1800000000000;

function plan(side='BUY',strong=false){
 const d=side==='BUY'?1:-1;
 return {
  side,frame:'5m',closed,
  entry:90000,
  stop:90000-d*300,
  target:90000+d*900,
  entryType:side==='BUY'
   ?strong?'STRONG_LONG':'LONG'
   :strong?'STRONG_SHORT':'SHORT'
 };
}

for(const side of ['BUY','SELL']){
 for(const strong of [false,true]){
  test('629 cycle entry '+side+' '+strong,()=>{
   const p=plan(side,strong);
   const c=cycleEntry('BTCUSD',p);
   assert.equal(c.side,side);
   assert.equal(c.entryType,p.entryType);
   assert.equal(c.state,'ACTIVE');
   assert.equal(c.tf,'5m');
   assert.equal(c.autoOrders,false);
   assert.equal(c.entryAt,closed);
   assert.equal(c.cycleId,cycleIdentity('BTCUSD',p));
   assert.equal(c.cycleId,
    cycleEntry('BTCUSD',JSON.parse(JSON.stringify(p))).cycleId);
  });
 }

 for(const action of ['SL','TARGET','EXIT']){
  test('629 cycle completion '+side+' '+action,()=>{
   const p=plan(side);
   const d=side==='BUY'?1:-1;
   const price=action==='SL'?p.stop:
    action==='TARGET'?p.target:p.entry+d*200;

   const c=cycleCompletion('BTCUSD',{
    action,completedPlan:p,
    price,closed:closed+span*18
   });

   assert.equal(c.state,'CLOSED');
   assert.equal(c.exitType,action);
   assert.equal(c.exitPrice,price);
   assert.equal(c.durationMs,5400000);
   assert.equal(c.signalMovement,
    action==='SL'?-300:action==='TARGET'?900:200);
   assert.equal(c.cycleId,cycleIdentity('BTCUSD',p));
   assert.equal(c.autoOrders,false);
  });
 }
}

test('629 cycle identity separation',()=>{
 const p=plan();
 const id=cycleIdentity('BTCUSD',p);
 assert.notEqual(id,cycleIdentity('ETHUSD',p));
 assert.notEqual(id,cycleIdentity('BTCUSD',plan('SELL')));
 assert.notEqual(id,cycleIdentity('BTCUSD',{
  ...p,closed:closed+span
 }));
 assert.notEqual(id,cycleIdentity('BTCUSD',{
  ...p,frame:'15m'
 }));
});

test('629 invalid cycle protection',()=>{
 const p=plan();
 assert.throws(()=>cycleEntry('INVALID',p));
 assert.throws(()=>cycleEntry('BTCUSD',{...p,side:'WAIT'}));
 assert.throws(()=>cycleEntry('BTCUSD',{...p,entry:NaN}));
 assert.throws(()=>cycleEntry('BTCUSD',{...p,stop:91000}));
 assert.throws(()=>cycleEntry('BTCUSD',{...p,target:89000}));
 assert.throws(()=>cycleEntry('BTCUSD',{...p,closed:closed+1}));
 assert.throws(()=>cycleEntry('BTCUSD',{...p,frame:'INVALID'}));
 assert.throws(()=>cycleEntry('BTCUSD',{...p,entryType:'SHORT'}));
 assert.throws(()=>cycleCompletion('BTCUSD',{
  action:'WAIT',completedPlan:p,price:90000,
  closed:closed+span
 }));
 assert.throws(()=>cycleCompletion('BTCUSD',{
  action:'EXIT',completedPlan:p,price:90000,
  closed
 }));
});
