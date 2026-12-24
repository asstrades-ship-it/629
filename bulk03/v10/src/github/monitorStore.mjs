import {monitorSettings} from './telegramMonitor.mjs';
// One SQLite snapshot covers every field edited together by the dashboard.
const snapshotSQL=`SELECT
 (SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES') payload,
 (SELECT tf FROM v10_background_settings WHERE account='ASSTRADES') tf,
 (SELECT telegram FROM v12_notification_settings WHERE account='ASSTRADES') telegram,
 (SELECT mobile FROM v12_notification_settings WHERE account='ASSTRADES') mobile`;
async function snapshot(env){
 const row=await env.CONTROL_DB.prepare(snapshotSQL).first();
 const settings=parseMonitor(row.payload??env.ASSTRADES_ALERT_SETTINGS);
 const data={settings,interval:row.tf??'15m',telegram:row.telegram===1,mobile:row.mobile===1};
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data)));
 return {row,data:{...data,revision:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')}};
}

export async function readMonitor(env){
 let row;
 try{
  row=await env.CONTROL_DB.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").first();
 }catch(e){
  // Existing installations can keep scanning before the optional migration.
  if(!String(e.message).includes('no such table: v15_monitor_settings'))throw e;
 }
 return parseMonitor(row?.payload??env.ASSTRADES_ALERT_SETTINGS);
}

function parseMonitor(raw){
 const input=raw===undefined?{}:JSON.parse(raw);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_SETTINGS');
 const {alertControlsVersion,...preferences}=input;
 if(alertControlsVersion!==undefined&&alertControlsVersion!==1)throw Error('INVALID_SETTINGS');
 const settings=monitorSettings(JSON.stringify(preferences));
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
  const {row,data}=await snapshot(env);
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
   if(input.revision!==undefined&&input.revision!==data.revision)return reply({ok:false,error:'STALE_SETTINGS'},409);
   const prior=data.settings;
   for(const key of Object.keys(prior))if(!Object.hasOwn(input.settings,key))settings[key]=prior[key];
   settings.alertControlsVersion=1;
   settings.every5mStatus=false;
  }catch{return reply({ok:false},400);}
  // A D1 batch is one transaction. changes() propagates a failed
  // compare-and-swap to the channel and interval writes on that connection.
  const [saved]=await db.batch([
   db.prepare(`INSERT INTO v15_monitor_settings(account,payload)
    SELECT 'ASSTRADES',? FROM (${snapshotSQL})
    WHERE payload IS ? AND tf IS ? AND telegram IS ? AND mobile IS ?
    ON CONFLICT(account) DO UPDATE SET payload=excluded.payload`)
    .bind(JSON.stringify(settings),row.payload,row.tf,row.telegram,row.mobile),
   db.prepare(`INSERT INTO v12_notification_settings(account,telegram,mobile)
    SELECT 'ASSTRADES',?,? WHERE changes()=1
    ON CONFLICT(account) DO UPDATE SET telegram=excluded.telegram,mobile=excluded.mobile`)
    .bind(+telegram,+(mobile??data.mobile)),
   ...(interval===undefined?[]:[db.prepare("UPDATE v10_background_settings SET tf=?,updated_at=? WHERE changes()=1 AND account='ASSTRADES' AND tf<>?").bind(interval,Date.now(),interval)])
  ]);
  if(!saved.meta.changes)return reply({ok:false,error:'STALE_SETTINGS'},409);
 }else if(request.method!=='GET')return reply({ok:false},405);
 return reply({ok:true,...(await snapshot(env)).data});
}
