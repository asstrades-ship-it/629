import test from 'node:test';
import assert from 'node:assert/strict';
import {registerMobilePush} from '../src/github/pushSubscription.mjs';
const bytes=Uint8Array.from({length:65},(_,i)=>i===0?4:i);
const publicKey=Buffer.from(bytes).toString('base64url');
const subscription={options:{applicationServerKey:bytes.buffer},toJSON:()=>({endpoint:'https://push.example/test',keys:{auth:'test',p256dh:'test'}})};
test('register new subscription and save ASSTRADES only',async()=>{
 let count=0;
 const nav={serviceWorker:{ready:Promise.resolve({pushManager:{getSubscription:async()=>null,subscribe:async opts=>{assert.equal(opts.userVisibleOnly,true);assert.deepEqual(opts.applicationServerKey,bytes);return subscription;}}})}};
 const result=await registerMobilePush({publicKey,nav,notification:{requestPermission:async()=> 'granted'},save:async data=>{count++;assert.equal(data.account,'ASSTRADES');assert.deepEqual(data.subscription,subscription.toJSON());}});
 assert.equal(result.registered,true);assert.equal(count,1);
});
test('denied permission never saves subscription',async()=>{
 await assert.rejects(registerMobilePush({publicKey,nav:{serviceWorker:{}},notification:{requestPermission:async()=> 'denied'},save:async()=>assert.fail('unexpected save')}),/PERMISSION_DENIED/);
});
test('existing subscription is preserved and mismatched key rejected',async()=>{
 const nav={serviceWorker:{ready:Promise.resolve({pushManager:{getSubscription:async()=>subscription,subscribe:async()=>assert.fail('unexpected subscribe')}})}};
 const opts={publicKey,nav,notification:{requestPermission:async()=> 'granted'},save:async()=>{}};
 assert.equal((await registerMobilePush(opts)).registered,true);
 const different=bytes.slice();different[64]=99;
 await assert.rejects(registerMobilePush({...opts,publicKey:Buffer.from(different).toString('base64url')}),/EXISTING_SUBSCRIPTION_KEY_MISMATCH/);
});
