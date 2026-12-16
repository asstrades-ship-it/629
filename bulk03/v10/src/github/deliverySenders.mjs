export function createDeliverySenders({botToken,chatId,subscription,sendNotification,renderChart,chart,charts,fetchFn=fetch}={}){
 const senders={};
 if(botToken&&chatId){
 const api='https://api.telegram.org/bot'+encodeURIComponent(String(botToken).trim())+'/';
 const call=async(method,body)=>{
 try{
 const r=await fetchFn(api+method,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('TELEGRAM_HTTP_FAILURE');
 const data=await r.json();if(data.ok!==true)throw Error('TELEGRAM_REJECTED');return data.result;
 }catch(e){
  const kind=e?.name==='TimeoutError'?'TIMEOUT':e?.name==='TypeError'?'TYPE':['TELEGRAM_HTTP_FAILURE','TELEGRAM_REJECTED'].includes(e?.message)?e.message:'OTHER';
  console.warn(JSON.stringify({component:'ASSTRADES_TELEGRAM_API',method,kind}));
  throw e;
 }
 };
 senders.telegram=async event=>{
 if(event.channel!=='telegram'||!event.id.startsWith('ASSTRADES-V10:BTCUSD:')||!Array.isArray(event.messages)||!event.messages.length)throw Error('INVALID_EVENT');
 const bot=await call('getMe',{});
 if(bot?.username?.toLowerCase()!=='asstradesbot')throw Error('BOT_ISOLATION');
 for(const message of event.messages){
 if(typeof message!=='string'||!['RESEARCH TEST — NOT A LIVE SIGNAL','AUTOMATIC RESEARCH — NOT A LIVE SIGNAL'].some(prefix=>message.startsWith(prefix))||message.length>4096)throw Error('INVALID_MESSAGE');
 await call('sendMessage',{chat_id:chatId,text:message});
 }
 if(typeof renderChart==='function')for(const frame of charts??(chart?[chart]:[])){
  try{
   const png=await renderChart(frame);
   const form=new FormData();form.set('chat_id',String(chatId));form.set('caption',frame.caption??'ASSTRADES BTCUSD | Research candle chart');form.set('photo',new Blob([png],{type:'image/png'}),'btc-chart.png');
   const r=await fetchFn(api+'sendPhoto',{method:'POST',body:form,redirect:'manual',signal:AbortSignal.timeout(15000)});
   const response=await r.json();
   if(!r.ok||response.ok!==true)throw Error('PHOTO_FAILED');
   if(event.receipts){
    const msg=response.result;
    if(!Number.isSafeInteger(msg?.message_id)||msg.message_id<=0||!Array.isArray(msg.photo)||!msg.photo.some(p=>p.file_id&&p.width>0&&p.height>0))throw Error('PHOTO_UNCONFIRMED');
    event.receipts.push(msg.message_id);
   }
  }catch{if(event.receipts)throw Error('PHOTO_FAILED');console.warn('ASSTRADES_TELEGRAM_PHOTO_FAILED_TEXT_SENT');}
 }
 };
 }
 if(subscription&&typeof sendNotification==='function'){
 senders.push=async event=>{
 if(event.channel!=='push'||!event.id.startsWith('ASSTRADES-V10:BTCUSD:')||!/^ASSTRADES (?:V(?:10|11) TEST|V12 AUTO RESEARCH) \|/.test(event.payload?.title??'')||!subscription.endpoint||!subscription.keys?.p256dh||!subscription.keys?.auth)throw Error('INVALID_PUSH_EVENT');
 await sendNotification(subscription,JSON.stringify(event.payload),{TTL:120});
 };
 }
 return senders;
}
