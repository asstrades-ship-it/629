import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tick} from '../scripts/dispatch-ci.mjs';
const first=1800000;
function fixture(){
 const slots=new Set(),calls=[];
 const env={CI_FIRST_SLOT:first,CI_DISPATCH_TOKEN:'dummy',CI_ONLY_DB:{prepare:()=>({bind:slot=>({run:async()=>{
  const changes=slots.has(slot)?0:1;slots.add(slot);return {success:true,meta:{changes}};
 }})})}};
 const run=(i,patch={},overrides={})=>tick({cron:'2-59/5 * * * *',scheduledTime:first+300000*i+120000},{...env,...patch},{
  now:()=>first+i*300000+120010,post:async(url,r)=>{
   calls.push([url,r.redirect,JSON.parse(r.body)]);return new Response(null,{status:204});
  },...overrides});
 return {calls,run};
}
test('three consecutive CI slots, concurrent duplicate, fixed workflow and disabled channels',async()=>{
 const {run,calls}=fixture();
 assert.deepEqual(await Promise.all([run(0),run(0),run(1),run(2)]),['ACCEPTED','UNCLAIMED','ACCEPTED','ACCEPTED']);
 for(const [i,[url,redirect,body]] of calls.entries()){
  assert.equal(url,'https://api.github.com/repos/asstrades-ship-it/629/actions/workflows/v10-background-scheduler.yml/dispatches');
  assert.equal(redirect,'error');
  assert.deepEqual(body,{ref:'bulk-update-01',inputs:{validation_slot:String(first+300000*i),confirm_telegram_test:false,confirm_push_test:false}});
 }
 assert.equal(calls.length,3);
});
test('lost response is never replayed, missed slot expires, fresh slot resumes',async()=>{
 const {run,calls}=fixture();
 assert.equal(await run(0,{},{post:async()=>{throw Error()}}),'UNKNOWN');
 assert.equal(await run(0),'UNCLAIMED');
 assert.equal(await run(1,{},{now:()=>first+600000}),'STALE_OR_OUTSIDE_TEST');
 assert.equal(await run(2),'ACCEPTED');
 assert.equal(calls.length,1);
});
test('no credentials, production DB, expired window and GitHub rejection fail closed',async()=>{
 const {run}=fixture();
 assert.equal(await run(0,{CI_DISPATCH_TOKEN:''}),'UNAUTHORIZED');
 assert.equal(await run(0,{CONTROL_DB:{}}),'UNAUTHORIZED');
 assert.equal(await run(3),'STALE_OR_OUTSIDE_TEST');
 assert.equal(await run(0,{},{post:()=>new Response(null,{status:403})}),'REJECTED');
});
