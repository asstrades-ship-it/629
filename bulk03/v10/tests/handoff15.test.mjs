import test from 'node:test';
import assert from 'node:assert/strict';
import {autoHandoff} from '../src/execution/autoHandoff.mjs';
test('15m priority and duplicate protection',async()=>{
 const env={AUTO_HANDOFF:'true',AUTO_ORDERS:'false',TELEGRAM_LIVE:'false',PERSISTENT_RESEARCH_LEDGER:'true',RESEARCH_LEDGER_REPOSITORY:'asstrades-ship-it/delta-btc-monitor',RESEARCH_LEDGER_TOKEN:'mock',RESEARCH_LEDGER_BRANCH:'test',HANDOFF_INTERVAL_MINUTES:'15'};
 const fetchFn=async()=>({ok:true,json:async()=>({content:Buffer.from(JSON.stringify({account:'ASSTRADES',mode:'AUTO_RESEARCH'})).toString('base64')})});
 const seen=new Set();
 const claim=async e=>{if(seen.has(e.eventId))return false;seen.add(e.eventId);return true};
 const run=(runner,ms)=>autoHandoff(runner,env,fetchFn,ms,claim);
 assert.equal((await run('GITHUB',779999)).allowed,false);
 assert.equal((await run('CLOUD',0)).allowed,true);
 assert.equal((await run('CLOUD',780000)).allowed,false);
 assert.equal((await run('GITHUB',780000)).reason,'SLOT_ALREADY_CLAIMED');
 assert.equal((await run('GITHUB',1680000)).allowed,true);
 assert.equal((await run('GITHUB',1799999)).allowed,false);
 assert.equal((await run('CLOUD',1800000)).allowed,true);
 assert.equal((await autoHandoff('CLOUD',{...env,TELEGRAM_LIVE:'true'},fetchFn,0,claim)).allowed,false);
});
