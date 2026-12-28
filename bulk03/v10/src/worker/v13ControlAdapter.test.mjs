import test from 'node:test';
import assert from 'node:assert/strict';
import {withV13Controls,scheduledProvider629} from './v13ControlAdapter.mjs';
const base='https://629.asstrades.workers.dev';
const worker=withV13Controls({fetch:async()=>new Response('existing'),scheduled:async()=>{throw Error('legacy scanner must not run');}});
test('existing routes preserved',async()=>{
 assert.equal(await (await worker.fetch(new Request(base+'/health'),{})).text(),'existing');
});
test('cron preflight',async()=>{
 const r=await worker.fetch(new Request(base+'/background/cron',{method:'OPTIONS'}),{});
 assert.equal(r.status,204);
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://asstrades-ship-it.github.io');
});
test('unauthorized cron rejected',async()=>{
 const r=await worker.fetch(new Request(base+'/background/cron',{method:'POST',body:'{"enabled":true}'}),{CONTROL_TOKEN:'x'.repeat(32)});
 assert.equal(r.status,401);
});
test('unready scanner does not run',async()=>assert.equal(await worker.scheduled({},{}),undefined));

test('partial readiness cannot start scanner',async()=>{
 for(const missing of ['CLOUD_SCAN_READY','CLOUD_DELIVERY_READY','CLOUD_CRON_READY']){
  const env={CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true'};
  env[missing]='false';
  assert.equal(await worker.scheduled({},env),undefined);
 }
});

test('hybrid binding respects selected Cloudflare or GitHub owner without duplicate scan',async()=>{
 const env={HYBRID_FREE_MODE:'true',CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true'};
 const calls=[];
 const deps=mode=>({read:async()=>({mode}),dispatch:async()=>calls.push('GITHUB'),cloud:async()=>calls.push('CLOUD')});
 await scheduledProvider629({},env,null,deps('CLOUD_ACTIVE'));
 await scheduledProvider629({},env,null,deps('GITHUB_ACTIVE'));
 assert.deepEqual(calls,['CLOUD','GITHUB']);
 assert.equal((await scheduledProvider629({},env,null,deps('STOP'))).reason,'INACTIVE');
 await scheduledProvider629({},{...env,CLOUD_CRON_READY:'false'},null,deps('CLOUD_ACTIVE'));
 assert.deepEqual(calls,['CLOUD','GITHUB']);
 assert.equal((await scheduledProvider629({},env,null,{...deps('CLOUD_ACTIVE'),read:async()=>{throw Error('db');}})).reason,'CONTROL_UNAVAILABLE');
 assert.deepEqual(calls,['CLOUD','GITHUB']);
});
