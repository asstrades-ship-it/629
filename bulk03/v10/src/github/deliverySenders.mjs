export function createDeliverySenders({botToken,chatId,subscription,sendNotification,renderChart,chart,charts,fetchFn=fetch}={}){
 const senders={};
 if(botToken&&chatId){
 const call=async(method,body)=>{
 const r=await fetchFn('https://api.telegram.org/bot'+botToken+'/'+method,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('TELEGRAM_HTTP_FAILURE');
 const data=await r.json();if(data.ok!==true)throw Error('TELEGRAM_REJECTED');return data.result;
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
   const r=await fetchFn('https://api.telegram.org/bot'+botToken+'/sendPhoto',{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!r.ok||(await r.json()).ok!==true)throw Error('PHOTO_FAILED');
  }catch{console.warn('ASSTRADES_TELEGRAM_PHOTO_FAILED_TEXT_SENT');}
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
