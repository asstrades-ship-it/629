import {classifyTelegramOutcome} from './deliveryResearch.mjs';
// Standalone transport adapter; deliberately not wired to scheduled scanners.
export async function deliverTelegram(event,{account,enabled=false,token,chatId,claim,fetchFn=fetch}={}){
 if(enabled!==true)return 'DISABLED';
 if(account!=='ASSTRADES'||!/^\d+:[A-Za-z0-9_-]+$/.test(token||'')||!/^[-]?\d+$/.test(String(chatId))||typeof claim!=='function'||typeof event?.eventId!=='string'||!event.eventId||typeof event.text!=='string'||!event.text||event.text.length>4096)throw Error('TELEGRAM_CONFIG_INVALID');
 const base=`https://api.telegram.org/bot${token}/`;
 const call=async(method,body)=>{const r=await fetchFn(base+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000),redirect:'error'});return {status:r.status,body:await r.json()};};
 let identity,chat;
 try{identity=await call('getMe',{});chat=await call('getChat',{chat_id:String(chatId)});}catch{return 'IDENTITY_UNVERIFIED';}
 if(identity.status!==200||identity.body?.ok!==true||identity.body?.result?.username?.toLowerCase()!=='asstradesbot'||chat.status!==200||chat.body?.ok!==true||String(chat.body?.result?.id)!==String(chatId))return 'IDENTITY_UNVERIFIED';
 if(!await claim(event))return 'DUPLICATE';
 try{return classifyTelegramOutcome(await call('sendMessage',{chat_id:String(chatId),text:event.text}));}catch{return 'UNCERTAIN';}
}
