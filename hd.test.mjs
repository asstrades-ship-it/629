import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {wrap629HD} from './worker.mjs';
import {addHD629} from './release/hd629.mjs';
const host='https://629.asstrades.workers.dev',cache=new Map(),env={CONTROL_URL:host,CONTROL_TOKEN:'fake',HD629_ACTIVE:'true',TELEGRAM_CHAT_ID:'42',TELEGRAM_BOT_TOKEN:'dummy',HD629:{put:(k,v,o)=>{assert.equal(o.expirationTtl,172800);cache.set(k,v)},get:k=>cache.get(k)}};
const worker=wrap629HD({fetch:()=>new Response('original'),scheduled:()=>17});
const ctx={waitUntil(){}},send=(u,o)=>worker.fetch(new Request(u,o),env,ctx);
const png=Buffer.alloc(100);png.writeUInt32BE(0x89504e47);png.writeUInt32BE(2160,16);png.writeUInt32BE(5634,20);
const f=new FormData();
const proof=createHash('sha256').update('629:telegram:hd:v1:dummy').digest('hex');
const query=(k,uid=42,token=proof)=>send(host+'/hd629/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':token},body:JSON.stringify({callback_query:{data:k,id:'t',from:{id:uid},message:{photo:[{}],message_id:21,caption:'a',chat:{type:'private',id:42},reply_markup:{inline_keyboard:[[{callback_data:k}]]}}}})});
let edits=0;
globalThis.fetch=async(u,o)=>{
 assert.match(u,/answerCallbackQuery|editMessageMedia/);
 if(u.endsWith('editMessageMedia')){
  const m=JSON.parse(o.body.get('media'));
  assert.equal(m.caption,'a');assert.equal(o.body.get('message_id'),'21');assert.equal(o.body.get('chat_id'),'42');assert.deepEqual(Buffer.from(await o.body.get('original').arrayBuffer()),png);edits++;
 }
 return Response.json({ok:true});
};
test('existing fetch and schedule',async()=>{assert.equal(await (await send(host+'/')).text(),'original');assert.equal(worker.scheduled(),17)});
test('store and restore in place',async()=>{
 assert.equal(await addHD629(f,png,env,send),true);
 const id=JSON.parse(f.get('reply_markup')).inline_keyboard[0][0].callback_data;
 assert.equal((await query(id,42,'bad')).status,403);await query(id,43);assert.equal(edits,0);
 assert.equal((await query(id)).status,200);assert.equal(edits,1);cache.clear();await query(id);assert.equal(edits,1);
});
test('fail open only for normal photo',async()=>{
 for(const fetcher of [send,()=>{throw Error()}]){
 const form=new FormData();assert.equal(await addHD629(form,png,{...env,CONTROL_TOKEN:'wrong'},fetcher),false);assert(!form.has('reply_markup'))}
});
test('invalid PNG',async()=>assert.equal(await addHD629(f,Buffer.alloc(5),env,send),false));
