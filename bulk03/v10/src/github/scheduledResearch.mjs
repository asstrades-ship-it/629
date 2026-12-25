export function scheduledResearchGate(control,now=Date.now()){
 if(!control||control.account!=='ASSTRADES'||control.mode!=='GITHUB_ACTIVE'||control.researchOnly!==true||control.telegram!==false||control.autoOrders!==false)return {allowed:false,reason:'STOP_OR_UNSAFE'};
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(control.expiresAt)||control.expiresAt<=now)return {allowed:false,reason:'EXPIRED_CONTROL'};
 if(control.timeframe!=='15m')return {allowed:false,reason:'INVALID_TIMEFRAME'};
 return {allowed:true,slot:Math.floor(now/900000)*900000,account:'ASSTRADES',timeframe:'15m'};
}
