import test from 'node:test';
import assert from 'node:assert/strict';
import {runScheduledResearch} from '../src/github/runScheduledResearch.mjs';
const now=1800000;
const control={account:'ASSTRADES',mode:'GITHUB_ACTIVE',researchOnly:true,telegram:false,autoOrders:false,expiresAt:now+900000,timeframe:'15m'};
test('STOP never claims or scans',async()=>{const r=await runScheduledResearch({control:{...control,mode:'STOP'},now,claimSlot:()=>assert.fail(),scan:()=>assert.fail()});assert.equal(r.scanned,false)});
test('claimed slot scans once with safety locks',async()=>{const slots=new Set();const claimSlot=s=>{if(slots.has(s))return false;slots.add(s);return true};let calls=0;const scan=async({env})=>{calls++;assert.equal(env.TELEGRAM_LIVE,'false');assert.equal(env.AUTO_ORDERS,'false');assert.equal(env.ACCOUNT_ISOLATION_ID,'ASSTRADES');return {ok:true,scanned:true,account:'ASSTRADES',researchOnly:true,liveTelegramDispatched:false,results:[{market:'BTCUSD',tf:'15m',ok:true}],events:[]}};const args={control,now,claimSlot,scan};assert.equal((await runScheduledResearch(args)).status.status,'SCAN_OK');assert.equal((await runScheduledResearch(args)).reason,'SLOT_NOT_CLAIMED');assert.equal(calls,1)});
test('missing slot storage fails closed',async()=>assert.equal((await runScheduledResearch({control,now,scan:()=>assert.fail()})).scanned,false));
