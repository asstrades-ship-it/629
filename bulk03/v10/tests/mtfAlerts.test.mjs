import test from 'node:test';
import assert from 'node:assert/strict';
import {statusTransition,timeframeStatus} from '../src/engine/mtfStatus.mjs';
import {maCrossovers,MA_PAIRS} from '../src/engine/mtfCrossovers.mjs';
import {scanMtf,formatMtfEvent} from '../src/github/mtfAlertScanner.mjs';
test('independent status transition and repeat suppression',()=>{
 const a={tf:'4h',ts:14400000,status:'BULLISH'},b={tf:'4h',ts:28800000,status:'MIXED',price:48000,wma12:47950,ema21:48120,adx:25};
 const e=statusTransition('BTCUSD',a,b);
 assert.equal(e.previousStatus,'BULLISH');assert.equal(e.entryAuthorized,false);
 assert.match(formatMtfEvent(e),/48000.00/);
 assert.equal(statusTransition('BTCUSD',b,b),null);
 assert.equal(statusTransition('BTCUSD',a,{...b,tf:'1h'}),null);
});
test('reject missing data and require durable ledger',async()=>{
 assert.equal(timeframeStatus([],'15m'),null);
 assert.deepEqual(maCrossovers('BTCUSD','15m',[]),[]);
 assert.equal(MA_PAIRS.length,8);
 await assert.rejects(scanMtf(),/DURABLE_LEDGER_REQUIRED/);
});
test('skip already processed candle without API request',async()=>{
 const nowMs=Date.UTC(2026,11,13,12);
 const r=await scanMtf({nowMs,timeframes:['15m'],ledger:{read:async()=>({ts:nowMs-900000}),commit:async()=>{throw Error('unexpected commit')}},fetchFn:async()=>{throw Error('unexpected fetch')}});
 assert.equal(r.results[0].skipped,true);
 assert.equal(r.liveDelivery,false);
});
