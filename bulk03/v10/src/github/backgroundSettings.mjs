export function normalizeBackgroundSettings(input={}){
 const mode=input.mode??'STOP';
 if(!['STOP','GITHUB_ACTIVE','CLOUD_ACTIVE'].includes(mode))throw Error('INVALID_MODE');
 const tf=input.tf??'15m';
 if(!['5m','15m'].includes(tf))throw Error('INVALID_TF');
 return {account:'ASSTRADES',mode,tf,researchOnly:true,autoOrders:false,liveDelivery:false};
}
export function backgroundSlot(settings,provider,nowMs=Date.now()){
 const s=normalizeBackgroundSettings(settings);
 if(!Number.isSafeInteger(nowMs)||nowMs<0)throw Error('INVALID_TIME');
 if(s.mode==='STOP'||s.mode!==provider+'_ACTIVE')return null;
 const interval=s.tf==='5m'?300000:900000;
 return {account:s.account,tf:s.tf,slot:Math.floor(nowMs/interval)*interval};
}
