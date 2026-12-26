import {workerWebPush} from './workerWebPush.mjs';
export async function pushSubscriptionApi(request,env){
 const origin=request.headers.get('Origin');
 const allowed='https://asstrades-ship-it.github.io';
 const headers={'Cache-Control':'no-store','Vary':'Origin'};
 if(origin===allowed)Object.assign(headers,{'Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'});
 const json=(data,status=200)=>Response.json(data,{status,headers});
 if(origin&&origin!==allowed)return json({ok:false,error:'ORIGIN_DENIED'},403);
 if(request.method==='OPTIONS')return origin===allowed?new Response(null,{status:204,headers}):json({ok:false},403);
 if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(!env.CONTROL_DB)return json({ok:false,error:'DB_UNAVAILABLE'},503);
 try{
 const db=env.CONTROL_DB;
 if(request.method==='GET' && new URL(request.url).pathname==='/background/push-subscription' &&
    new URL(request.url).searchParams.get('check')==='crypto'){
   const row=await db.prepare("SELECT subscription_json,enabled FROM v10_push_subscription WHERE account='ASSTRADES'").first();
   if(row?.enabled!==1)return json({ok:false,error:'NO_ACTIVE_SUBSCRIPTION'},409);
   // The transport is intentionally unreachable. Only exercise local cryptography.
   const send=workerWebPush(env,{fetchFn:async()=>new Response(null,{status:201})});
   try{await send(JSON.parse(row.subscription_json),'TEST');}
   catch(e){return json({ok:false,error:['INVALID_PUSH_ENDPOINT','INVALID_PUSH_KEYS','PUSH_EXPIRED','PUSH_ENCRYPTION','VAPID_PAIR_INVALID'].includes(e.message)?e.message:'INVALID_SUBSCRIPTION'},422);}
   return json({ok:true,crypto:true,transportTested:false});
 }
 if(request.method==='GET' && new URL(request.url).pathname==='/background/push-subscription' &&
       new URL(request.url).searchParams.get('key')==='public'){
      const publicKey=env.VAPID_PUBLIC_KEY?.trim();
      if(!/^[A-Za-z0-9_-]{87}$/.test(publicKey)||atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')+'=').charCodeAt(0)!==4)
        return json({ok:false,error:'VAPID_NOT_CONFIGURED'},503);
      // Verify the pair locally before allowing a device to replace its subscription.
      const privateKey=env.VAPID_PRIVATE_KEY?.trim();
      if(!/^[A-Za-z0-9_-]{43}$/.test(privateKey))return json({ok:false,error:'VAPID_NOT_CONFIGURED'},503);
      try{
        const raw=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
        const b64=a=>btoa(String.fromCharCode(...a)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
        const algo={name:'ECDSA',namedCurve:'P-256'},params={name:'ECDSA',hash:'SHA-256'};
        const sign=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:b64(raw.slice(1,33)),y:b64(raw.slice(33)),d:privateKey},algo,false,['sign']);
        const verify=await crypto.subtle.importKey('raw',raw,algo,false,['verify']);
        const challenge=crypto.getRandomValues(new Uint8Array(32));
        const signature=await crypto.subtle.sign(params,sign,challenge);
        if(!await crypto.subtle.verify(params,verify,signature,challenge))throw Error();
      }catch{return json({ok:false,error:'VAPID_PAIR_INVALID'},503);}
      return json({ok:true,account:'ASSTRADES',publicKey});
    }
    if(new URL(request.url).pathname==='/background/push-subscription/transport'){
 if(origin)return json({ok:false,error:'SERVER_ONLY'},403);
 if(request.method!=='GET')return json({ok:false},405);
 const row=await db.prepare("SELECT subscription_json,enabled FROM v10_push_subscription WHERE account='ASSTRADES'").first();
 return json({ok:true,account:'ASSTRADES',enabled:row?.enabled===1,...(row?.enabled===1?{subscription:JSON.parse(row.subscription_json)}:{})});
 }
 if(new URL(request.url).pathname!=='/background/push-subscription')return json({ok:false},404);
 if(request.method==='GET'){
 const row=await db.prepare("SELECT enabled,updated_at FROM v10_push_subscription WHERE account='ASSTRADES'").first();
 return json({ok:true,account:'ASSTRADES',registered:!!row,enabled:row?.enabled===1});
 }
 if(request.method!=='POST')return json({ok:false},405);
 const raw=await request.text();if(raw.length>8192)return json({ok:false,error:'TOO_LARGE'},413);
 const b=JSON.parse(raw);if(b.account!=='ASSTRADES')return json({ok:false,error:'ACCOUNT_MISMATCH'},400);
 if(b.enabled===true&&!b.subscription){
 const result=await db.prepare("UPDATE v10_push_subscription SET enabled=1,updated_at=? WHERE account='ASSTRADES'").bind(Date.now()).run();
 return result.meta.changes===1?json({ok:true,enabled:true}):json({ok:false,error:'REGISTER_FIRST'},409);
 }
 if(b.enabled===false&&!b.subscription){
 await db.prepare("UPDATE v10_push_subscription SET enabled=0,updated_at=? WHERE account='ASSTRADES'").bind(Date.now()).run();
 return json({ok:true,enabled:false});
 }
 const s=b.subscription,u=new URL(s.endpoint);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname))throw Error('INVALID_ENDPOINT');
 for(const [k,n] of [['p256dh',65],['auth',16]]){
 const v=s.keys?.[k];if(typeof v!=='string'||!/^[A-Za-z0-9_-]+$/.test(v)||atob(v.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(v.length/4)*4,'=')).length!==n)throw Error('INVALID_KEY');
 }
 const payload=JSON.stringify({endpoint:u.href,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}});
 await db.prepare("INSERT INTO v10_push_subscription(account,subscription_json,enabled,updated_at) VALUES ('ASSTRADES',?,0,?) ON CONFLICT(account) DO UPDATE SET subscription_json=excluded.subscription_json,enabled=CASE WHEN v10_push_subscription.subscription_json=excluded.subscription_json THEN v10_push_subscription.enabled ELSE 0 END,updated_at=excluded.updated_at").bind(payload,Date.now()).run();
 const saved=await db.prepare("SELECT enabled FROM v10_push_subscription WHERE account='ASSTRADES'").first();
  return json({ok:true,registered:true,enabled:saved?.enabled===1});
 }catch{return json({ok:false,error:'REGISTRATION_FAILED'},400);}
}
