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
 return monitorSettings(row?.payload??env.ASSTRADES_ALERT_SETTINGS);
}

export async function monitorApi(request,env){
 const reply=(data,status=200)=>Response.json(data,{status});
 const db=env.CONTROL_DB;
 if(!db)return reply({ok:false},503);
 if(request.method==='POST'){
  const raw=await request.text();
  if(raw.length>8192)return reply({ok:false},413);
  let settings,telegram;
  try{
   const input=JSON.parse(raw);
   telegram=input.telegram;
   if(typeof telegram!=='boolean'||!input.settings)throw Error();
   settings=monitorSettings(JSON.stringify(input.settings));
  }catch{return reply({ok:false},400);}
  await db.batch([
   db.prepare("INSERT INTO v15_monitor_settings(account,payload) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET payload=excluded.payload").bind(JSON.stringify(settings)),
   db.prepare("INSERT INTO v12_notification_settings(account,telegram) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET telegram=excluded.telegram").bind(+telegram)
  ]);
 }else if(request.method!=='GET')return reply({ok:false},405);
 return reply({ok:true,settings:await readMonitor(env),telegram:(await backgroundStore(db).readNotifications()).telegram});
}
