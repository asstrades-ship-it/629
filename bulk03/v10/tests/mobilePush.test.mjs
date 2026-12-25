import test from 'node:test';
import assert from 'node:assert/strict';
import {mobilePushPayload,sendMobilePushTest} from '../src/github/mobilePush.mjs';
const snapshot={account:'ASSTRADES',researchOnly:true,autoOrders:false,liveDelivery:false,market:'BTCUSD',tf:'15m',candleTs:1760000000000,price:48000,signal:{action:'BUY'}};
const subscription={endpoint:'https://push.example/test',keys:{p256dh:'test',auth:'test'}};
test('push payload matches shared snapshot and stable tag',()=>{
 const p=mobilePushPayload(snapshot);
 assert.match(p.title,/BTCUSD.*15m.*WAIT/);
 assert.match(p.body,/48000/);
 assert.equal(p.tag,mobilePushPayload(snapshot).tag);
 assert.notEqual(p.tag,mobilePushPayload({...snapshot,tf:'5m'}).tag);
 for(const action of ['BUY','SELL','WAIT','MIXED','CHOPPY'])assert.ok(mobilePushPayload({...snapshot,signal:{action}}).title.endsWith('WAIT'));
 for(const decision of ['BUY','SELL','WAIT'])assert.ok(mobilePushPayload({...snapshot,finalDecision:{decision}}).title.endsWith(decision));
 assert.throws(()=>mobilePushPayload({...snapshot,account:'SMT'}),/INVALID_SNAPSHOT/);
 assert.throws(()=>mobilePushPayload({...snapshot,liveDelivery:true}),/INVALID_SNAPSHOT/);
});
test('push test requires approval and reports service acceptance only',async()=>{
 let calls=0;
 const sendNotification=async(s,p,o)=>{calls++;assert.equal(s,subscription);assert.deepEqual(JSON.parse(p),mobilePushPayload(snapshot));assert.equal(o.TTL,120);};
 await assert.rejects(sendMobilePushTest({snapshot,subscription,sendNotification}),/TEST_NOT_APPROVED/);
 assert.equal(calls,0);
 const r=await sendMobilePushTest({snapshot,subscription,sendNotification,approved:true});
 assert.equal(r.testDeliveredToPushService,true);assert.equal(r.liveDelivery,false);assert.equal(calls,1);
 await assert.rejects(sendMobilePushTest({snapshot,subscription,approved:true,sendNotification:async()=>{throw Error('PUSH_FAILED');}}),/PUSH_FAILED/);
});
