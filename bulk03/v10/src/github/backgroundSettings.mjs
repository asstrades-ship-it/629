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

export function normalizeNotificationSettings(input={}){
 for(const k of ['automatic','mobile','telegram'])if(input[k]!==undefined&&typeof input[k]!=='boolean')throw Error('INVALID_NOTIFICATION_SETTING');
 return {account:'ASSTRADES',automatic:input.automatic===true,mobile:input.mobile!==false,telegram:input.telegram!==false};
}
export function notificationChannels(settings,preferences,provider='GITHUB'){
 if(!['GITHUB','CLOUD'].includes(provider))return {mobile:false,telegram:false};
 const p=normalizeNotificationSettings(preferences);
 const active=settings?.account==='ASSTRADES'&&settings.mode===provider+'_ACTIVE'&&settings.autoOrders===false&&settings.researchOnly===true&&settings.liveDelivery===false&&p.automatic;
 return {mobile:!!(active&&p.mobile),telegram:!!(active&&p.telegram)};
}

export const BULK10C2_BUILD='BULK10C2-2026.12';

export function normalizeBulk10C2Settings(input={},existing={}){
 const cloudflare=input.cloudflare===undefined?(existing.cloudflare===true):(input.cloudflare===true);
 const github=input.github===undefined?(existing.github===true):(input.github===true);
 if(cloudflare&&github)throw Error('INVALID_SCANNER_OWNERSHIP');
 for(const key of ['mobilePush','telegram'])if(input[key]!==undefined&&typeof input[key]!=='boolean')throw Error('INVALID_BULK10C2_SETTING');
 const markets=Array.isArray(input.markets)?[...new Set(input.markets)].filter(x=>['BTCUSD','ETHUSD'].includes(x)):(
  Array.isArray(existing.markets)&&existing.markets.length?[...new Set(existing.markets)].filter(x=>['BTCUSD','ETHUSD'].includes(x)):['BTCUSD','ETHUSD']
 );
 if(!markets.length)throw Error('INVALID_MARKETS');
 return {
  account:'ASSTRADES',
  cloudflare,
  github,
  mobilePush:input.mobilePush===undefined?(existing.mobilePush===true):(input.mobilePush===true),
  telegram:input.telegram===undefined?(existing.telegram===true):(input.telegram===true),
  markets,
  build:BULK10C2_BUILD,
  locked:input.locked===true||(existing.locked===true)
 };
}
