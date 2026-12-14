import {workerChartPng} from './workerChartPng.mjs';
import {workerWebPush} from './workerWebPush.mjs';
import {loadResearchPushSubscription} from './remotePushSubscription.mjs';
export async function cloudTransport(env,channels,{sendNotification,fetchFn=fetch,loadSubscription=loadResearchPushSubscription}={}){
 const transport={fetchFn,unavailable:{}};
 if(!sendNotification&&env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY)sendNotification=workerWebPush(env,{fetchFn});
 if(channels.telegram){
  if(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID){
   transport.botToken=env.TELEGRAM_BOT_TOKEN;
   transport.chatId=env.TELEGRAM_CHAT_ID;
   transport.renderChart=workerChartPng;
  }else transport.unavailable.telegram='TELEGRAM_NOT_CONFIGURED';
 }
 if(channels.mobile){
  if(typeof sendNotification!=='function')transport.unavailable.push='PUSH_TRANSPORT_NOT_READY';
  else try{
   const result=await loadSubscription({baseUrl:'https://delta-monitor-pro-v10.asstrades.workers.dev/',token:env.CONTROL_TOKEN,fetchFn});
   if(!result.subscription)throw Error('PUSH_SUBSCRIPTION_NOT_READY');
   transport.subscription=result.subscription;
   transport.sendNotification=sendNotification;
  }catch{transport.unavailable.push='PUSH_SUBSCRIPTION_NOT_READY';}
 }
 return transport;
}
