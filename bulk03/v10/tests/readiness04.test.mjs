import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createECDH,createDecipheriv,randomBytes,hkdfSync,createPublicKey,verify} from 'node:crypto';
import {workerWebPush} from '../src/github/workerWebPush.mjs';
import {pushSubscriptionApi} from '../src/github/pushSubscriptionApi.mjs';
import legacy from '../src/worker/legacy-production.mjs';
import {chartLabels} from '../src/github/chartLabels.mjs';
const src=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const api=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {workerWebPush,deliverResearchEvents,drain,enqueue,getDailySessionStartMs,getAvwap1hAnchorMs,getAvwap4hAnchorMs,chartLabels}').toString('base64'));
const key=()=>{const k=createECDH('prime256v1');k.generateKeys();return k};
const receiver=key(),signer=key(),auth=randomBytes(16);
const env={VAPID_PUBLIC_KEY:signer.getPublicKey('base64url'),VAPID_PRIVATE_KEY:signer.getPrivateKey().toString('hex').padStart(64,'0')};
env.VAPID_PRIVATE_KEY=Buffer.from(env.VAPID_PRIVATE_KEY,'hex').toString('base64url');
const sub={endpoint:'https://fcm.googleapis.com/fake',keys:{auth:auth.toString('base64url'),p256dh:receiver.getPublicKey('base64url')}};
const token='t'.repeat(40);
test('independent RFC 8291 decrypt and ES256 signature verify on each push implementation',async()=>{
 for(const make of [workerWebPush,api.workerWebPush]){
  let req;
  await make(env,{fetchFn:async(_,opts)=>{req=opts;return new Response(null,{status:201})}})(sub,'TEST ✓');
  const [h,p,s]=req.headers.Authorization.split('t=')[1].split(',')[0].split('.');
  const claims=JSON.parse(Buffer.from(p,'base64url'));
  assert.equal(claims.aud,new URL(sub.endpoint).origin);
  assert.ok(Math.abs(claims.exp-Date.now()/1000-3600)<10);
  const pub=signer.getPublicKey();
  const k=createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')}});
  assert.ok(verify('sha256',Buffer.from(h+'.'+p),{key:k,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')));
  const b=Buffer.from(req.body),salt=b.subarray(0,16),server=b.subarray(21,86);
  assert.equal(b.readUInt32BE(16),4096);assert.equal(b[20],65);
  const ikm=hkdfSync('sha256',receiver.computeSecret(server),auth,Buffer.concat([Buffer.from('WebPush: info\0'),receiver.getPublicKey(),server]),32);
  const derive=(name,len)=>hkdfSync('sha256',ikm,salt,'Content-Encoding: '+name+'\0',len);
  const d=createDecipheriv('aes-128-gcm',derive('aes128gcm',16),derive('nonce',12));
  d.setAuthTag(b.subarray(-16));
  assert.equal(Buffer.concat([d.update(b.subarray(86,-16)),d.final()]).toString(),'TEST ✓\x02');
 }
});
test('authenticated push check uses no network, returns no subscription and fails closed',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected')});
 for(const handler of [pushSubscriptionApi,api.default.fetch.bind(api.default)]){
  const call=(subscription,secret=token,keys=env)=>handler(new Request('https://629.asstrades.workers.dev/background/push-subscription?check=crypto',{headers:{Authorization:'Bearer '+secret}}),{...keys,CONTROL_TOKEN:token,CONTROL_DB:{prepare:()=>({first:async()=>({enabled:1,subscription_json:JSON.stringify(subscription)})})}});
  assert.equal((await call(sub,'bad')).status,401);
  assert.deepEqual(await (await call(sub)).json(),{ok:true,crypto:true,transportTested:false});
  assert.equal((await (await call({...sub,expirationTime:1})).json()).error,'PUSH_EXPIRED');
  assert.equal((await (await call({...sub,keys:{}})).json()).error,'INVALID_PUSH_KEYS');
  assert.equal((await (await call(sub,token,{...env,VAPID_PUBLIC_KEY:key().getPublicKey('base64url')})).json()).error,'VAPID_PAIR_INVALID');
 }
 assert.equal(mock.mock.callCount(),0);
});
for(const status of [401,403,404,410,429,503,'NETWORK','TIMEOUT'])test('safe push ledger code '+status,async()=>{
 const send=api.workerWebPush(env,{fetchFn:async()=>{
  if(typeof status==='number')return new Response('private-provider-body',{status});
  throw Object.assign(Error(sub.endpoint),{name:status==='TIMEOUT'?'TimeoutError':'TypeError'});
 }});
 const results=await api.deliverResearchEvents({events:[{channel:'push'}],tf:'5m',approved:true,ledger:{claim:()=>true,finish:(_,ok)=>assert.equal(ok,false)},senders:{push:()=>send(sub,'TEST')}});
 assert.deepEqual(results,[{channel:'push',status:'FAILED',errorCode:(typeof status==='number'?'HTTP_':'PUSH_')+status}]);
});
test('old ambiguous writes survive cleanup, cannot be enqueued or sent again',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE v16_telegram_outbox(account TEXT,id TEXT PRIMARY KEY,tf TEXT,created INTEGER,due INTEGER,state TEXT,payload TEXT,part INTEGER);
 CREATE TABLE v10_latest_snapshot(account TEXT,market TEXT,tf TEXT,generated_at INTEGER);
 INSERT INTO v10_latest_snapshot VALUES('ASSTRADES','BTCUSD','5m',1);
 CREATE TABLE v10_background_settings(account TEXT,mode TEXT,tf TEXT);
 INSERT INTO v10_background_settings VALUES('ASSTRADES','CLOUD_ACTIVE','5m');
 CREATE TABLE v12_notification_settings(account TEXT,automatic INTEGER,telegram INTEGER);
 INSERT INTO v12_notification_settings VALUES('ASSTRADES',1,1);`);
 const store={prepare(sql){const q=db.prepare(sql);return {bind:(...args)=>({run:()=>q.run(...args),first:()=>q.get(...args)})}}};
 const enqueue=()=>api.enqueue(store,{market:'BTCUSD',tf:'5m',generatedAt:1,candleTs:1},
  {eventKey:'5m:1',messages:['ASSTRADES BTCUSD TEST'],charts:[]}).run();
 assert.equal(enqueue().changes,1);
 db.exec("UPDATE v16_telegram_outbox SET state='SENDING',part=1");
 for(const now of [172800000,345600000]){
  assert.equal((await api.drain(store,{},now)).status,'EMPTY');
  assert.equal(enqueue().changes,0);
  assert.equal(db.prepare("SELECT count(*) n FROM v16_telegram_outbox WHERE state='UNCERTAIN' AND payload='' AND part=1").get().n,1);
 }
});
test('health preserves scheduler ownership even when preferences are unavailable',async()=>{
 for(const worker of [legacy,api.default])for(const mode of ['CLOUD_ACTIVE','STOP','GITHUB_ACTIVE']){
  const db={prepare:sql=>({first:async()=>{if(sql.includes('notification'))throw Error();return {mode,tf:'5m'}}})};
  const r=await worker.fetch(new Request('https://629.asstrades.workers.dev/health'),{CONTROL_DB:db});
  const data=await r.json();assert.equal(data.scanner,mode);assert.equal(data.autoOrders,false);
 }
});
test('05:30 IST and hourly/four-hour boundaries across year and leap day',()=>{
 for(const day of ['2024-02-29','2025-01-01','2026-12-31'])for(let min=-1;min<=1440;min++){
  const t=Date.parse(day)+min*60000,utc=new Date(t);
  utc.setUTCMinutes(0,0,0);assert.equal(api.getAvwap1hAnchorMs(t),+utc);
  utc.setUTCHours(utc.getUTCHours()-utc.getUTCHours()%4);assert.equal(api.getAvwap4hAnchorMs(t),+utc);
  utc.setUTCHours(0);assert.equal(api.getDailySessionStartMs(t),+utc);
 }
});
test('interpolated text stays within legacy bounds and matches the standalone renderer',()=>{
 const paint=fn=>{const raw=new Uint8Array(301*40).fill(255);fn(raw,301,100,40,2,()=>0,[0,0,0])(1,1,'629');return raw};
 const raw=paint(chartLabels);assert.deepEqual(raw,paint(api.chartLabels));
 assert.ok(raw.some(n=>n>0&&n<255));
 for(let y=0;y<40;y++)for(let x=0;x<100;x++)if(y<2||y>=30||x<2||x>=70)assert.equal(raw[y*301+1+x*3],255);
});

test('workerd dispatches the VAPID request in manual mode and never follows a redirect',async()=>{
 for(const make of [workerWebPush,api.workerWebPush]){
  let requests=0;
  const send=make(env,{fetchFn:async(url,options)=>{
   requests++;
   assert.equal(url,sub.endpoint);
   assert.equal(options.redirect,'manual');
   return Response.redirect('https://redirect.invalid/blocked',307);
  }});
  await assert.rejects(send(sub,'TEST'),{message:'PUSH_REDIRECT'});
  assert.equal(requests,1);
 }
});
test('warm glyph masks preserve coverage across colours, positions and independent images',()=>{
 for(const render of [chartLabels,api.chartLabels]){
  const paint=(ink,x)=>{
   const buf=new Uint8Array(1201*64).fill(255);
   render(buf,1201,400,64,2,()=>x,ink)(0,0,'629 / +1.5',ink,3);
   return buf;
  };
  const first=paint([0,0,0],0);
  assert.notDeepEqual(first,paint([255,10,20],4));
  assert.deepEqual(first,paint([0,0,0],0));
 }
});
