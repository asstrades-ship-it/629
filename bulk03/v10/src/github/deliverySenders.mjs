import {cleanTelegramText629} from './telegramText629.mjs';
import {MARKETS} from '../core/constants.mjs';
import {telegramClient,confirmed} from './telegramClient.mjs';
export function createDeliverySenders({botToken,chatId,subscription,sendNotification,renderChart,chart,charts,testMode=false,entryDelivery=false,fetchFn=fetch,sleep}={}){
 const senders={};
 if(botToken&&chatId){
 const client=telegramClient({botToken,chatId,fetchFn,renderChart,entryRetry:entryDelivery,sleep});
 senders.telegram=async event=>{
 if(event.channel!=='telegram'||!MARKETS.some(m=>event.id.startsWith('ASSTRADES-V10:'+m+':'))||!Array.isArray(event.messages)||(!event.messages.length&&!charts?.length))throw Error('INVALID_EVENT');
 const testing=testMode||event.messages.some(m=>typeof m==='string'&&m.startsWith('RESEARCH TEST'));
 if(charts?.length&&typeof renderChart!=='function')throw Error('INVALID_EVENT');
 await client.verify();
 for(const message of event.messages){
 const allowed=/^(?:RESEARCH TEST — NOT A LIVE SIGNAL|AUTOMATIC RESEARCH — NOT A LIVE SIGNAL|SIGNAL ALERT — FRESH (?:BUY|SELL) — AUTO ORDERS OFF|TRADE MANAGEMENT ALERT — (?:EXIT|SL|TARGET) — NOT A NEW ENTRY — AUTO ORDERS OFF)/;
 if(typeof message!=='string'||!allowed.test(message)||message.length>4096)throw Error('INVALID_MESSAGE');
 const receipt=await client.text(testing?message.replace(/^AUTOMATIC RESEARCH/,'RESEARCH TEST'):cleanTelegramText629(message));
 if(!confirmed(receipt))throw Error('TEXT_UNCONFIRMED');
 }
 let failed=false;
 if(typeof renderChart==='function')for(const frame of charts??(chart?[chart]:[])){
  try{
   const msg=await client.photo(testing?{...frame,historicalTest:true,caption:('TEST • '+(frame.caption??'')).slice(0,1000)}:frame);
   if(!confirmed(msg,true))throw Error('PHOTO_UNCONFIRMED');
   event.receipts?.push(msg.message_id);
  }catch(error){if(entryDelivery){if(!error.telegramDiagnostic)error.telegramDiagnostic={method:'sendPhoto',reason:'PHOTO_UNCONFIRMED_OR_RENDER_FAILURE'};throw error;}if(event.receipts)throw Error('PHOTO_FAILED');failed=true;}
 }
 if(failed)throw Error('PHOTO_FAILED');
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
