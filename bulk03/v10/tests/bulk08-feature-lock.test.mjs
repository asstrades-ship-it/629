import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker/production-entry.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const base='https://629.asstrades.workers.dev',token='x'.repeat(40);
test('manual image selection: all seven combinations, default, invalid and auth',async t=>{
 const original=globalThis.fetch;
 t.after(()=>{globalThis.fetch=original});
 const sent=[];
 globalThis.fetch=async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.telegram.org'){
   if(u.pathname.endsWith('/getMe'))return Response.json({ok:true,result:{username:'asstradesbot'}});
   const photo=opts.body instanceof FormData;
   sent.push(photo?{caption:opts.body.get('caption'),png:Buffer.from(await opts.body.get('photo').arrayBuffer())}:JSON.parse(opts.body).text);
   return Response.json({ok:true,result:{message_id:sent.length,chat:{id:42},photo:[{width:720,height:540,file_id:'fixture'}]}});
  }
  assert.equal(u.hostname,'api.india.delta.exchange');
  const tf=u.searchParams.get('resolution'),span=parseInt(tf)*({m:60000,h:3600000,d:86400000}[tf.at(-1)]);
  const end=Number(u.searchParams.get('end'))*1000;
  const result=Array.from({length:300},(_,i)=>({time:(end-(300-i)*span)/1000,open:92000,high:92100,low:91900,close:92000,volume:5}));
  return Response.json({success:true,result});
 };
 const env={CONTROL_DB:{prepare:sql=>({bind(){return this},first:()=>sql.includes('v15_monitor_settings')?{payload:JSON.stringify({strategies:['S05'],signalTf:'5m'})}:null})},CONTROL_TOKEN:token,TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_CHAT_ID:'42'};
 const call=(key,suffix='')=>worker.fetch(new Request(base+'/background/current-status'+suffix,{method:'POST',headers:{Authorization:'Bearer '+key}}),env);
 assert.equal((await call('bad')).status,401);
 assert.equal(sent.length,0);
 for(const ids of [null,'1','2','3','1,2','1,3','2,3','1,2,3']){
  sent.length=0;
  const reply=await (await call(token,ids===null?'':'?images='+ids)).json();
  assert.equal(reply.ok,true,JSON.stringify(reply));
  const selected=(ids??'3').split(',');
  assert.equal(sent.length,selected.length+1);
  assert.equal(reply.results[0].receipts.length,sent.length);
  assert.match(sent[0],/^TEST — NOT LIVE ENTRY/);
  selected.forEach((id,i)=>{
   const {caption,png}=sent[i+1];
   assert.match(caption,/^TEST — NOT LIVE ENTRY/);
   assert.equal((caption.match(/TEST — NOT LIVE ENTRY/g)??[]).length,1);
   if(id==='1')assert.ok(caption.includes('1m / 3m / 5m / 15m'));
   if(id==='2')assert.ok(caption.includes('30m / 1h / 2h / 4h'));
   assert.equal(png.readUInt32BE(16),id==='3'?1440:2880);
   assert.equal(png.readUInt32BE(20),id==='3'?2180:2640);
  });
 }
 for(const invalid of ['','4','1,1']){sent.length=0;assert.equal((await call(token,'?images='+invalid)).status,400);assert.equal(sent.length,0);}
});

test('approved baseline drift requires explicit review',()=>{const manifest=JSON.parse(readFileSync(new URL('./bulk08-baseline.json',import.meta.url),'utf8'));for(const [file,hash] of Object.entries(manifest)){const data=readFileSync(new URL('../'+file,import.meta.url));assert.equal(createHash('sha256').update(data).digest('hex'),hash,file+' changed: review and explicitly rebaseline');}});
