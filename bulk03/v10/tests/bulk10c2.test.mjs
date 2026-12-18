import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBulk10C2Settings,BULK10C2_BUILD} from '../src/github/backgroundSettings.mjs';
import {registerMobilePush} from '../src/github/pushSubscription.mjs';
import {deviceAuthorization} from '../src/github/deviceAuthorization.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {backgroundStore} from '../src/github/backgroundStore.mjs';
import {mobilePushPayload} from '../src/github/mobilePush.mjs';
import {deliveryLedger} from '../src/github/deliveryLedger.mjs';
import worker from '../src/worker/production-entry.mjs';
import {deliveryApi} from '../src/github/deliveryApi.mjs';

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

test('BULK10C2 D1 persistence preserves OFF and defaults new notification channels ON',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('../src/github/background-schema.sql',import.meta.url),'utf8'));
  sql.exec("CREATE TABLE v12_notification_settings(account TEXT PRIMARY KEY,automatic INTEGER NOT NULL DEFAULT 0,mobile INTEGER NOT NULL DEFAULT 0,telegram INTEGER NOT NULL DEFAULT 0)");
  sql.exec(readFileSync(new URL('../migrations/0017_bulk10c2_controls.sql',import.meta.url),'utf8'));
  const db={prepare(q){const stmt=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},async first(){return stmt.get(...args)},async run(){const r=stmt.run(...args);return {success:true,meta:{changes:Number(r.changes)}}}}}};
  const store=backgroundStore(db);
  assert.equal((await store.readControls()).mobilePush,true);
  await store.saveControls({cloudflare:false,github:false,mobilePush:false,telegram:false,markets:['BTCUSD','ETHUSD']});
  assert.deepEqual(await store.readControls(),{account:'ASSTRADES',cloudflare:false,github:false,mobilePush:false,telegram:false,markets:['BTCUSD','ETHUSD'],build:BULK10C2_BUILD,locked:false});
  await store.saveControls({cloudflare:true,github:false,mobilePush:true,telegram:true,markets:['BTCUSD','ETHUSD']});
  assert.equal((await store.readControls()).cloudflare,true);
  await assert.rejects(store.saveControls({cloudflare:true,github:true,markets:['BTCUSD','ETHUSD']}),/INVALID_SCANNER_OWNERSHIP/);
 }finally{sql.close();}
});

test('BULK10C2 BTC and ETH have independent push and duplicate prevention',async()=>{
 const base={account:'ASSTRADES',researchOnly:true,autoOrders:false,liveDelivery:false,tf:'15m',candleTs:1760000000000,price:48000,signal:{action:'BUY'}};
 const btc=mobilePushPayload({...base,market:'BTCUSD'});
 const eth=mobilePushPayload({...base,market:'ETHUSD',price:3200});
 assert.match(btc.tag,/BTCUSD/);
 assert.match(eth.tag,/ETHUSD/);
 assert.notEqual(btc.tag,eth.tag);
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('../src/github/background-schema.sql',import.meta.url),'utf8'));
  const db={prepare(q){const stmt=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},async run(){const r=stmt.run(...args);return {success:true,meta:{changes:Number(r.changes)}}}}}};
  sql.exec("CREATE TABLE IF NOT EXISTS v10_delivery_ledger(account TEXT,event_id TEXT,channel TEXT,state TEXT,updated_at INTEGER,PRIMARY KEY(account,event_id,channel))");
  sql.exec("UPDATE v10_background_settings SET mode='CLOUD_ACTIVE',tf='15m' WHERE account='ASSTRADES'");
  const ledger=deliveryLedger(db,'CLOUD');
  const btcEvent={channel:'push',id:'ASSTRADES-V10:BTCUSD:15m:1760000000000:BUY:push'};
  const ethEvent={channel:'push',id:'ASSTRADES-V10:ETHUSD:15m:1760000000000:BUY:push'};
  assert.equal(await ledger.claim(btcEvent,'15m'),true);
  assert.equal(await ledger.claim(btcEvent,'15m'),false);
  assert.equal(await ledger.claim(ethEvent,'15m'),true);
 }finally{sql.close();}
});

test('BULK10C2 production routes persist and synchronize controls with authorization',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('../src/github/background-schema.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0012_notification_settings.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0013_device_sessions.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0017_bulk10c2_controls.sql',import.meta.url),'utf8'));
  const db={prepare(q){const stmt=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},async first(){return stmt.get(...args)},async run(){const r=stmt.run(...args);return {success:true,meta:{changes:Number(r.changes)}}}}},batch:items=>Promise.all(items.map(i=>i.run()))};
  const token='x'.repeat(40),env={CONTROL_TOKEN:token,CONTROL_DB:db};
  const unauthorized=await worker.fetch(new Request('https://629.asstrades.workers.dev/background/controls'),env,{});
  assert.equal(unauthorized.status,401);
  const unlocked=await worker.fetch(new Request('https://629.asstrades.workers.dev/background/device-session',{method:'POST',headers:{Authorization:'Bearer '+token}}),env,{});
  assert.equal(unlocked.status,200);
  const session=await unlocked.json();
  const headers={Authorization:'Bearer '+session.token,'Content-Type':'application/json'};
  const saved=await worker.fetch(new Request('https://629.asstrades.workers.dev/background/controls',{method:'POST',headers,body:JSON.stringify({cloudflare:true,github:false,mobilePush:true,telegram:true,markets:['BTCUSD','ETHUSD']})}),env,{});
  assert.equal(saved.status,200);
  const read=await worker.fetch(new Request('https://629.asstrades.workers.dev/background/controls',{headers}),env,{});
  assert.equal(read.status,200);
  assert.equal((await read.json()).controls.cloudflare,true);
  const locked=await worker.fetch(new Request('https://629.asstrades.workers.dev/background/lock',{method:'POST',headers}),env,{});
  assert.equal(locked.status,200);
  const expired=await worker.fetch(new Request('https://629.asstrades.workers.dev/background/controls',{headers}),env,{});
  assert.equal(expired.status,401);
 }finally{sql.close();}
});

test('delivery API correctly maps all regex captures for BTC and ETH',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('../src/github/background-schema.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0016_telegram_outbox.sql',import.meta.url),'utf8'));
  sql.exec("CREATE TABLE v10_delivery_ledger(account TEXT,event_id TEXT,channel TEXT,state TEXT,updated_at INTEGER,PRIMARY KEY(account,event_id,channel))");
  sql.exec("UPDATE v10_background_settings SET mode='CLOUD_ACTIVE',tf='15m'");
  const db={prepare(q){const stmt=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},async first(){return stmt.get(...args)},async run(){const r=stmt.run(...args);return {success:true,meta:{changes:Number(r.changes)}}}}}};
  const token='x'.repeat(40),env={CONTROL_TOKEN:token,CONTROL_DB:db};
  for(const market of ['BTCUSD','ETHUSD']){
   const ts=Date.now()-300000;
   for(const channel of ['telegram','push']){
    const id=`ASSTRADES-V10:${market}:15m:${ts}:BUY:${channel}`;
    const r=await deliveryApi(new Request(`https://example.test/background/delivery/claim`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({id,channel,tf:'15m'})}),env);
    assert.equal(r.status,200);
   }
  }
 }finally{sql.close();}
});

test('device refresh never extends the original 24-hour expiry',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec("CREATE TABLE v12_device_sessions(token_hash TEXT PRIMARY KEY,expires_at INTEGER NOT NULL)");
  const db={prepare(q){const stmt=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},async first(){return stmt.get(...args)},async run(){const r=stmt.run(...args);return {success:true,meta:{changes:Number(r.changes)}}}}}};
  const token='x'.repeat(40);
  const master=await deviceAuthorization(new Request('https://example.test/background/device-session',{method:'POST',headers:{Authorization:'Bearer '+token}}),{CONTROL_TOKEN:token,CONTROL_DB:db},'/background/device-session');
  const issued=await master.response.json();
  const row=sql.prepare("SELECT expires_at FROM v12_device_sessions").get();
  const refresh=await deviceAuthorization(new Request('https://example.test/background/device-session',{method:'POST',headers:{Authorization:'Bearer '+issued.token}}),{CONTROL_TOKEN:token,CONTROL_DB:db},'/background/device-session');
  const refreshed=await refresh.response.json();
  assert.equal(refreshed.expires,row.expires_at);
  assert.equal(refreshed.refreshed,true);
 }finally{sql.close();}
});

test('D1 market persistence supports BTC-only ETH-only and both',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('../src/github/background-schema.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0012_notification_settings.sql',import.meta.url),'utf8'));
  sql.exec(readFileSync(new URL('../migrations/0017_bulk10c2_controls.sql',import.meta.url),'utf8'));
  const db={prepare(q){const stmt=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},async first(){return stmt.get(...args)},async run(){const r=stmt.run(...args);return {success:true,meta:{changes:Number(r.changes)}}}}}};
  const store=backgroundStore(db);
  for(const markets of [['BTCUSD'],['ETHUSD'],['BTCUSD','ETHUSD']]){
   await store.saveControls({cloudflare:true,github:false,mobilePush:true,telegram:true,markets});
   assert.deepEqual((await store.readControls()).markets,markets);
  }
 }finally{sql.close();}
});
