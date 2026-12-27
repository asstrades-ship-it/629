import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchHybrid,hybridApi,hybridSlot} from '../src/github/hybridDispatch.mjs';
const now=Date.UTC(2026,11,27,7,25,1), slot=hybridSlot(now);
const sentinel='SENSITIVE_TEST_VALUE_'.repeat(3);
function fixture(mode='GITHUB_ACTIVE'){
 const events=new Set();
 const db={prepare(sql){return {first:async()=>({mode,tf:'5m'}),bind(id){return {run:async()=>{const fresh=!events.has(id);events.add(id);return {success:true,meta:{changes:+fresh}};}};}};}};
 return {env:{HYBRID_FREE_MODE:'true',CONTROL_DB:db,GITHUB_DISPATCH_TOKEN:sentinel,CONTROL_TOKEN:sentinel},events};
}
for(const [status,diagnostic] of [[204,'ACCEPTED'],[401,'AUTHENTICATION_REJECTED'],[403,'PERMISSION_OR_POLICY_REJECTED'],[404,'REPOSITORY_OR_WORKFLOW_UNAVAILABLE'],[422,'INVALID_DISPATCH_INPUT'],[429,'RATE_LIMITED'],[500,'GITHUB_UPSTREAM_ERROR'],[502,'GITHUB_UPSTREAM_ERROR'],[400,'HTTP_REJECTED']]){
 test('safe status diagnostic '+status,async()=>{
  const {env,events}=fixture();const logs=[];let calls=0;
  const fetchFn=async(url,init)=>{calls++;assert.equal(url,'https://api.github.com/repos/asstrades-ship-it/629/actions/workflows/v10-background-scheduler.yml/dispatches');assert.equal(init.headers.Authorization,'Bearer '+sentinel);assert.equal(init.redirect,'error');assert.deepEqual(JSON.parse(init.body),{ref:'main',inputs:{hybrid_slot:String(slot)}});return new Response(status===204?null:sentinel,{status,headers:{'X-Test-Secret':sentinel}});};
  const opts={now,fetchFn,logFn:m=>logs.push(m)};
  const result=await dispatchHybrid({scheduledTime:now},env,null,opts);
  assert.equal(result.dispatched,status===204);assert.equal(result.status,status);assert.equal(result.diagnostic,diagnostic);
  assert.equal(result.reason,status===204?'ACCEPTED':'DISPATCH_REJECTED');
  assert.equal(logs.length,1);assert.deepEqual(JSON.parse(logs[0]),{event:'629_HYBRID_DISPATCH',slot,manualTest:false,dispatched:status===204,status,reason:result.reason,diagnostic,autoOrders:false});
  assert.ok(!logs[0].includes(sentinel));assert.ok(!JSON.stringify(result).includes(sentinel));
  assert.equal((await dispatchHybrid({scheduledTime:now},env,null,opts)).reason,'DUPLICATE');assert.equal(calls,1);assert.equal(events.size,1);
 });
}
test('network and timeout diagnostics never log exception message',async()=>{
 for(const [name,expected] of [['TypeError','NETWORK_OR_FETCH_ERROR'],['TimeoutError','TIMEOUT_OR_ABORT'],['AbortError','TIMEOUT_OR_ABORT']]){
  const {env}=fixture();const logs=[];
  const result=await dispatchHybrid({scheduledTime:now},env,null,{now,fetchFn:async()=>{const e=Error(sentinel);e.name=name;throw e;},logFn:m=>logs.push(m)});
  assert.equal(result.reason,'DISPATCH_NETWORK_FAILURE');assert.equal(result.diagnostic,expected);assert.equal(JSON.parse(logs[0]).status,null);assert.ok(!logs[0].includes(sentinel));
 }
});
test('manual test claim separate, logging failure never retries or changes outcome',async()=>{
 const {env,events}=fixture();let calls=0;const fetchFn=async(_url,init)=>{calls++;assert.deepEqual(JSON.parse(init.body),{ref:'main',inputs:{confirm_telegram_test:'true'}});return new Response(null,{status:204});};
 const opts={now,fetchFn,manualTest:true,logFn:()=>{throw Error(sentinel);}};
 assert.equal((await dispatchHybrid({scheduledTime:now},env,null,opts)).dispatched,true);
 assert.equal((await dispatchHybrid({scheduledTime:now},env,null,opts)).reason,'DUPLICATE');assert.equal(calls,1);assert.ok(events.has('629:hybrid:test-dispatch:'+slot));
});
test('inactive, stale and unconfigured guards never fetch',async()=>{
 const fetchFn=()=>assert.fail('unexpected outbound call');const logFn=()=>assert.fail('unexpected log');
 for(const mode of ['STOP','CLOUD_ACTIVE'])assert.equal((await dispatchHybrid({scheduledTime:now},fixture(mode).env,null,{now,fetchFn,logFn})).reason,'INACTIVE');
 const {env}=fixture();assert.equal((await dispatchHybrid({scheduledTime:now-300000},env,null,{now,fetchFn,logFn})).reason,'STALE_SLOT');
 assert.equal((await dispatchHybrid({scheduledTime:now},{...env,GITHUB_DISPATCH_TOKEN:''},null,{now,fetchFn,logFn})).reason,'HYBRID_NOT_CONFIGURED');
});
test('authenticated hybrid scan remains atomic and no-order',async()=>{
 const {env}=fixture();const request=(auth=sentinel,dt=slot)=>new Request('https://629.asstrades.workers.dev/background/hybrid',{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify({slot:dt})});
 assert.equal((await hybridApi(request('bad'),env,{now})).status,401);
 const results=await Promise.all([hybridApi(request(),env,{now}),hybridApi(request(),env,{now})]);
 const bodies=await Promise.all(results.map(r=>r.json()));assert.equal(bodies.filter(x=>x.claimed).length,1);assert.ok(bodies.every(x=>x.autoOrders===false));
 assert.equal((await(await hybridApi(request(sentinel,slot-300000),env,{now})).json()).claimed,false);
});
