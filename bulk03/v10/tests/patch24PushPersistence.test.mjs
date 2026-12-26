import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {pushSubscriptionApi} from '../src/github/pushSubscriptionApi.mjs';

test('629 push registration preserves existing enabled state',async t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());

 db.exec(`CREATE TABLE v10_push_subscription(
  account TEXT PRIMARY KEY,
  subscription_json TEXT,
  enabled INTEGER,
  updated_at INTEGER
 )`);

 const store={
  prepare(sql){
   const q=db.prepare(sql);
   return {
    first:()=>q.get(),
    bind:(...args)=>({
     first:()=>q.get(...args),
     run:()=>{
      const r=q.run(...args);
      return {meta:{changes:Number(r.changes)}};
     }
    })
   };
  }
 };

 const token='x'.repeat(40);
 const env={CONTROL_TOKEN:token,CONTROL_DB:store};

 const subscription={
  endpoint:'https://fcm.googleapis.com/fixture629',
  keys:{
   p256dh:Buffer.alloc(65,4).toString('base64url'),
   auth:Buffer.alloc(16,1).toString('base64url')
  }
 };

 async function call(body){
  const r=await pushSubscriptionApi(
   new Request(
    'https://629.asstrades.workers.dev/background/push-subscription',
    {
     method:body?'POST':'GET',
     headers:{
      Authorization:'Bearer '+token,
      'Content-Type':'application/json'
     },
     ...(body?{
      body:JSON.stringify({account:'ASSTRADES',...body})
     }:{})
    }
   ),env
  );

  assert.equal(r.status,200);
  const result=await r.json();
  assert.equal(result.ok,true);
  return result;
 }

 assert.equal((await call({subscription})).enabled,false);
 assert.equal((await call({enabled:true})).enabled,true);
 assert.equal((await call()).enabled,true);

 assert.equal((await call({subscription})).enabled,true);
 assert.equal((await call()).enabled,true);

 const replacement={
  ...subscription,
  endpoint:'https://fcm.googleapis.com/replacement629'
 };

 assert.equal((await call({subscription:replacement})).enabled,false);
 assert.equal((await call()).enabled,false);

 assert.equal((await call({enabled:true})).enabled,true);
 assert.equal((await call({enabled:false})).enabled,false);
 assert.equal((await call({subscription:replacement})).enabled,false);
 assert.equal((await call()).enabled,false);
});
