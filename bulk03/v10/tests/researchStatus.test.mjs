import test from 'node:test';
import assert from 'node:assert/strict';
import {researchStatus} from '../src/github/researchStatus.mjs';
const valid={ok:true,scanned:true,account:'ASSTRADES',researchOnly:true,liveTelegramDispatched:false,events:[],results:[{market:'BTCUSD',tf:'15m',ok:true}]};
test('valid research scan status',()=>{const r=researchStatus(valid,0);assert.equal(r.status,'SCAN_OK');assert.equal(r.telegram,false);assert.equal(r.autoOrders,false);assert.equal(r.eventCount,0)});
test('reject foreign account and unsafe delivery',()=>{for(const patch of [{account:'SMT'},{liveTelegramDispatched:true},{scanned:false},{ok:false},{researchOnly:false}]){const r=researchStatus({...valid,...patch},0);assert.equal(r.status,'WAIT_DATA');assert.deepEqual(r.results,[])}});
test('missing result fails closed',()=>assert.equal(researchStatus(null,0).status,'WAIT_DATA'));
