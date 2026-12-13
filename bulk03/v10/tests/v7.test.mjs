import test from 'node:test';import assert from 'node:assert/strict';import {verifyProducts,compareReports} from '../src/research/verification.mjs';
test('product metadata does not authorize backtest assumptions',async()=>{const [r]=await verifyProducts(['BTCUSD'],async()=>({ok:true,json:async()=>({success:true,result:{symbol:'BTCUSD',tick_size:'0.5',contract_value:'0.001'}})}));assert.equal(r.status,'PRODUCT_FOUND');assert.equal(r.backtestReady,false);});
test('product mismatch and network failure fail closed',async()=>{const r=await verifyProducts(['BTCUSD','ETHUSD'],async()=>{throw Error('network');});assert.ok(r.every(x=>x.status==='WAIT_DATA'));});
const row={market:'BTCUSD',strategyId:'S01',timeframe:'15m',netRr:3,mode:'OFF',multiplier:1,period:'D',status:'OK',netPnlInr:10,totalTrades:2,openPositions:0};
test('matched report delta',()=>assert.equal(compareReports([row],[{...row,netPnlInr:25}])[0].deltaNetPnlInr,15));
test('unmatched and open positions not compared',()=>{assert.equal(compareReports([row],[])[0].deltaNetPnlInr,null);assert.equal(compareReports([row],[{...row,openPositions:1}])[0].status,'WAIT_DATA');});
test('duplicate report rows rejected',()=>assert.throws(()=>compareReports([row,row],[]),/DUPLICATE/));
