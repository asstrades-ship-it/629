import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregateEntryCandles,sizeNetTrade} from '../src/engine/backtester.mjs';
const base=Array.from({length:24},(_,i)=>({ts:Date.UTC(2026,11,12)+i*300000,open:100+i,high:102+i,low:99+i,close:101+i,volume:2}));
test('four entry timeframes and OHLCV',()=>{for(const [tf,n] of Object.entries({'5m':24,'15m':8,'30m':4,'1h':2})) assert.equal(aggregateEntryCandles(base,tf).length,n); assert.equal(aggregateEntryCandles(base,'15m')[0].volume,6);assert.equal(aggregateEntryCandles(base,'15m')[0].close,103);});
test('partial and gapped groups excluded',()=>{assert.equal(aggregateEntryCandles(base.slice(0,2),'15m').length,0);assert.equal(aggregateEntryCandles(base.filter((_,i)=>i!==1),'15m').length,7);});
const spec={lotSize:1,tickSize:.01,contractSizeUsd:1,marginRate:.05,feeRate:.001,slippagePct:.001,fundingRatePer8h:.0001};
test('risk rejects unaffordable minimum lot; cost-adjusted targets both sides',()=>{assert.equal(sizeNetTrade({side:'LONG',entry:100,stop:90,budget:1,capital:1000,spec,fx:1,rr:3}),null);for(const side of ['LONG','SHORT'])for(const rr of [3,5]){const d=side==='LONG'?1:-1;const r=sizeNetTrade({side,entry:100,stop:100-d*5,budget:100,capital:1000,spec,fx:1,rr});assert.ok(r.qty>0 && r.plannedRiskInr<=100);const fill=r.target*(1-d*.001);const reward=(d*(fill-100)-.001*(100+fill)-.03)*r.qty;assert.ok(reward>=rr*r.plannedRiskInr-.1);}});
