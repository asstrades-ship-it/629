import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const names=['BUY','SELL'];
const hashes=["BBBDC8E525474DDB4723CF3111D12C3E1382D282E471104737DFBB2DAC6FD499","F3FB9493143408021FF39560FA2650CBBEDDE0FFD44F3558C1B013840BAD3467","1C57C41C3C8371EB13660091B832540788FA72EDF514CDAA96C2E2AF08655D46","4F21C6F7254D9B80BF2B1E2CF709283A90DD0F194FBAE34FF4EE91A66915C2EC"];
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

 const text=raw.toString('utf8');
 assert(text.includes('ZONE CHECK: '+name+' CONFIRMED'));
 assert(text.includes('AUTO ORDERS OFF'));
 assert(text.startsWith('TEST ALERT - NOT A LIVE SIGNAL'));
 assert(text.length<=1024);
 assert.equal(png.readUInt32BE(16),2160);
 assert.equal(png.readUInt32BE(20),5310);



 return {name,png,text};
});

console.log('2/2 EXACT PAYLOADS VERIFIED');

if(process.argv.includes('--verify-only'))process.exit(0);

assert.equal(process.env.GITHUB_REPOSITORY,'asstrades-ship-it/629');
assert.equal(process.env.GITHUB_REF,'refs/heads/629-option8-10b8-pricehd');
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

console.log('TELEGRAM DELIVERY '+sent+'/2');
console.log('AUTO ORDERS OFF');
console.log('NO PRODUCTION DEPLOYMENT');

