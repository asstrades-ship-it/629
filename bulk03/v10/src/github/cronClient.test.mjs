import test from 'node:test';
import assert from 'node:assert/strict';
import {setCloudCron} from './cronClient.mjs';
const token='x'.repeat(32);
test('verified cron OFF',async()=>{
 const result=await setCloudCron({enabled:false,token,fetchFn:async(url,opts)=>{
 assert.equal(JSON.parse(opts.body).enabled,false);
 return Response.json({ok:true,configured:false,propagationPending:true});
 }});
 assert.equal(result.configured,false);
});
test('reject unverified ON',async()=>{
 await assert.rejects(setCloudCron({enabled:true,token,fetchFn:async()=>Response.json({ok:true,configured:false})}),/CRON_NOT_VERIFIED/);
});
test('reject missing token',async()=>{
 await assert.rejects(setCloudCron({enabled:true,token:''}),/INVALID_CONTROL/);
});
