import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const names=['1_BUY'];
const hashes=["F9763CBC7805C58E073F963A19D955CBF8C6CD50966AE39E38974FC328811551", "C5B31370C8B84F73E3DD6DDD89CA55716745E05C99231DCD43CE78510A3001F2"];
let index=0;
const payloads=names.map(name=>{
 const png=readFileSync('payload/'+name+'_OPTION8_HD.png');
 const raw=readFileSync('payload/'+name+'_TEXT.txt');

 for(const data of [png,raw]){
  assert.equal(
   createHash('sha256').update(data).digest('hex').toUpperCase(),
   hashes[index++],
   'PAYLOAD HASH MISMATCH'
  );
 }

 const text='TEST ALERT - NOT A LIVE SIGNAL\n629 MA ZONE ON\n🟢 WMA12 > EMA21   🔴 WMA12 < EMA21\n🟡 Close inside band takes priority\n629 | HISTORICAL | NO ZONE ENTRY\n'+raw.toString('utf8');

 assert(text.startsWith('TEST ALERT - NOT A LIVE SIGNAL'));
 assert(text.length<=1024);
 assert.equal(png.readUInt32BE(16),2160);
 assert.equal(png.readUInt32BE(20),4050);



 return {name,png,text};
});

console.log('1/1 EXACT PAYLOADS VERIFIED');

if(process.argv.includes('--verify-only'))process.exit(0);

assert.equal(process.env.GITHUB_REPOSITORY,'asstrades-ship-it/629');
assert.equal(process.env.GITHUB_REF,'refs/heads/629-option8-zone-colours-uat');
assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');

const token=String(process.env.TELEGRAM_BOT_TOKEN??'').trim();
const chat=String(process.env.TELEGRAM_CHAT_ID??'').trim();

assert(token&&chat,'TELEGRAM CONFIGURATION MISSING');

const api='https://api.telegram.org/bot'+encodeURIComponent(token)+'/';


async function call(method,body){
  let response;

  try {
    response=await fetch(api+method,{
      method:'POST',
      redirect:'error',
      signal:AbortSignal.timeout(45000),
      ...(body instanceof FormData
        ? {body}
        : {
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify(body)
          })
    });
  } catch {
    console.log(JSON.stringify({
      method,
      reason:'NETWORK_OR_TLS_FAILURE'
    }));
    throw Error('TELEGRAM NETWORK FAILURE - STOP');
  }

  let data;

  try {
    data=await response.json();
  } catch {
    console.log(JSON.stringify({
      method,
      httpStatus:response.status,
      reason:'INVALID_RESPONSE'
    }));
    throw Error('INVALID TELEGRAM RESPONSE - STOP');
  }

  console.log(JSON.stringify({
    method,
    httpStatus:response.status,
    apiCode:Number.isInteger(data.error_code)
      ? data.error_code : null,
    ok:data.ok===true
  }));

  if(!response.ok || data.ok!==true){
    throw Error('TELEGRAM REJECTED - STOP');
  }

  return data.result;
}

const bot=await call('getMe',{});

assert.equal(
 bot.username.toLowerCase(),
 'asstradesbot',
 'WRONG TELEGRAM BOT'
);


const destination=await call('getChat',{chat_id:chat});

const destinationOK=chat.startsWith('@')
  ? ('@'+destination.username).toLowerCase()===chat.toLowerCase()
  : String(destination.id)===chat;

assert(destinationOK,'DESTINATION MISMATCH');

console.log('BOT IDENTITY PASS');
console.log('DESTINATION PASS');

if(process.argv.includes('--preflight-only')){
  console.log('PREFLIGHT PASS - NO TELEGRAM SEND');
  process.exit(0);
}

let sent=0;


for(const p of payloads){
 console.log('SENDING '+p.name);

 const form=new FormData();
 form.set('chat_id',chat);
 form.set('caption',p.text);
 form.set('document',new Blob([p.png],{
  type:'image/png'
 }),p.name+'.png');

 const result=await call('sendDocument',form);

 assert(Number.isSafeInteger(result.message_id));
 assert(result.document?.file_id); assert.equal(result.document.file_size,p.png.length);

 const correctChat=chat.startsWith('@')
  ? ('@'+result.chat.username).toLowerCase()===chat.toLowerCase()
  : String(result.chat.id)===chat;

 assert(correctChat,'DESTINATION MISMATCH');

 sent++;

 console.log(JSON.stringify({
  alert:p.name,
  delivered:true,
  messageId:result.message_id,
  count:sent
 }));

 await new Promise(r=>setTimeout(r,2000));
}

console.log('TELEGRAM DELIVERY '+sent+'/1');
console.log('AUTO ORDERS OFF');
console.log('NO PRODUCTION DEPLOYMENT');

