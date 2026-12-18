import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBulk10C2Settings,BULK10C2_BUILD} from '../src/github/backgroundSettings.mjs';
import {registerMobilePush} from '../src/github/pushSubscription.mjs';
import {deviceAuthorization} from '../src/github/deviceAuthorization.mjs';

test('BULK10C2 four controls preserve OFF values and scanner ownership is exclusive',()=>{
 const off=normalizeBulk10C2Settings({cloudflare:false,github:false,mobilePush:false,telegram:false});
 assert.deepEqual(off.markets,['BTCUSD','ETHUSD']);
 assert.equal(off.build,BULK10C2_BUILD);
 assert.equal(off.locked,false);
 const cloud=normalizeBulk10C2Settings({cloudflare:true,github:false,mobilePush:true,telegram:false});
 assert.equal(cloud.cloudflare,true);
 assert.equal(cloud.github,false);
 assert.throws(()=>normalizeBulk10C2Settings({cloudflare:true,github:true}),/INVALID_SCANNER_OWNERSHIP/);
});

test('BULK10C2 mobile push accepts Android and rejects other platforms',async()=>{
 const bytes=Uint8Array.from({length:65},(_,i)=>i===0?4:i);
 const publicKey=Buffer.from(bytes).toString('base64url');
 const subscription={options:{applicationServerKey:bytes.buffer},toJSON:()=>({endpoint:'https://push.example/test',keys:{auth:'test',p256dh:'test'}})};
 const nav={userAgent:'Mozilla/5.0 (Linux; Android 14)',serviceWorker:{ready:Promise.resolve({pushManager:{getSubscription:async()=>null,subscribe:async()=>subscription}})}};
 assert.equal((await registerMobilePush({publicKey,nav,notification:{requestPermission:async()=> 'granted'},save:async()=>{}})).registered,true);
 await assert.rejects(registerMobilePush({publicKey,nav:{...nav,userAgent:'Mozilla/5.0 (iPhone)'} ,notification:{requestPermission:async()=> 'granted'},save:async()=>{}}),/PUSH_ANDROID_ONLY/);
});

test('BULK10C2 master unlock lasts exactly 24 hours and manual lock clears sessions',async()=>{
 let insertedExpires;
 let deletedAll=false;
 const db={prepare(sql){const base={run:async()=>{if(sql.startsWith('DELETE FROM v12_device_sessions'))deletedAll=true;return {success:true};},bind(...args){return {run:async()=>{if(sql.startsWith('DELETE FROM v12_device_sessions'))deletedAll=true;if(sql.startsWith('INSERT INTO v12_device_sessions'))insertedExpires=args[1];return {success:true};},first:async()=>null};}};return base;}};
 const token='x'.repeat(40);
 const before=Date.now();
 const unlocked=await deviceAuthorization(new Request('https://example.test/background/device-session',{method:'POST',headers:{Authorization:'Bearer '+token}}),{CONTROL_TOKEN:token,CONTROL_DB:db},'/background/device-session');
 assert.ok(unlocked.response);
 assert.equal(unlocked.response.status,200);
 const data=await unlocked.response.json();
 assert.match(data.token,/^device_[a-f0-9]{64}$/);
 assert.ok(insertedExpires-before>=24*60*60*1000-1000);
 assert.ok(insertedExpires-before<=24*60*60*1000+1000);
 deletedAll=false;
 const locked=await deviceAuthorization(new Request('https://example.test/background/lock',{method:'POST',headers:{Authorization:'Bearer '+token}}),{CONTROL_TOKEN:token,CONTROL_DB:db},'/background/lock');
 assert.equal(locked.allowed,true);
 assert.equal(deletedAll,true);
});
