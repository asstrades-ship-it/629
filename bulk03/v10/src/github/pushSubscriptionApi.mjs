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
 await db.prepare("INSERT INTO v10_push_subscription(account,subscription_json,enabled,updated_at) VALUES ('ASSTRADES',?,0,?) ON CONFLICT(account) DO UPDATE SET subscription_json=excluded.subscription_json,enabled=0,updated_at=excluded.updated_at").bind(payload,Date.now()).run();
 return json({ok:true,registered:true,enabled:false});
 }catch{return json({ok:false,error:'REGISTRATION_FAILED'},400);}
}
