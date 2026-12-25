import test from 'node:test';
import assert from 'node:assert/strict';
import {optionIntelligence,combineOptionMa,formatOptionChain} from '../src/engine/optionIntelligence.mjs';
const market='BTCUSD',expiry='2026-12-14',asOf=1000;
const rows=[{side:'CALL',strike:48500,oi:100,volume:100},{side:'PUT',strike:47500,oi:115,volume:78}].map(r=>({...r,market,expiry}));
const input={market,expiry,asOf,nowMs:1000,spot:48000,rows};
test('PCR disagreement and option range',()=>{
 const d=optionIntelligence(input);
 assert.equal(d.status,'MIXED');assert.equal(d.oiPCR,1.15);assert.equal(d.volumePCR,.78);
 assert.equal(d.high,48500);assert.equal(d.low,47500);assert.equal(d.entryAuthorized,false);
 assert.match(formatOptionChain(d),/48500.00/);assert.equal(combineOptionMa('BULLISH',d),'MIXED');
});
test('reject mixed expiry, duplicate and stale data',()=>{
 assert.equal(optionIntelligence({...input,rows:[rows[0],{...rows[1],expiry:'other'}]}).status,'WAIT_DATA');
 assert.equal(optionIntelligence({...input,rows:[...rows,rows[0]]}).status,'WAIT_DATA');
 assert.equal(optionIntelligence({...input,nowMs:400000}).status,'WAIT_DATA');
});
test('OI changes compare same expiry only',()=>{
 const d=optionIntelligence({...input,previous:{market,expiry,asOf:999,rows:rows.map(r=>({...r,oi:r.oi-5}))}});
 assert.deepEqual(d.changes.map(x=>x.oiChange),[5,5]);
});
