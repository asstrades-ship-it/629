import {setCloudCron} from './cronClient.mjs';
export function mountCronControls(container,{getToken,onVerified=()=>{},ready=false,client=setCloudCron}={}){
 const status=document.createElement('p');
 status.setAttribute('role','status');
 status.textContent=ready?'Cron status not verified':'Cloud Cron not ready';
 const buttons=[true,false].map(enabled=>{
  const b=document.createElement('button');
  b.type='button';b.textContent=enabled?'Cloud Cron ON':'Cloud Cron OFF';
  b.disabled=!ready;
  b.onclick=async()=>{
   buttons.forEach(x=>x.disabled=true);
   try{
    const token=await getToken();
    if(!token||token.startsWith('device_'))throw Error('Admin control token required');
    const result=await client({enabled,token});
    status.textContent='Cron '+(result.configured?'ON':'OFF')+(result.propagationPending?' — propagation pending':' — verified');
    await onVerified(result);
   }catch{status.textContent='Cron change not verified. Reload settings before retrying.';}
   finally{buttons.forEach(x=>x.disabled=!ready);}
  };
  return b;
 });
 container.append(...buttons,status);
 return {buttons,status};
}
