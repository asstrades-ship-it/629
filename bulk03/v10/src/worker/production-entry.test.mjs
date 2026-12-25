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

test('connectivity diagnostic rejects unauthorized and invalid requests',async()=>{
 const url='https://example.com/background/connectivity';
 const token='test-token-'.repeat(4),env={CONTROL_TOKEN:token};
 assert.equal((await worker.fetch(new Request(url),env,{})).status,405);
 assert.equal((await worker.fetch(new Request(url,{method:'POST'}),env,{})).status,401);
 assert.equal((await worker.fetch(new Request(url+'?tf=1m',{method:'POST',headers:{Authorization:'Bearer '+token}}),env,{})).status,400);
});
test('connectivity diagnostic reports upstream denial without delivery',async()=>{
 const original=globalThis.fetch;
 const token='test-token-'.repeat(4);
 try{
 globalThis.fetch=async(url,opts)=>{assert.equal(new URL(url).searchParams.get('resolution'),'5m');assert.equal(opts.headers.Accept,'application/json');return new Response('',{status:403});};
 const r=await worker.fetch(new Request('https://example.com/background/connectivity',{method:'POST',headers:{Authorization:'Bearer '+token}}),{CONTROL_TOKEN:token},{});
 assert.equal(r.status,503);assert.equal((await r.json()).reason,'UPSTREAM_HTTP_403');
 }finally{globalThis.fetch=original;}
});
