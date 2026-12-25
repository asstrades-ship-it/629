import test from 'node:test';
import assert from 'node:assert/strict';
import {waitRange,stepWaitRange,formatWaitRange} from '../src/engine/waitRange.mjs';
test('mixed range remains frozen through breakout and retest',()=>{
 const r=waitRange({status:'MIXED',tf:'15m',candles:[{ts:1,close:48000}],ma:{wma:47800,ema:48200}});
 assert.equal(r.width,400);assert.match(formatWaitRange(r),/48200.00/);
 const b=stepWaitRange(r,{ts:2,close:48300,low:48100,high:48400});
 assert.equal(b.event.phase,'BREAKOUT');
 assert.equal(stepWaitRange(b.state,{ts:2,close:48300}).event,null);
 const t=stepWaitRange(b.state,{ts:3,close:48250,low:48200,high:48300});
 assert.equal(t.event.phase,'RETEST_BUY');assert.equal(t.state.high,48200);
 assert.equal(stepWaitRange(b.state,{ts:3,close:48100}).event.phase,'FAILED_BREAKOUT');
});
test('choppy range uses twelve candles and confirms sell retest',()=>{
 const r=waitRange({status:'CHOPPY',tf:'5m',candles:Array.from({length:12},(_,ts)=>({ts,close:100,high:105,low:95}))});
 assert.equal(r.low,95);
 const b=stepWaitRange(r,{ts:12,close:94});
 assert.equal(b.event.phase,'BREAKDOWN');
 assert.equal(stepWaitRange(b.state,{ts:13,close:93,high:95}).event.phase,'RETEST_SELL');
});
