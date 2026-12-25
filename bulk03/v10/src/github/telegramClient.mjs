// A lost reply to a write cannot distinguish delivery from non-delivery.
export function telegramClient({botToken,chatId,fetchFn=fetch,renderChart}){
 const api='https://api.telegram.org/bot'+encodeURIComponent(String(botToken).trim())+'/';
 async function call(method,body){
  const multipart=body instanceof FormData;
  let response,data;
  try{
   response=await fetchFn(api+method,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),
    ...(multipart?{body}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
   data=await response.json();
  }catch{
   throw Object.assign(Error('TELEGRAM_HTTP_FAILURE'),{uncertain:method!=='getMe',retry:method==='getMe'});
  }
  if(!response.ok||data?.ok!==true){
   const code=Number(data?.error_code??response.status);
   const rateLimited=code===429,serverFailure=code>=500;
   throw Object.assign(Error(response.ok?'TELEGRAM_REJECTED':'TELEGRAM_HTTP_FAILURE'),{
    // Only an explicit 429 rejection is safe to retry. Network loss and 5xx
    // responses may follow acceptance, so quarantine the current part.
    uncertain:method!=='getMe'&&(!data||data?.ok!==false||serverFailure),
    retry:rateLimited||(method==='getMe'&&serverFailure),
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
 return {
  async verify(){
   if(!botToken?.trim()||!chatId)throw Object.assign(Error('NOT_CONFIGURED'),{retry:true});
   const bot=await call('getMe',{});
   if(bot?.username?.toLowerCase()!=='asstradesbot')throw Error('BOT_ISOLATION');
  },
  text:message=>call('sendMessage',{chat_id:chatId,text:message}),
  async photo(frame){
   const png=await renderChart(frame);
   const form=new FormData();
   form.set('chat_id',String(chatId));
   form.set('caption',frame.caption??('ASSTRADES '+(frame.market??'BTCUSD')+' | Research candle chart'));
   form.set('photo',new Blob([png],{type:'image/png'}),'btc-chart.png');
   return call('sendPhoto',form);
  }
 };
}
export function confirmed(msg,photo=false){
 return Number.isSafeInteger(msg?.message_id)&&msg.message_id>0&&(!photo||msg.photo?.some(p=>p.file_id&&p.width>0&&p.height>0));
}
