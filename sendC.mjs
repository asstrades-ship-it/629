import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const names=['BUY','SELL'];
const hashes=["D6CE982CF7C2AB8FAB9FBB9E1DB5B874BC87544FF4CA7CD254212FF3B9BFF909","6BD6971F428621EBDC679F4425CF26A5B10800D3B2D5CD31C4C41908F9343C24","8BF8183861A3B7A3D55AF56F9AD00E52BF638BC99850FDD7B7BAD6000019AC86","7C7005D355FE4D75535C92D923C4CE2CC2317C4A44F1BE09F90EA114E33949E7"];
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
 assert(text.includes('HOLD '+name)&&text.includes('FRESH '+name)&&text.includes('15M '+name+' CONFIRMED')&&text.indexOf('① WMA')<text.indexOf('② MA ZONE'));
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
assert.equal(process.env.GITHUB_REF,'refs/heads/629-option-c-mobile1');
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


