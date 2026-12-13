import {publishSnapshot} from './publishSnapshot.mjs';
import {exportSharedSnapshot} from './exportSharedSnapshot.mjs';
export async function runBackground({baseUrl,token,fetchFn=fetch,exportFn=exportSharedSnapshot}={}){
 const base=new URL(baseUrl);
 if(base.protocol!=='https:'||base.username||base.password||typeof token!=='string'||token.length<32)throw Error('INVALID_CONTROL_CONFIG');
 const call=async(path,body)=>{
 const r=await fetchFn(new URL('/background/'+path,base),{method:body?'POST':'GET',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 if(!r.ok)throw Error('CONTROL_HTTP_'+r.status);
 const data=await r.json();if(data.ok!==true)throw Error('CONTROL_REJECTED');return data;
 };
 const {settings:s}=await call('settings');
 if(s?.account!=='ASSTRADES'||s.researchOnly!==true||s.autoOrders!==false||s.liveDelivery!==false)throw Error('SAFETY_LOCK');
 if(s.mode!=='GITHUB_ACTIVE')return {scanned:false,reason:'INACTIVE'};
 if(!['5m','15m'].includes(s.tf))throw Error('INVALID_TF');
 const c=await call('claim',{provider:'GITHUB'});
 if(c.claimed!==true)return {scanned:false,reason:'ALREADY_CLAIMED_OR_STOPPED'};
 const latest=(await call('settings')).settings;
 if(latest.mode!==s.mode||latest.tf!==s.tf||latest.account!=='ASSTRADES'||latest.autoOrders!==false||latest.liveDelivery!==false||latest.researchOnly!==true)return {scanned:false,reason:'SETTINGS_CHANGED'};
 const snapshot=await exportFn({market:'BTCUSD',tf:s.tf,destination:'snapshots/BTCUSD-'+s.tf+'.json'});
 const finalSettings=(await call('settings')).settings;
 if(finalSettings?.mode!==s.mode||finalSettings.tf!==s.tf||finalSettings.account!=='ASSTRADES'||finalSettings.autoOrders!==false||finalSettings.liveDelivery!==false||finalSettings.researchOnly!==true)return {scanned:false,reason:'SETTINGS_CHANGED_AFTER_SCAN'};
 if(exportFn===exportSharedSnapshot)await publishSnapshot({baseUrl,token,snapshot,fetchFn});
 return {scanned:true,snapshot,published:exportFn===exportSharedSnapshot,liveDelivery:false,autoOrders:false};
}
