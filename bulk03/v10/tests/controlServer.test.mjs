import test from 'node:test';
import assert from 'node:assert/strict';
import {makeControlServer} from '../src/research/controlServer.mjs';
test('HTTP control authentication and scan lifecycle',async()=>{
 const token='test-only-token-01234567890123456789';
 const server=makeControlServer({token,scan:async()=>({ok:true,scanned:true,liveTelegramDispatched:false})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
 const url='http://127.0.0.1:'+server.address().port+'/control';
 const call=(body,auth=token)=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await call({action:'SCAN'},'wrong')).status,401);
 assert.equal((await call({action:'SCAN',tf:'1m'})).status,400);
 assert.equal((await call({action:'SCAN',tf:'15m'})).status,200);
 const status=await (await call({action:'STATUS'})).json();
 assert.equal(status.mode,'STOP');assert.equal(status.telegram,false);assert.equal(status.orders,false);
 assert.equal((await call({action:'STOP'})).status,200);
 }finally{await new Promise(r=>server.close(r))}
});
