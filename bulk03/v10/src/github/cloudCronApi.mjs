import {cloudCronControl} from './cloudCronControl.mjs';
import {backgroundStore} from './backgroundStore.mjs';

export async function cloudCronApi(request,env,{control=cloudCronControl}={}){
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='POST')return json({ok:false},405);
 if(typeof env.CONTROL_TOKEN!=='string'||env.CONTROL_TOKEN.length<32||request.headers.get('Authorization')!=='Bearer '+env.CONTROL_TOKEN)return json({ok:false},401);
 try{
  const body=await request.json();
  if(typeof body.enabled!=='boolean')return json({ok:false,error:'INVALID_SETTING'},400);
  const store=backgroundStore(env.CONTROL_DB);
  const current=await store.read();
  if(body.enabled){
   if(env.CLOUD_SCAN_READY!=='true'||env.CLOUD_DELIVERY_READY!=='true'||env.CLOUD_CRON_READY!=='true')return json({ok:false,error:'NOT_READY'},409);
   if(current.mode!=='CLOUD_ACTIVE')return json({ok:false,error:'CLOUD_MODE_REQUIRED'},409);
  }else if(current.mode==='CLOUD_ACTIVE'){
   await store.save({mode:'STOP',tf:current.tf});
  }
  const result=await control(env,body.enabled,{tf:current.tf});
  return json({ok:true,...result});
 }catch{return json({ok:false,error:'CRON_CONTROL_FAILED'},503);}
}
