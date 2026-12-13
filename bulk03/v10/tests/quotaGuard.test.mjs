import test from 'node:test';
import assert from 'node:assert/strict';
import {quotaGuard} from '../src/execution/quotaGuard.mjs';
const base={account:'ASSTRADES',mode:'AUTO',usagePercent:79,measuredAt:1000000,now:1000000};
test('quota warning and cutoff boundaries',()=>{for(const [usagePercent,reason,cloud] of [[79,'QUOTA_OK',true],[80,'QUOTA_WARNING',true],[89.99,'QUOTA_WARNING',true],[90,'QUOTA_CUTOFF',false],[97,'QUOTA_CUTOFF',false]])assert.deepEqual(quotaGuard({...base,usagePercent}),{cloud,github:true,reason});});
test('unknown or stale quota blocks cloud',()=>{for(const p of [{usagePercent:null},{usagePercent:-1},{measuredAt:0},{measuredAt:1000001}])assert.equal(quotaGuard({...base,...p}).cloud,false);});
test('STOP and wrong account block both',()=>{for(const p of [{mode:'STOP'},{account:'SMT'}]){const r=quotaGuard({...base,...p});assert.equal(r.cloud,false);assert.equal(r.github,false);}});
test('manual cloud cutoff never starts backup',()=>assert.equal(quotaGuard({...base,mode:'CLOUD',usagePercent:97}).github,false));
test('manual github does not require cloud metrics',()=>assert.deepEqual(quotaGuard({...base,mode:'GITHUB',usagePercent:null}),{cloud:false,github:true,reason:'GITHUB_ONLY'}));
