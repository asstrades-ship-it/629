import {addHD629} from './hd629.mjs';
import {alertDisplayText629} from './telegramText629.mjs';
// A lost reply to a write cannot distinguish delivery from non-delivery.
export function telegramClient({botToken,chatId,fetchFn=fetch,renderChart,entryRetry=false,compactRetry=false,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const api='https://api.telegram.org/bot'+encodeURIComponent(String(botToken).trim())+'/';
 async function once(method,body){
  const multipart=body instanceof FormData;
  let response,data;
  try{
   response=await fetchFn(api+method,{method:'POST',redirect:'manual',signal:AbortSignal.timeout((entryRetry||compactRetry)&&['sendDocument','sendPhoto'].includes(method)?25000:15000),
    ...(multipart?{body}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
   data=await response.json();
  }catch{
   throw Object.assign(Error('TELEGRAM_HTTP_FAILURE'),{uncertain:method!=='getMe',retry:method==='getMe',...((entryRetry||compactRetry)?{telegramDiagnostic:{method,reason:'NETWORK_OR_RESPONSE_FAILURE'}}:{})});
  }
  if(!response.ok||data?.ok!==true){
   const code=Number(data?.error_code??response.status);
   const rateLimited=code===429,serverFailure=code>=500;
   // Only a definitive Telegram rejection is safe to retry. A transient
   // image-processing rejection is a failed write, not an ambiguous timeout.
   const photoProcessing=compactRetry&&method==='sendPhoto'&&response.status===400&&data?.ok===false&&Number(data.error_code)===400&&/IMAGE_PROCESS_FAILED|failed to process (?:the )?image/i.test(String(data.description??''));
   throw Object.assign(Error(response.ok?'TELEGRAM_REJECTED':'TELEGRAM_HTTP_FAILURE'),{
    // Only an explicit 429 rejection is safe to retry. Network loss and 5xx
    // responses may follow acceptance, so quarantine the current part.
    uncertain:method!=='getMe'&&(!data||data?.ok!==false||serverFailure),
    retry:rateLimited||photoProcessing||(method==='getMe'&&serverFailure),
    photoProcessing,
    explicitRateLimit:rateLimited&&response.status===429&&data?.ok===false&&Number(data?.error_code)===429,
    ...((entryRetry||compactRetry)?{telegramDiagnostic:{method,httpStatus:response.status,apiCode:Number.isInteger(code)?code:undefined,reason:rateLimited?'RATE_LIMIT':photoProcessing?'IMAGE_PROCESSING':serverFailure?'SERVER_FAILURE':'REJECTED'}}:{}),
    delay:Math.max(0,Number(data?.parameters?.retry_after)||0)*1000
   });
  }
  if(method!=='getMe' && data.result?.chat?.id!=null){
    const chat=data.result.chat;
    const matches=String(chatId).startsWith('@')
      ? ('@'+chat.username).toLowerCase()===String(chatId).toLowerCase()
      : String(chat.id)===String(chatId);
    if(!matches)throw Object.assign(Error('TELEGRAM_DESTINATION_MISMATCH'),{uncertain:true});
  }
  return data.result;
 }
 // Only explicit rejection can be retried for a write. Never retry an
 // uncertain write, successful text, or historical ledger claim.
 async function call(method,body){
  let attempt=0;
  for(;;){
   try{return await once(method,body);}
   catch(error){
    if(!(entryRetry||compactRetry)||attempt>=1||!error.retry||error.uncertain||(method!=='getMe'&&!error.explicitRateLimit&&!error.photoProcessing))throw error;
    const delay=Math.max(1000,error.delay??0);
    if(!Number.isFinite(delay)||delay>15000)throw error;
    attempt++;
    await sleep(delay);
   }
  }
 }
 return {
  async verify(){
   if(!botToken?.trim()||!chatId)throw Object.assign(Error('NOT_CONFIGURED'),{retry:true});
   const bot=await call('getMe',{});
   if(bot?.username?.toLowerCase()!=='asstradesbot')throw Error('BOT_ISOLATION');
  },
  text:message=>call('sendMessage',{chat_id:chatId,text:alertDisplayText629(message)}),
  async photo(frame){
   let png;
   try{png=await renderChart(frame);}catch(error){
    // No Telegram request has been attempted; only this render can be retried.
    if(!compactRetry)throw error;
    try{png=await renderChart(frame);}catch{throw Object.assign(Error('PHOTO_RENDER_FAILED'),{telegramDiagnostic:{method:'sendPhoto',reason:'RENDER_FAILURE'}});}
   }
   const form=new FormData();
   form.set('chat_id',String(chatId));
   form.set('caption',alertDisplayText629(frame.caption??('ASSTRADES '+(frame.market??'BTCUSD')+' | Market candle chart')).slice(0,1024));
   if(compactRetry&&frame.pageNumber===1&&globalThis.process?.env?.HD629_ACTIVE==='true'){
    const ok=await addHD629(form,png,process.env,fetchFn);
    console.log(ok?'HD629_SAVED':'HD629_PHOTO_ONLY');
   }
   if(compactRetry&&frame.dual629===true){
    form.set('photo',new Blob([png],{type:'image/png'}),'629-'+frame.market+'-HD.png');
    const m=await call('sendPhoto',form);
    if(!Number.isSafeInteger(m?.message_id)||!confirmed(m,true)||String(m.chat?.id)!==String(chatId)&&!(String(chatId).startsWith('@')&&('@'+m.chat?.username).toLowerCase()===String(chatId).toLowerCase()))throw Object.assign(Error('UNCONFIRMED_PHOTO'),{uncertain:true});
    if(form.has('reply_markup'))console.log(m.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data===JSON.parse(form.get('reply_markup')).inline_keyboard[0][0].callback_data?'HD629_BUTTON_CONFIRMED':'HD629_BUTTON_UNVERIFIED');
    return m;
   }
   form.set('photo',new Blob([png],{type:'image/png'}),'btc-chart.png');
   return call('sendPhoto',form);
  }
 };
}
export function confirmed(msg,photo=false){
 return Number.isSafeInteger(msg?.message_id)&&msg.message_id>0&&(!photo||msg.photo?.some(p=>p.file_id&&p.width>0&&p.height>0));
}
