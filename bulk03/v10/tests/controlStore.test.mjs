import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {controlStore} from '../src/github/controlStore.mjs';
test('persistent control schema and atomic claims',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 try{
 sqlite.exec(readFileSync(new URL('../src/github/control-schema.sql',import.meta.url),'utf8'));
 const db={prepare(sql){const s=sqlite.prepare(sql);const wrap=(args=[])=>({bind:(...a)=>wrap(a),first:async()=>s.get(...args),run:async()=>({success:true,meta:{changes:Number(s.run(...args).changes)}})});return wrap()}};
 const store=controlStore(db),now=1800000;
 assert.equal((await store.read()).mode,'STOP');
 assert.equal(await store.claimSlot(now,now),false);
 await store.set('GITHUB_ACTIVE',now);
 assert.equal((await store.read()).expiresAt,now+86400000);
 assert.equal(await store.claimSlot(now,now),true);
 assert.equal(await store.claimSlot(now,now),false);
 await store.set('STOP',now);
 assert.equal(await store.claimSlot(now+900000,now+900000),false);
 await assert.rejects(store.set('SMT',now));
 }finally{sqlite.close()}
});
