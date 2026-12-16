import {telegramClient,confirmed} from './telegramClient.mjs';
export function createDeliverySenders({botToken,chatId,subscription,sendNotification,renderChart,chart,charts,fetchFn=fetch}={}){
 const senders={};
 if(botToken&&chatId){
 const client=telegramClient({botToken,chatId,fetchFn,renderChart});
 senders.telegram=async event=>{
 if(event.channel!=='telegram'||!event.id.startsWith('ASSTRADES-V10:BTCUSD:')||!Array.isArray(event.messages)||!event.messages.length)throw Error('INVALID_EVENT');
 await client.verify();
 for(const message of event.messages){
 if(typeof message!=='string'||!['RESEARCH TEST — NOT A LIVE SIGNAL','AUTOMATIC RESEARCH — NOT A LIVE SIGNAL'].some(prefix=>message.startsWith(prefix))||message.length>4096)throw Error('INVALID_MESSAGE');
 await client.text(message);
 }
 if(typeof renderChart==='function')for(const frame of charts??(chart?[chart]:[])){
  try{
   const msg=await client.photo(frame);
   if(event.receipts){
    if(!confirmed(msg,true))throw Error('PHOTO_UNCONFIRMED');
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
