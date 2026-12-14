import {loadResearchPushSubscription} from './remotePushSubscription.mjs';

export async function cloudTransport(env,channels,{sendNotification,fetchFn=fetch}={}){
 const transport={fetchFn};
 if(channels.telegram){
  if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)throw Error('TELEGRAM_NOT_CONFIGURED');
  transport.botToken=env.TELEGRAM_BOT_TOKEN;
  transport.chatId=env.TELEGRAM_CHAT_ID;
 }
 if(channels.mobile){
  if(typeof sendNotification!=='function')throw Error('PUSH_TRANSPORT_NOT_READY');
  const result=await loadResearchPushSubscription({baseUrl:'https://delta-monitor-pro-v10.asstrades.workers.dev/',token:env.CONTROL_TOKEN,fetchFn});
  if(!result.subscription)throw Error('PUSH_SUBSCRIPTION_NOT_READY');
  transport.subscription=result.subscription;
  transport.sendNotification=sendNotification;
 }
 return transport;
}
