import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker/production-entry.mjs';
test('mobile-only test requires auth and fails closed without subscription',async()=>{
 const token='x'.repeat(40),env={CONTROL_TOKEN:token,CONTROL_DB:{prepare(){return {first:async()=>null}}}};
 const call=(key,method='POST')=>worker.fetch(new Request('https://629.asstrades.workers.dev/background/mobile-test',{method,headers:{Authorization:'Bearer '+key}}),env);
 assert.equal((await call('wrong')).status,401);assert.equal((await call(token,'GET')).status,405);assert.equal((await call(token,'OPTIONS')).status,204);assert.equal((await call(token)).status,503);
});
