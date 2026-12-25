import test from 'node:test';
import assert from 'node:assert/strict';
import {sizeNetTrade} from '../src/engine/backtester.mjs';
const spec={contractSizeUsd:0.001,lotSize:1,tickSize:0.5,marginRate:0.005,feeRate:0.0005,slippagePct:0,fundingRatePer8h:0};
for(const side of ['LONG','SHORT'])test('BTC linear contract '+side,()=>{
 const entry=60000,stop=side==='LONG'?59000:61000,fx=85;
 const r=sizeNetTrade({side,entry,stop,budget:500,capital:10000,spec,fx,rr:3});
 assert.ok(r);
 const loss=(Math.abs(entry-stop)+spec.feeRate*(entry+stop))*0.001*fx;
 assert.equal(r.qty,Math.floor(500/loss));
 assert.ok(Math.abs(r.plannedRiskInr-r.qty*loss)<1e-8);
 const reward=(Math.abs(r.target-entry)-spec.feeRate*(entry+r.target))*0.001*fx*r.qty;
 assert.ok(reward>=3*r.plannedRiskInr-1e-8);
});
test('one BTC contract gains one USD for a thousand USD price move',()=>{
 assert.equal((61000-60000)*spec.contractSizeUsd,1);
});
