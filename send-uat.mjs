import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const names=[
 '01_HISTORICAL_BUY',
 '01_HISTORICAL_SELL',
 '02_COMBINED_BUY',
 '02_COMBINED_SELL'
];

const hashes=[
 'E217718C13312D181DE51277E47F80AE60D572A78060728BFE7E7B00DB10C27B',
 'EB42B0D2339C006B558123192F91A634AC56B8A17C9B7E5BB52311F747DC6CCE',
 '502D4A54D496C93C61D208D0441538F1A68758A405B520840EDA8F77DC519D0B',
 'BF721075979E5743DD358B335B847166394A9EE59249B9FF42D258F8398AA7D6',
 '65F30356AC771BAC7519B10A15FCEB67E41463C313A5AE112FCACA910AFB210B',
 'BDB38DAB5BB15DF2808C491AC401DFAC1E305B54697E358E1654E9ED572A94B2',
 '70EDE71060342ABDA7B08DD423CF0DCE670D0433926E2F1AACB56359795F17DE',
 'C889805DCBDEC8101EF685232E6429F10B7CFB6738C11EF946A0F90A663641DA'
];

let index=0;
const payloads=names.map(name=>{
 const png=readFileSync('payload/'+name+'.png');
 const raw=readFileSync('payload/'+name+'.txt');

 for(const data of [png,raw]){
  assert.equal(
   createHash('sha256').update(data).digest('hex').toUpperCase(),
   hashes[index++],
   'PAYLOAD HASH MISMATCH'
  );
 }

 const text=raw.toString('utf8');

 assert(text.startsWith('TEST ALERT - NOT A LIVE SIGNAL'));
 assert(text.length<=1024);
 assert.equal(png.readUInt32BE(16),2160);
 assert.equal(png.readUInt32BE(20),5310);

 if(name.includes('COMBINED')){
  assert(text.includes('SYNTHETIC TEST ONLY'));
 }

 return {name,png,text};
});

console.log('4/4 EXACT PAYLOADS VERIFIED');

if(process.argv.includes('--verify-only'))process.exit(0);

assert.equal(process.env.GITHUB_REPOSITORY,'asstrades-ship-it/629');
assert.equal(process.env.GITHUB_REF,'refs/heads/629-option8-step9d-corrected-uat');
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

console.log('TELEGRAM DELIVERY '+sent+'/4');
console.log('AUTO ORDERS OFF');
console.log('NO PRODUCTION DEPLOYMENT');
