import test from 'node:test';
import assert from 'node:assert/strict';
import {withV13Controls} from './v13ControlAdapter.mjs';
const base='https://delta-monitor-pro-v10.asstrades.workers.dev';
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
