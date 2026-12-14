import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudCronControl} from './cloudCronControl.mjs';
import {notificationChannels} from './backgroundSettings.mjs';
test('cron enable and disable with readback',async()=>{
 let schedules=[];
 const fetchFn=async(url,opts)=>{
  if(opts.method==='PUT')schedules=JSON.parse(opts.body);
  return Response.json({success:true,result:{schedules}});
 };
 const env={CF_CRON_TOKEN:'mock-only',CLOUD_SCAN_READY:'true'};
 assert.equal((await cloudCronControl(env,true,{fetchFn})).configured,true);
 assert.equal(schedules.length,1);
 assert.equal((await cloudCronControl(env,false,{fetchFn})).configured,false);
 assert.equal(schedules.length,0);
});
test('unmanaged cron is preserved',async()=>{
 await assert.rejects(cloudCronControl({CF_CRON_TOKEN:'mock-only'},false,{fetchFn:async()=>Response.json({success:true,result:{schedules:[{cron:'0 * * * *'}]}})}),/UNMANAGED_CRON_PRESENT/);
});
test('provider isolation and STOP',()=>{
 const s={account:'ASSTRADES',mode:'CLOUD_ACTIVE',autoOrders:false,researchOnly:true,liveDelivery:false};
 const p={automatic:true,mobile:true,telegram:true};
 assert.deepEqual(notificationChannels(s,p),{mobile:false,telegram:false});
 assert.deepEqual(notificationChannels(s,p,'CLOUD'),{mobile:true,telegram:true});
 assert.deepEqual(notificationChannels({...s,mode:'STOP'},p,'CLOUD'),{mobile:false,telegram:false});
});
