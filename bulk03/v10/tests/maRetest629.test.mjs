import test from 'node:test';
import assert from 'node:assert/strict';
import {maRetests629} from '../src/github/maRetest629.mjs';
import {approved629Events} from '../src/github/approvedEvents629.mjs';
import {HD_INDICATORS} from '../src/github/telegramMonitor.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
for(const frame of STATUS_TFS)test('all 14 retests '+frame,()=>{
 const span=RESOLUTION_MS[frame], overlays=Object.fromEntries(HD_INDICATORS.map(k=>[k,{values:[100,100]}]));
 for(const side of ['BUY','SELL']){
 const rows=[{ts:0,close:side==='BUY'?105:95},{ts:span,low:99,high:101,close:side==='BUY'?101:99}];
 const events=maRetests629(rows,overlays,HD_INDICATORS,1,span,2*span);
 assert.equal(events.length,14);assert.ok(events.every(e=>e.side===side));
 assert.equal(approved629Events(events.map(e=>({frame,close:e.close,message:e.indicator+' RETEST CONFIRMED '+(side==='BUY'?'LONG':'SHORT')})),2*span).length,['1m','3m'].includes(frame)?0:14);
 assert.equal(maRetests629(rows,overlays,HD_INDICATORS,1,span,2*span-1).length,0);
 assert.equal(maRetests629(rows,overlays,[],1,span,2*span).length,0);
 }
});

test('PATCH25H identical candles cannot confirm retests',()=>{
 const span=60000;
 const rows=[
  {ts:0,open:100,high:101,low:99,close:100},
  {ts:span,open:100,high:101,low:99,close:100}
 ];
 const overlays={
  WMA12H:{values:[101,101]},
  WMA12L:{values:[99,99]},
  EMA200C:{values:[100.00000000000001,100.00000000000001]}
 };
 assert.deepEqual(maRetests629(rows,overlays,Object.keys(overlays),1,span,2*span),[]);
});

test('PATCH25H floating point noise is not confirmation',()=>{
 const span=60000;
 const rows=[
  {ts:0,open:99,high:101,low:99,close:100},
  {ts:span,open:100,high:102,low:98,close:100}
 ];
 const overlays={
  EMA200C:{values:[100.00000000000001,100.00000000000001]}
 };
 assert.deepEqual(maRetests629(rows,overlays,['EMA200C'],1,span,2*span),[]);
});
