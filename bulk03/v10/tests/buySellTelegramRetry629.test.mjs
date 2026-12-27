import test from 'node:test';
import assert from 'node:assert/strict';
import {telegramClient} from '../src/github/telegramClient.mjs';
import {createDeliverySenders} from '../src/github/deliverySenders.mjs';
import {deliverResearchEvents} from '../src/github/deliveryLedger.mjs';
const good=(method)=>({ok:true,result:method==='getMe'?{username:'asstradesbot'}:{message_id:11,chat:{id:42},...(method==='sendPhoto'?{photo:[{file_id:'safe',width:2160,height:4050}]}:{})}});
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
const limit=()=>response({ok:false,error_code:429,parameters:{retry_after:1}},429);
const common={botToken:'fake-token',chatId:'42',sleep:async()=>{},renderChart:async()=>new Uint8Array([1,2,3]),entryDelivery:true,charts:[{pageNumber:1,caption:'629 BTCUSD | Image 1'}]};
const event={channel:'telegram',id:'ASSTRADES-V10:BTCUSD:5m:1000:telegram',messages:['SIGNAL ALERT — FRESH BUY — AUTO ORDERS OFF\n629 BTCUSD']};
for(const action of ['BUY','SELL'])test(action+' explicit rejection retries only photo, text never repeated',async()=>{
 const calls=[];const sender=createDeliverySenders({...common,fetchFn:async u=>{const m=u.split('/').at(-1);calls.push(m);return m==='sendPhoto'&&calls.filter(x=>x===m).length===1?limit():response(good(m));}}).telegram;
 await sender({...event,messages:[event.messages[0].replace('BUY',action)]});assert.deepEqual(calls,['getMe','sendMessage','sendPhoto','sendPhoto']);
});
test('text rejection retries independently; confirmed image sent once',async()=>{
 const calls=[];await createDeliverySenders({...common,fetchFn:async u=>{const m=u.split('/').at(-1);calls.push(m);return m==='sendMessage'&&calls.filter(x=>x===m).length===1?limit():response(good(m));}}).telegram(event);
 assert.deepEqual(calls,['getMe','sendMessage','sendMessage','sendPhoto']);
});
for(const mode of ['network','500','400','long429'])test('no repeated write on '+mode,async()=>{
 const calls=[];const sender=createDeliverySenders({...common,fetchFn:async u=>{const m=u.split('/').at(-1);calls.push(m);if(m!=='sendPhoto')return response(good(m));if(mode==='network')throw Error('lost reply');if(mode==='long429')return response({ok:false,error_code:429,parameters:{retry_after:60}},429);const status=Number(mode);return response({ok:false,error_code:status},status);}}).telegram;
 const ledger={claim:async()=>true,finish:async(e,ok)=>assert.equal(ok,false)};
 const [r]=await deliverResearchEvents({events:[event],tf:'5m',ledger,senders:{telegram:sender},approved:true});
 assert.equal(r.status,'FAILED');assert.equal(r.telegramDiagnostic.method,'sendPhoto');assert.deepEqual(calls,['getMe','sendMessage','sendPhoto']);
});
test('standalone does not opt into retry',async()=>{let sends=0;const c=telegramClient({...common,entryRetry:false,fetchFn:async()=>{sends++;return limit()}});await assert.rejects(()=>c.text('test'));assert.equal(sends,1)});
test('getMe read may retry, but never repeat an uncertain text write',async()=>{const calls=[];const c=telegramClient({...common,entryRetry:true,fetchFn:async u=>{const m=u.split('/').at(-1);calls.push(m);if(m==='getMe'&&calls.length===1)throw Error('network');if(m==='sendMessage')throw Error('lost');return response(good(m));}});await c.verify();await assert.rejects(()=>c.text('test'));assert.deepEqual(calls,['getMe','getMe','sendMessage'])});
