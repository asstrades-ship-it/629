import {monitorSettings} from './telegramMonitor.mjs';
import {backgroundStore} from './backgroundStore.mjs';

export async function readMonitor(env){
 let row;
 try{
  row=await env.CONTROL_DB.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").first();
 }catch(e){
  // Existing installations can keep scanning before the optional migration.
  if(!String(e.message).includes('no such table: v15_monitor_settings'))throw e;
 }
 const raw=row?.payload??env.ASSTRADES_ALERT_SETTINGS;
 const input=raw===undefined?{}:JSON.parse(raw);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_SETTINGS');
 const {alertControlsVersion,...preferences}=input;
 if(alertControlsVersion!==undefined&&alertControlsVersion!==1)throw Error('INVALID_SETTINGS');
 const settings=monitorSettings(JSON.stringify(preferences));
 // Old versions serialized their old defaults as though the user chose them.
 // Normalize only alert-market/output preferences, without writing to D1 on
 // a read or touching any credentials, strategies, indicators or trade data.
 if(raw!==undefined&&alertControlsVersion!==1){
  Object.assign(settings,{markets:['BTCUSD'],charts:true,hdChart:false,darkChart:false,telegramText:true,summary:false,images:[]});
 }
 settings.every5mStatus=false;
 return settings;
}

export async function monitorApi(request,env){
 const reply=(data,status=200)=>Response.json(data,{status});
 const db=env.CONTROL_DB;
 if(!db)return reply({ok:false},503);
 if(request.method==='POST'){
  const raw=await request.text();
  if(raw.length>8192)return reply({ok:false},413);
  let settings,telegram,mobile,interval;
  try{
   const input=JSON.parse(raw);
   interval=input.interval;
   if(interval!==undefined&&!['5m','15m'].includes(interval))throw Error();
   telegram=input.telegram;mobile=input.mobile;
   if(mobile!==undefined&&typeof mobile!=='boolean')throw Error();
   if(typeof telegram!=='boolean'||!input.settings)throw Error();
   if(!input.settings||typeof input.settings!=='object'||Array.isArray(input.settings))throw Error();
   const {alertControlsVersion,...preferences}=input.settings;
   if(alertControlsVersion!==undefined&&alertControlsVersion!==1)throw Error();
   settings=monitorSettings(JSON.stringify(preferences));
   const prior=await readMonitor(env);
   for(const key of Object.keys(prior))if(!Object.hasOwn(input.settings,key))settings[key]=prior[key];
   settings.alertControlsVersion=1;
   settings.every5mStatus=false;
  }catch{return reply({ok:false},400);}
  await db.batch([
   db.prepare("INSERT INTO v15_monitor_settings(account,payload) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET payload=excluded.payload").bind(JSON.stringify(settings)),
   db.prepare("INSERT INTO v12_notification_settings(account,telegram) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET telegram=excluded.telegram").bind(+telegram),
   ...(interval===undefined?[]:[db.prepare("UPDATE v10_background_settings SET tf=?,updated_at=? WHERE account='ASSTRADES' AND tf<>?").bind(interval,Date.now(),interval)]),
   ...(mobile===undefined?[]:[db.prepare("UPDATE v12_notification_settings SET mobile=? WHERE account='ASSTRADES'").bind(+mobile)])
  ]);
 }else if(request.method!=='GET')return reply({ok:false},405);
 const {telegram,mobile}=await backgroundStore(db).readNotifications();
 return reply({ok:true,interval:(await backgroundStore(db).read()).tf,settings:await readMonitor(env),telegram,mobile});
}
