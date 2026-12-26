import fs from 'node:fs';
import {workerWebPush} from './workerWebPush.mjs';
import {loadResearchPushSubscription} from './remotePushSubscription.mjs';
const env=process.env;
try {
 const ev=JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
 if(env.GITHUB_REPOSITORY!=='asstrades-ship-it/629'||env.GITHUB_REF!=='refs/heads/629-mobile-push-uat-patch28-2026-12-26'||env.GITHUB_RUN_ATTEMPT!=='1'||ev.before!=='eea681c05f1cb4efcfb7b5fb2c08ddee49127e46')throw Error('TEST_GUARD');
 if(!env.CONTROL_TOKEN||!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)throw Error('TEST_SECRET_MISSING');
 const {subscription,reason}=await loadResearchPushSubscription({baseUrl:'https://629.asstrades.workers.dev/',token:env.CONTROL_TOKEN});
 if(!subscription)throw Error(reason==='PUSH_DISABLED'?'PUSH_DISABLED':'PUSH_NOT_REGISTERED');
 console.log('629 existing enabled subscription verified; no subscription details logged');
 const payload={title:'629 PATCH28 | MOBILE PUSH TEST',body:'One-time cloud delivery verification. NOT A LIVE SIGNAL. Automatic orders OFF. Check Android notification while PC is OFF.',tag:'629-patch28-mobile-test-'+env.GITHUB_RUN_ID,data:{url:'./'}};
 await workerWebPush(env)(subscription,JSON.stringify(payload),{TTL:120});
 console.log('ONE MOBILE PUSH ACCEPTED BY PROVIDER; ANDROID CONFIRMATION REQUIRED');
} catch(e) {
 const code=String(e?.message??'');
 console.error('MOBILE_PUSH_TEST_STOPPED',/^(TEST_GUARD|TEST_SECRET_MISSING|PUSH_DISABLED|PUSH_NOT_REGISTERED|PUSH_CONFIG_HTTP_\d{3}|PUSH_ACCOUNT_MISMATCH|PUSH_CONFIG_INVALID|PUSH_ENDPOINT_INVALID|INVALID_PUSH_ENDPOINT|INVALID_PUSH_KEYS|PUSH_EXPIRED|PUSH_TOO_LARGE|PUSH_ENCRYPTION|VAPID_PAIR_INVALID|PUSH_NETWORK|PUSH_REDIRECT|PUSH_TIMEOUT|PUSH_HTTP_\d{3})$/.test(code)?code:'CONFIG_OR_TRANSPORT_ERROR');
 process.exitCode=1;
}
