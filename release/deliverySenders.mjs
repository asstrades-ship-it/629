import {cleanTelegramText629} from './telegramText629.mjs';
import {MARKETS} from '../core/constants.mjs';
import {telegramClient,confirmed} from './telegramClient.mjs';
export function createDeliverySenders({botToken,chatId,subscription,sendNotification,renderChart,chart,charts,testMode=false,entryDelivery=false,compactDelivery=false,fetchFn=fetch,sleep}={}){
 const senders={};
 if(botToken&&chatId){
 const client=telegramClient({botToken,chatId,fetchFn,renderChart,entryRetry:entryDelivery,compactRetry:compactDelivery,sleep});
 senders.telegram=async event=>{
 if(event.channel!=='telegram'||!MARKETS.some(m=>event.id.startsWith('ASSTRADES-V10:'+m+':'))||!Array.isArray(event.messages)||(!event.messages.length&&!charts?.length))throw Error('INVALID_EVENT');
 const testing=testMode||event.messages.some(m=>typeof m==='string'&&m.startsWith('RESEARCH TEST'));
 if(charts?.length&&typeof renderChart!=='function')throw Error('INVALID_EVENT');
 const frames=typeof renderChart==='function'?(charts??(chart?[chart]:[])):[];
 const combined=compactDelivery&&!testing&&frames.length===1&&frames[0].pageNumber===1&&(frames[0].dual629===true||globalThis.process?.env?.HD629_ACTIVE==='true')&&event.messages.length===1;
 const parts=compactDelivery?{text:event.messages.map((_,i)=>({part:i+1,status:'PENDING'})),images:frames.map((frame,i)=>({part:i+1,page:frame.pageNumber??1,status:'PENDING'}))}:null;
 if(parts)event.telegramParts=parts;
 const record=async(part,request,photo=false)=>{
  try{
   const receipt=await request();
   if(!confirmed(receipt,photo))throw Object.assign(Error(photo?'PHOTO_UNCONFIRMED':'TEXT_UNCONFIRMED'),{uncertain:true,telegramDiagnostic:{method:photo?'sendPhoto':'sendMessage',reason:'UNCONFIRMED'}});
   if(part)part.status='SENT';
   return receipt;
  }catch(error){
   if(part)part.status=error.uncertain?'UNCERTAIN':'FAILED';
   throw error;
  }
 };
 await client.verify();
 for(const [i,message] of event.messages.entries()){
 const allowed=/^(?:RESEARCH TEST — NOT A LIVE SIGNAL|AUTOMATIC RESEARCH — NOT A LIVE SIGNAL|SIGNAL ALERT — FRESH (?:BUY|SELL) — AUTO ORDERS OFF|TRADE MANAGEMENT ALERT — (?:EXIT|SL|TARGET) — NOT A NEW ENTRY — AUTO ORDERS OFF)/;
 const compactHeading=/^(?:TRADE MANAGEMENT ALERT|MARKET UPDATE) — NOT A NEW ENTRY — AUTO ORDERS OFF(?:\n|$)/;
 if(typeof message!=='string'||(!allowed.test(message)&&!(compactDelivery&&compactHeading.test(message)))||message.length>4096)throw Error('INVALID_MESSAGE');
 if(combined)continue;
 await record(parts?.text[i],()=>client.text(testing?message.replace(/^AUTOMATIC RESEARCH/,'RESEARCH TEST'):cleanTelegramText629(message)));
 }
 let failed=false;
 for(const [i,frame] of frames.entries()){
  try{
   let caption=combined?cleanTelegramText629(event.messages[0]):'';
   if(caption.length>1024)caption=caption.replace(/\n\nInfo · [^\n]*/g,'').replace(/ · pending/g,'');
   if(caption.length>1024){
    const warning='\n… Additional details omitted';
    const lines=caption.split('\n');
    while(lines.length&&lines.join('\n').length+warning.length>1024)lines.pop();
    caption=lines.join('\n')+warning;
   }
   const msg=await record(parts?.images[i],()=>client.photo(testing?{...frame,historicalTest:true,caption:('TEST • '+(frame.caption??'')).slice(0,1000)}:combined?{...frame,caption}:frame),true);
   if(combined)parts.text[0].status='SENT';
   event.receipts?.push(msg.message_id);
  }catch(error){if(entryDelivery||compactDelivery){if(!error.telegramDiagnostic)error.telegramDiagnostic={method:'sendPhoto',reason:'PHOTO_UNCONFIRMED_OR_RENDER_FAILURE'};throw error;}if(event.receipts)throw Error('PHOTO_FAILED');failed=true;}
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
