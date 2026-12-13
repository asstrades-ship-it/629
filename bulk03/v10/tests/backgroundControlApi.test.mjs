import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {backgroundControlApi} from '../src/github/backgroundControlApi.mjs';
test('authenticated background control API',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
 sql.exec(readFileSync(new URL('../src/github/background-schema.sql',import.meta.url),'utf8'));
 const db={prepare(q){const stmt=sql.prepare(q);const wrap=args=>({bind(...a){return wrap(a)},async first(){return stmt.get(...args)},async run(){return {success:true,meta:{changes:Number(stmt.run(...args).changes)}}}});return wrap([])}};
 const env={CONTROL_TOKEN:'test-only-token-'.repeat(3),CONTROL_DB:db};
 const call=(path,body,auth=true)=>backgroundControlApi(new Request('https://example.test/background/'+path,{method:body===undefined?'GET':'POST',headers:auth?{Authorization:'Bearer '+env.CONTROL_TOKEN}:{},body:body===undefined?undefined:JSON.stringify(body)}),env);
 assert.equal((await call('settings',undefined,false)).status,401);
 assert.equal((await (await call('settings')).json()).settings.mode,'STOP');
 assert.equal((await (await call('claim',{provider:'GITHUB'})).json()).claimed,false);
 assert.equal((await call('settings',{mode:'GITHUB_ACTIVE',tf:'15m'})).status,200);
 assert.equal((await (await call('claim',{provider:'CLOUD'})).json()).claimed,false);
 assert.equal((await (await call('claim',{provider:'GITHUB'})).json()).claimed,true);
 assert.equal((await (await call('claim',{provider:'GITHUB'})).json()).claimed,false);
 assert.equal((await call('settings',{mode:'INVALID'})).status,400);
 await call('settings',{mode:'STOP'});
 assert.equal((await (await call('claim',{provider:'GITHUB'})).json()).claimed,false);
 }finally{sql.close()}
});
