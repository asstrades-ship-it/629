import test from 'node:test';
import assert from 'node:assert/strict';
import {quotaGuard} from '../src/execution/quotaGuard.mjs';
import {autoHandoff} from '../src/execution/autoHandoff.mjs';
import {scannerDelivery} from '../src/execution/scannerDelivery.mjs';

// Integrated research acceptance: no network, credentials or production writes.
const now=900000*100+840000;
const env={AUTO_HANDOFF:'true',AUTO_ORDERS:'false',TELEGRAM_LIVE:'false',PERSISTENT_RESEARCH_LEDGER:'true',RESEARCH_LEDGER_REPOSITORY:'asstrades-ship-it/delta-btc-monitor',RESEARCH_LEDGER_TOKEN:'fixture',RESEARCH_LEDGER_BRANCH:'fixture',HANDOFF_INTERVAL_MINUTES:'15',QUOTA_GUARD:'true'};
const control=(overrides={})=>async()=>({ok:true,json:async()=>({content:btoa(JSON.stringify({account:'ASSTRADES',mode:'AUTO_RESEARCH',usagePercent:97,measuredAt:now,...overrides}))})});
test('BULK19-24 quota cutoff and backup claim',async()=>{
 const ids=new Set();const claim=async e=>{if(ids.has(e.eventId))return false;ids.add(e.eventId);return true;};
 assert.equal((await autoHandoff('CLOUD',env,control(),now-180000,claim)).allowed,false);
 assert.equal((await autoHandoff('GITHUB',env,control(),now,claim)).allowed,true);
 assert.equal((await autoHandoff('GITHUB',env,control(),now,claim)).allowed,false);
});
test('BULK19-24 STOP and account isolation',async()=>{
 for(const c of [{mode:'STOP'},{account:'SMT'}])assert.equal((await autoHandoff('GITHUB',env,control(c),now,async()=>{throw Error('unexpected claim')})).allowed,false);
});
test('BULK19-24 quota boundary and unknown data',()=>{
 for(const [usagePercent,cloud] of [[79,true],[80,true],[89.99,true],[90,false],[97,false],[undefined,false]])assert.equal(quotaGuard({account:'ASSTRADES',mode:'AUTO',usagePercent,measuredAt:now,now}).cloud,cloud);
 assert.equal(quotaGuard({account:'ASSTRADES',mode:'AUTO',usagePercent:1,measuredAt:now-900001,now}).cloud,false);
});
test('BULK19-24 live delivery remains disabled',async()=>{
 let calls=0;await scannerDelivery({eventId:'fixture',market:'BTCUSD',tf:'15m',strategy:'S01',signal:{action:'BUY'}},{TELEGRAM_LIVE:'true'},async()=>{calls++;throw Error('unexpected network')});assert.equal(calls,0);
});
