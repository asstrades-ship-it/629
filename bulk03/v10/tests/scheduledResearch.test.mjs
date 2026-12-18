import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduledResearchGate} from '../src/github/scheduledResearch.mjs';
const now=1800000;
const valid={account:'ASSTRADES',mode:'GITHUB_ACTIVE',researchOnly:true,telegram:false,autoOrders:false,expiresAt:now+900000,timeframe:'15m'};
test('authorized 15m slot',()=>assert.deepEqual(scheduledResearchGate(valid,now),{allowed:true,slot:now,account:'ASSTRADES',timeframe:'15m',markets:['BTCUSD','ETHUSD']}));
test('STOP and unsafe controls fail closed',()=>{for(const patch of [{mode:'STOP'},{account:'SMT'},{telegram:true},{autoOrders:true},{researchOnly:false},{expiresAt:now},{timeframe:'5m'}])assert.equal(scheduledResearchGate({...valid,...patch},now).allowed,false);assert.equal(scheduledResearchGate(null,now).allowed,false)});
