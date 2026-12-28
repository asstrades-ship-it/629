import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeliverySenders} from '../src/github/deliverySenders.mjs';
import {deliverResearchEvents} from '../src/github/deliveryLedger.mjs';
const id='ASSTRADES-V10:BTCUSD:5m:1798431600000:EVENTS:telegram';
const heading='TRADE MANAGEMENT ALERT — NOT A NEW ENTRY — AUTO ORDERS OFF';
const event=()=>({channel:'telegram',id,messages:[heading+'\n629 BTCUSD\n🟢 HOLD SELL — EXISTING SIGNAL']});
const success=method=>Response.json({ok:true,result:method==='getMe'?{username:'asstradesbot'}:{message_id:7,chat:{id:42},photo:[{file_id:'test',width:2160,height:4050}]}});
const rejection=(code,description='')=>Response.json({ok:false,error_code:code,description,parameters:{retry_after:1}},{status:code});
const setup=({photoFailure,renderFailure,charts=[{pageNumber:1,market:'BTCUSD',caption:'629 BTCUSD Image 1'}],compactDelivery=true}={})=>{
 const calls=[],claimed=new Set(),finished=[],renders=[];
 let photos=0;
 const senders=createDeliverySenders({botToken:'fake',chatId:'42',charts,compactDelivery,sleep:async()=>{},renderChart:async frame=>{renders.push(frame.pageNumber);if(renderFailure&&renders.length===1)throw Error('RENDER');return new Uint8Array([1]);},fetchFn:async url=>{const method=url.split('/').at(-1);calls.push(method);if(method==='sendPhoto'&&++photos===1&&photoFailure)return photoFailure();return success(method);}});
 const ledger={claim:async e=>{if(claimed.has(e.id))return false;claimed.add(e.id);return true;},finish:async(e,ok)=>finished.push(ok)};
 const execute=()=>deliverResearchEvents({events:[event()],tf:'5m',ledger,senders,approved:true});
 return {calls,finished,execute,renders};
};
test('compact HOLD real sender accepts heading and retries only rate-limited photo',async()=>{
 const t=setup({photoFailure:()=>rejection(429)});
 const [r]=await t.execute();assert.equal(r.status,'SENT');assert.deepEqual(r.telegramParts,{text:[{part:1,status:'SENT'}],images:[{part:1,page:1,status:'SENT'}]});assert.deepEqual(t.calls,['getMe','sendMessage','sendPhoto','sendPhoto']);
 assert.equal((await t.execute())[0].status,'SKIPPED');assert.deepEqual(t.finished,[true]);
});
test('definitive image processing rejection is retried once, no duplicate text',async()=>{const t=setup({photoFailure:()=>rejection(400,'Bad Request: IMAGE_PROCESS_FAILED')});assert.equal((await t.execute())[0].status,'SENT');assert.deepEqual(t.calls,['getMe','sendMessage','sendPhoto','sendPhoto']);});
test('lost photo response is uncertain, never replay text or photo',async()=>{const t=setup({photoFailure:()=>{throw Error('TIMEOUT');}});const [r]=await t.execute();assert.equal(r.status,'FAILED');assert.equal(r.telegramParts.text[0].status,'SENT');assert.equal(r.telegramParts.images[0].status,'UNCERTAIN');assert.equal(r.telegramDiagnostic.method,'sendPhoto');assert.equal((await t.execute())[0].status,'SKIPPED');assert.deepEqual(t.calls,['getMe','sendMessage','sendPhoto']);});
test('permanent image rejection logs partial failure without blind retry',async()=>{const t=setup({photoFailure:()=>rejection(400,'wrong file type')});const [r]=await t.execute();assert.equal(r.status,'FAILED');assert.equal(r.telegramParts.text[0].status,'SENT');assert.equal(r.telegramParts.images[0].status,'FAILED');assert.equal(r.telegramDiagnostic.apiCode,400);assert.deepEqual(t.calls,['getMe','sendMessage','sendPhoto']);});
test('safe render retry occurs before any image write',async()=>{const t=setup({renderFailure:true});assert.equal((await t.execute())[0].status,'SENT');assert.deepEqual(t.renders,[1,1]);assert.deepEqual(t.calls,['getMe','sendMessage','sendPhoto']);});
test('compact heading is not accepted by legacy unrelated path',async()=>{const t=setup({compactDelivery:false});assert.equal((await t.execute())[0].status,'FAILED');assert.deepEqual(t.calls,['getMe']);});
