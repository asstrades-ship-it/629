import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {backgroundControlApi} from '../src/github/backgroundControlApi.mjs';
function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const p of ['../src/github/background-schema.sql','../migrations/0012_notification_settings.sql','../migrations/0013_device_sessions.sql'])sql.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
 const db={prepare(q){const stmt=sql.prepare(q);const wrap=args=>({bind(...a){return wrap(a)},async first(){return stmt.get(...args)},async run(){return {success:true,meta:{changes:Number(stmt.run(...args).changes)}}}});return wrap([])}};
 const env={CONTROL_TOKEN:'test-only-control-token-'.repeat(3),CONTROL_DB:db};
 const call=(path,{method='GET',body,token=env.CONTROL_TOKEN}={})=>backgroundControlApi(new Request('https://example.test'+path,{method,headers:token?{Authorization:'Bearer '+token,'Content-Type':'application/json'}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env);
 return {sql,env,call};
}
test('legacy controls alias requires authentication and persists provider/channel switches',async()=>{
 const {sql,call}=fixture();
 try{
  assert.equal((await call('/background/controls',{token:''})).status,401);
  const initial=await (await call('/background/controls')).json();
  assert.deepEqual(initial.controls,{account:'ASSTRADES',cloudflare:false,github:false,mobilePush:false,telegram:false});
  const saved=await call('/background/controls',{method:'POST',body:{cloudflare:true,github:false,mobilePush:true,telegram:true,markets:['BTCUSD','ETHUSD']}});
  assert.equal(saved.status,200);
  const read=await (await call('/background/controls')).json();
  assert.deepEqual(read.controls,{account:'ASSTRADES',cloudflare:true,github:false,mobilePush:true,telegram:true});
  const settings=await (await call('/background/settings')).json();
  const notifications=await (await call('/background/notifications')).json();
  assert.equal(settings.settings.mode,'CLOUD_ACTIVE');
  assert.equal(notifications.preferences.automatic,false,'channel toggles must not enable automatic alerts');
  assert.equal(notifications.preferences.mobile,true);
  assert.equal(notifications.preferences.telegram,true);
  assert.equal((await call('/background/controls',{method:'POST',body:{cloudflare:true,github:true,mobilePush:true,telegram:true}})).status,409);
 }finally{sql.close();}
});
test('device sessions rotate only with a valid live device token and lock revokes it',async()=>{
 const {sql,call}=fixture();
 try{
  const first=await (await call('/background/device-session',{method:'POST',body:{}})).json();
  assert.match(first.token,/^device_[a-f0-9]{64}$/);
  const rotated=await call('/background/device-session',{method:'POST',body:{},token:first.token});
  assert.equal(rotated.status,200);
  const second=await rotated.json();
  assert.match(second.token,/^device_[a-f0-9]{64}$/);
  assert.equal((await call('/background/settings',{token:first.token})).status,401);
  assert.equal((await call('/background/settings',{token:second.token})).status,200);
  assert.equal((await call('/background/lock',{method:'POST',body:{},token:second.token})).status,200);
  assert.equal((await call('/background/settings',{token:second.token})).status,401);
  assert.equal((await call('/background/device-session',{method:'POST',body:{},token:'device_'+'f'.repeat(64)})).status,401);
 }finally{sql.close();}
});
