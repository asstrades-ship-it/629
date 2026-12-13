import test from 'node:test';
import assert from 'node:assert/strict';
import {readCloudUsage} from '../src/execution/cloudUsage.mjs';
const now=Date.UTC(2026,11,13,8);
const cfg={token:'test-only',start:now-3600000,end:now,now,limits:{requests:100,rowsRead:100,rowsWritten:100}};
test('missing limits never calls provider',async()=>{const r=await readCloudUsage({...cfg,limits:{},fetchFn:()=>assert.fail('unexpected fetch')});assert.equal(r.usagePercent,null);assert.equal(r.reason,'VERIFIED_LIMITS_REQUIRED');});
test('partial usage cannot authorize switching',async()=>{const r=await readCloudUsage({...cfg,fetchFn:async()=>({ok:true,json:async()=>({data:{viewer:{accounts:[{workersInvocationsAdaptive:[{sum:{requests:97}}],d1AnalyticsAdaptiveGroups:[{sum:{rowsRead:20,rowsWritten:10}}]}]}}})})});assert.equal(r.observedPercent,97);assert.equal(r.usagePercent,null);assert.equal(r.measuredAt,null);});
test('provider error and stale window fail closed',async()=>{assert.equal((await readCloudUsage({...cfg,fetchFn:async()=>{throw Error('offline')}})).usagePercent,null);assert.equal((await readCloudUsage({...cfg,end:now-1000000})).reason,'INVALID_WINDOW');});
