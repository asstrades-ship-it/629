import test from 'node:test';
import assert from 'node:assert/strict';
import {commonVwap,projectCommonVwap} from '../src/engine/commonVwap.mjs';
const start=Date.UTC(2026,11,16),step=300000;
const rows=Array.from({length:13},(_,i)=>({ts:start+i*step,high:100+i,low:100+i,close:100+i,volume:1}));
test('canonical anchors and completed candle projection',()=>{
 const ref=commonVwap(rows,start+12*step);
 assert.equal(ref.size,12);
 assert.equal(ref.get(start+12*step).VWAP_STANDARD,105.5);
 assert.equal(ref.get(start+12*step).AVWAP15M,110);
 assert.equal(ref.get(start+12*step).AVWAP30M,108.5);
 assert.equal(ref.get(start+12*step).AVWAP1H,105.5);
 assert.equal(ref.get(start+12*step).AVWAP4H,105.5);
 assert.equal(projectCommonVwap(ref,[{ts:start+step}],60000).VWAP_STANDARD[0],100);
 assert.equal(projectCommonVwap(ref,[{ts:start}],900000).VWAP_STANDARD[0],101);
});
test('missing session candles invalidate cumulative values',()=>{
 const ref=commonVwap(rows.filter((_,i)=>i!==1),start+12*step);
 assert.equal(ref.get(start+12*step).VWAP_STANDARD,null);
 assert.equal(ref.get(start+12*step).AVWAP15M,110);
});
