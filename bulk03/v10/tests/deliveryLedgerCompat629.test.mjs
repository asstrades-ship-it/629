import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryApi} from '../src/github/deliveryApi.mjs';
const token='test-629-only-'.repeat(4);
const slot=Math.floor(Date.now()/300000)*300000;
function fixture({automatic=1,telegram=1,mobile=1,mode='GITHUB_ACTIVE',markets=['BTCUSD']}={}){
 const rows=new Map();
 const db={prepare(sql){return {
  async first(){if(sql.includes('v12_notification_settings'))return {automatic,telegram,mobile};if(sql.includes('v10_background_settings'))return {mode,tf:'5m'};if(sql.includes('v15_monitor_settings'))return {payload:JSON.stringify({alertControlsVersion:1,markets})};throw Error('UNEXPECTED_READ');},
  bind(...args){return {async run(){if(sql.startsWith('INSERT OR IGNORE INTO v10_delivery_ledger')){const [id,channel]=args;if(rows.has(id+channel))return {meta:{changes:0}};rows.set(id+channel,'CLAIMED');return {meta:{changes:1}};}if(sql.startsWith('UPDATE v10_delivery_ledger')){const [status,,id,channel]=args;const key=id+channel;if(rows.get(key)!=='CLAIMED')return {meta:{changes:0}};rows.set(key,status);return {meta:{changes:1}};}throw Error('UNEXPECTED_WRITE');}};}
 };}};
 const env={CONTROL_TOKEN:token,CONTROL_DB:db,HYBRID_FREE_MODE:'true'};
 return {rows,env};
}
const request=(id,channel='telegram',action='claim',auth=token,more={})=>new Request('https://629.asstrades.workers.dev/background/delivery/'+action,{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify({id,channel,...(action==='claim'?{tf:'5m'}:{success:true}),...more})});
const entry=action=>'ASSTRADES-V10:BTCUSD:ENTRY:5m:'+slot+':'+action+':telegram';
const event='ASSTRADES-V10:BTCUSD:5m:'+(slot-300000)+':EVENTS:telegram';
for(const id of ['BUY','SELL','SL','TARGET','EXIT'].map(entry).concat(event))test('guarded fresh claim / finish / no duplicate '+id,async()=>{const {env}=fixture();let r=await deliveryApi(request(id),env);assert.equal(r.status,200);assert.equal((await r.json()).claimed,true);assert.equal((await(await deliveryApi(request(id),env)).json()).claimed,false);assert.equal((await(await deliveryApi(request(id,'telegram','finish'),env)).json()).finished,true);assert.equal((await(await deliveryApi(request(id,'telegram','finish'),env)).json()).finished,false);});
test('deny wrong auth, stale/future/non-aligned/foreign/unapproved IDs and research push',async()=>{const {env,rows}=fixture();assert.equal((await deliveryApi(request(event,'telegram','claim','bad'),env)).status,401);for(const id of [event.replace(String(slot-300000),String(slot-1800000)),event.replace(String(slot-300000),String(slot+300000)),event.replace(String(slot-300000),String(slot-299999)),event.replace('BTCUSD','NOTUSD'),event.replace('ASSTRADES-V10','529'),event.replace('EVENTS','WAIT'),event.replace('telegram','push'),entry('WAIT')])assert.equal((await deliveryApi(request(id,id.endsWith(':push')?'push':'telegram'),env)).status,400,id);assert.equal(rows.size,0);});
test('paused or disabled-market/channel/provider does not claim',async()=>{for(const o of [{automatic:0},{telegram:0},{mode:'STOP'},{mode:'CLOUD_ACTIVE'},{markets:['ETHUSD']}]){const {env,rows}=fixture(o);const r=await deliveryApi(request(event),env);assert.equal(r.status,200);assert.equal((await r.json()).claimed,false);assert.equal(rows.size,0);}});
