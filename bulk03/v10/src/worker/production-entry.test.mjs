import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './production-entry.mjs';
test('legacy production health remains available',async()=>{
 const r=await worker.fetch(new Request('https://example.com/health'),{},{});
 assert.equal(r.status,200);
 const body=await r.json();
 assert.equal(body.account,'ASSTRADES');
 assert.equal(body.autoOrders,false);
});
test('scheduled scanner remains locked until readiness flags are enabled',async()=>{
 let invoked=false;
 await worker.scheduled({}, {}, {waitUntil(){invoked=true;}});
 assert.equal(invoked,false);
});
test('new readiness route rejects unauthorized requests',async()=>{
 const r=await worker.fetch(new Request('https://example.com/background/readiness'),{},{});
 assert.equal(r.status,401);
});
