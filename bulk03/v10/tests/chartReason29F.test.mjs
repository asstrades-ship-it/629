
import test from 'node:test';
import assert from 'node:assert/strict';
import {
 chartStatus629,chartEntryReason629
} from '../src/github/chartStatus629.mjs';

const bar={ts:1800000000000,close:100};
const span=300000;
const base={frame:'5m',selected:true,bar,span,settings:{}};

const plan={
 side:'SELL',frame:'5m',
 closed:bar.ts+span,
 entry:100,stop:105,target:85,risk:5,rr:3,
 reason:'CONFIRMED_RETEST_NO_FRESH_CROSSOVER'
};

test('SELL RETEST display and original trade levels',()=>{
 const r=chartStatus629({
  ...base,decision:{action:'SELL',plan}
 });
 assert.equal(
  r.entryReasonText,
  'WMA12 LOW SELL RETEST CONFIRMED'
 );
 assert.equal(r.signal,'SELL');
 assert.equal(r.entryAuthorized,true);
 assert.deepEqual(r.tradeLevels,[
  ['ENTRY',100],['T1',95],['T2',90],
  ['TARGET',85],['SL',105]
 ]);
});

test('Entry reason mapping',()=>{
 const pairs=[
  ['BUY','CONFIRMED_RETEST_NO_FRESH_CROSSOVER','WMA12 HIGH BUY RETEST CONFIRMED'],
  ['BUY','WMA12_HIGH_BREAKOUT','WMA12 HIGH BUY BREAKOUT'],
  ['SELL','WMA12_LOW_BREAKDOWN','WMA12 LOW SELL BREAKDOWN'],
  ['BUY','WMA12_CLOSE_LONG','WMA12 CLOSE BUY CROSSOVER'],
  ['SELL','WMA12_CLOSE_SHORT','WMA12 CLOSE SELL CROSSUNDER']
 ];
 for(const [side,reason,label] of pairs){
  assert.equal(chartEntryReason629(side,reason),label);
 }
 assert.equal(chartEntryReason629('SELL','WMA12_HIGH_BREAKOUT'),null);
});

test('No false new entry labels',()=>{
 for(const action of ['HOLD','WAIT','EXIT','SL','TARGET']){
  const r=chartStatus629({
   ...base,decision:{action,plan,completedPlan:plan}
  });
  assert.equal(r.entryReasonText,null);
 }
 assert.equal(chartStatus629({
  ...base,selected:false,
  primary:{action:'SELL',plan}
 }).entryReasonText,null);
});
