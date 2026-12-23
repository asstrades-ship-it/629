import {MARKETS} from '../core/constants.mjs';
import {monitorApi} from './monitorStore.mjs';
import {cloudReadiness} from './cloudReadiness.mjs';
import {cloudCronApi} from './cloudCronApi.mjs';
import {deviceAuthorization} from './deviceAuthorization.mjs';
import {backgroundStore} from './backgroundStore.mjs';
export async function backgroundControlApi(request,env){
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
 const path=new URL(request.url).pathname;
 if(path==='/background/readiness'){
 if(request.method!=='GET')return json({ok:false},405);
 if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return json({ok:false},401);
 return json({ok:true,...cloudReadiness(env)});
 }
 if(path==='/background/cron')return cloudCronApi(request,env);
 if(path!=='/background/monitor'&&path!=='/background/settings'&&path!=='/background/claim'&&path!=='/background/notifications'&&path!=='/background/device-session'&&path!=='/background/controls'&&path!=='/background/lock')return json({ok:false},404);
 if(!env.CONTROL_DB)return json({ok:false,error:'DB_UNAVAILABLE'},503);
 const store=backgroundStore(env.CONTROL_DB);
 try{
 const auth=await deviceAuthorization(request,env,path);if(auth.response)return auth.response;if(!auth.allowed)return json({ok:false,error:'UNAUTHORIZED'},401);
 if(path==='/background/lock'){
  if(request.method!=='POST')return json({ok:false},405);
  return json({ok:true,locked:true});
 }
 if(path==='/background/controls'){
  if(request.method==='GET'){
   const [settings,preferences]=await Promise.all([store.read(),store.readNotifications()]);
   return json({ok:true,controls:{account:'ASSTRADES',cloudflare:settings.mode==='CLOUD_ACTIVE',github:settings.mode==='GITHUB_ACTIVE',mobilePush:preferences.mobile,telegram:preferences.telegram}});
  }
  if(request.method!=='POST')return json({ok:false},405);
  const body=await request.json();
  for(const key of ['cloudflare','github','mobilePush','telegram'])if(typeof body[key]!=='boolean')return json({ok:false,error:'INVALID_CONTROL_SETTING'},400);
  if(env.HYBRID_FREE_MODE==='true'&&body.cloudflare)return json({ok:false,error:'HYBRID_GITHUB_REQUIRED'},409);
  if(body.cloudflare&&body.github)return json({ok:false,error:'CONFLICTING_PROVIDERS'},409);
  if(body.markets!==undefined&&(!Array.isArray(body.markets)||body.markets.some(x=>!MARKETS.includes(x))||new Set(body.markets).size!==body.markets.length))return json({ok:false,error:'INVALID_MARKETS'},400);
  const current=await store.read(),previous=await store.readNotifications();
  const mode=body.cloudflare?'CLOUD_ACTIVE':body.github?'GITHUB_ACTIVE':'STOP';
  await store.save({mode,tf:current.tf});
  await store.saveNotifications({automatic:previous.automatic,mobile:body.mobilePush,telegram:body.telegram});
  const [settings,preferences]=await Promise.all([store.read(),store.readNotifications()]);
  if(settings.mode!==mode||preferences.mobile!==body.mobilePush||preferences.telegram!==body.telegram||preferences.automatic!==previous.automatic)return json({ok:false,error:'PERSISTENCE_VERIFY_FAILED'},503);
  return json({ok:true,controls:{account:'ASSTRADES',cloudflare:settings.mode==='CLOUD_ACTIVE',github:settings.mode==='GITHUB_ACTIVE',mobilePush:preferences.mobile,telegram:preferences.telegram}});
 }
 if(path==='/background/monitor')return await monitorApi(request,env);
 if(path==='/background/settings'&&request.method==='GET')return json({ok:true,settings:await store.read(),hybrid:env.HYBRID_FREE_MODE==='true'});
 if(path==='/background/notifications'&&request.method==='GET')return json({ok:true,preferences:await store.readNotifications()});
 if(request.method!=='POST')return json({ok:false},405);
 const body=await request.json();
 if(path==='/background/notifications')return json({ok:true,preferences:await store.saveNotifications(body)});
 if(path==='/background/settings'){
  if(env.HYBRID_FREE_MODE==='true'&&body.mode==='CLOUD_ACTIVE')return json({ok:false,error:'HYBRID_GITHUB_REQUIRED'},409);
  return json({ok:true,settings:await store.save(body)});
 }
 if(!['GITHUB','CLOUD'].includes(body.provider))return json({ok:false,error:'INVALID_PROVIDER'},400);
 return json({ok:true,claimed:await store.claim(body.provider),researchOnly:true,liveDelivery:false,autoOrders:false});
 }catch{return json({ok:false,error:'CONTROL_REQUEST_FAILED'},400);}
}
