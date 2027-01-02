import {loadResearchPushSubscription} from './remotePushSubscription.mjs';
import {workerWebPush} from './workerWebPush.mjs';
const baseUrl='https://629.asstrades.workers.dev';
try {
 const h=await (await fetch(baseUrl+'/health',{redirect:'error'})).json();
 if(h.app!=='629'||h.autoOrders!==false||!h.mobile)throw Error('NOT_READY');
 const {subscription}=await loadResearchPushSubscription({baseUrl,token:process.env.CONTROL_TOKEN});
 if(!subscription||new URL(subscription.endpoint).hostname!=='fcm.googleapis.com')throw Error('NO_FCM');
 await workerWebPush(process.env)(subscription,JSON.stringify({title:'629 Android TEST',body:'Push verification only. No trade signal. Auto orders OFF.',tag:'629-check-0b1d188',data:{url:'./'}}));
 console.log('629_FCM_ACCEPTED');
} catch(e){console.error(/^[A-Z_0-9]{1,50}$/.test(e.message)?e.message:'VERIFY_FAILED');process.exitCode=1}
