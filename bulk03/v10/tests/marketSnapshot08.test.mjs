import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {MARKETS} from '../src/core/constants.mjs';
import {snapshotApi} from '../src/github/snapshotApi.mjs';
import {enqueue} from '../src/github/telegramOutbox.mjs';
const code=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const worker=await import('data:text/javascript;base64,'+Buffer.from(code+'\nexport {snapshotApi,enqueue};').toString('base64'));
for(const [name,api] of Object.entries({worker,modular:{snapshotApi,enqueue}})){
 test(name+' D1 isolation: concurrent markets retain distinct running plans, target hits and identical event keys',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec(`CREATE TABLE v10_background_settings(account,mode,tf);
   INSERT INTO v10_background_settings VALUES('ASSTRADES','CLOUD_ACTIVE','5m');
   CREATE TABLE v10_latest_snapshot(account,market,tf,candle_ts,generated_at,payload,PRIMARY KEY(account,market,tf));
   CREATE TABLE v16_telegram_outbox(account,id PRIMARY KEY,tf,created,due,state,payload);`);
  const env={CONTROL_TOKEN:'x'.repeat(40),CONTROL_DB:{prepare:q=>({bind:(...args)=>({run:()=>({meta:db.prepare(q).run(...args)}),first:()=>db.prepare(q).get(...args)})})}};
  const url='https://example.invalid/background/snapshot?tf=5m&market=';
  const generatedAt=Date.now(),candleTs=Math.floor(generatedAt/300000)*300000-300000;
  await Promise.all(MARKETS.map(async (market,i)=>{
   const s={version:1,account:'ASSTRADES',market,tf:'5m',generatedAt,candleTs,price:100+i,fastCloses:{},
    autoOrders:false,liveDelivery:false,researchOnly:true,researchPlan:{entry:100+i,stop:99+i},
    alertState:{targets:[{hit:i%2===0}]},entryFrame:'5m',entryChecks:{trend:'PASS'}};
   const save=()=>api.snapshotApi(new Request(url+market,{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN},body:JSON.stringify(s)}),env,'CLOUD',null);
   assert.equal((await save()).status,200);
   assert.equal((await save()).status,409);
   const job=()=>api.enqueue(env.CONTROL_DB,s,{eventKey:'5m:'+candleTs,charts:[],messages:[]}).run();
   assert.equal(job().meta.changes,1);
   assert.equal(job().meta.changes,0);
   const restored=await (await api.snapshotApi(new Request(url+market),env)).json();
   for(const k of ['market','researchPlan','alertState','entryFrame','entryChecks'])assert.deepEqual(restored[k],s[k]);
  }));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM v16_telegram_outbox').get().n,MARKETS.length);
  assert.equal((await api.snapshotApi(new Request(url+'BAD'),env)).status,400);
  db.exec("UPDATE v10_latest_snapshot SET payload=(SELECT payload FROM v10_latest_snapshot WHERE market='BTCUSD') WHERE market='ETHUSD'");
  assert.equal((await api.snapshotApi(new Request(url+'ETHUSD'),env)).status,404);
 });
}
