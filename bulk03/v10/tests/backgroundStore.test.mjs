import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {backgroundStore} from '../src/github/backgroundStore.mjs';
test('persistent background controls and duplicate protection',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
 sql.exec(readFileSync(new URL('../src/github/background-schema.sql',import.meta.url),'utf8'));
 const db={prepare(q){const stmt=sql.prepare(q);const wrap=(args)=>({bind(...a){return wrap(a)},async first(){return stmt.get(...args)},async run(){const r=stmt.run(...args);return {success:true,meta:{changes:Number(r.changes)}}}});return wrap([])}};
 const s=backgroundStore(db),now=1800000000000;
 assert.equal((await s.read()).mode,'STOP');
 assert.equal(await s.claim('GITHUB',now),false);
 await s.save({mode:'GITHUB_ACTIVE',tf:'15m'},now);
 assert.equal((await backgroundStore(db).read()).tf,'15m');
 assert.equal(await s.claim('CLOUD',now),false);
 assert.equal(await s.claim('GITHUB',now),true);
 assert.equal(await s.claim('GITHUB',now),false);
 await s.save({mode:'CLOUD_ACTIVE',tf:'15m'},now);
 assert.equal(await s.claim('CLOUD',now),false);
 assert.equal(await s.claim('CLOUD',now+900000),true);
 await s.save({mode:'GITHUB_ACTIVE',tf:'5m'},now);
 assert.equal(await s.claim('GITHUB',now+300000),true);
 assert.equal(await s.claimEvent('BTCUSD:15m:BUY:1',now),true);
 assert.equal(await s.claimEvent('BTCUSD:15m:BUY:1',now),false);
 await s.save({mode:'STOP',tf:'5m'},now);
 assert.equal(await s.claim('GITHUB',now+600000),false);
 await assert.rejects(s.save({mode:'INVALID'}));
 await assert.rejects(s.save({tf:'1m'}));
 assert.equal((await s.read()).autoOrders,false);
 }finally{sql.close()}
});
