export async function loadResearchPushSubscription({baseUrl,token,fetchFn=fetch}={}){
 const u=new URL(baseUrl);
 if(u.origin!=='https://delta-monitor-pro-v10.asstrades.workers.dev'||u.pathname!=='/'||u.search||u.hash||u.username||u.password||typeof token!=='string'||token.length<32)throw Error('INVALID_CONTROL_CONFIG');
 const r=await fetchFn(u.origin+'/background/push-subscription/transport',{headers:{Authorization:'Bearer '+token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('PUSH_CONFIG_HTTP_'+r.status);
 const b=await r.json();
 if(b.ok!==true||b.account!=='ASSTRADES')throw Error('PUSH_ACCOUNT_MISMATCH');
 if(b.enabled!==true)return {subscription:null,reason:'PUSH_DISABLED'};
 const s=b.subscription;
 if(!s?.endpoint||!s.keys?.p256dh||!s.keys?.auth)throw Error('PUSH_CONFIG_INVALID');
 const endpoint=new URL(s.endpoint);
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.port||endpoint.hash||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(endpoint.hostname))throw Error('PUSH_ENDPOINT_INVALID');
 return {subscription:s,reason:'PUSH_READY'};
}
