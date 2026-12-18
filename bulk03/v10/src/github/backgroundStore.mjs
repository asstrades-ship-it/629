import {normalizeBackgroundSettings,backgroundSlot,normalizeNotificationSettings} from './backgroundSettings.mjs';
import {normalizeBulk10C2Settings} from './backgroundSettings.mjs';
export function backgroundStore(db){
 if(!db||typeof db.prepare!=='function')throw Error('DB_REQUIRED');
 return {
 async readNotifications(){let r;try{r=await db.prepare("SELECT automatic,mobile,telegram FROM v12_notification_settings WHERE account='ASSTRADES'").first();}catch(e){if(!/no such table/i.test(String(e.message)))throw e;}if(!r)return normalizeNotificationSettings({automatic:false,mobile:true,telegram:true});return normalizeNotificationSettings({automatic:r?.automatic===1,mobile:r?.mobile===1,telegram:r?.telegram===1});},
 async saveNotifications(input){const s=normalizeNotificationSettings(input);await db.prepare("INSERT INTO v12_notification_settings(account,automatic,mobile,telegram) VALUES('ASSTRADES',?,?,?) ON CONFLICT(account) DO UPDATE SET automatic=excluded.automatic,mobile=excluded.mobile,telegram=excluded.telegram").bind(+s.automatic,+s.mobile,+s.telegram).run();return s;},
 async read(){
  let r;
  try{r=await db.prepare("SELECT mode,tf,markets_json FROM v10_background_settings WHERE account='ASSTRADES'").first();}
  catch(e){if(!/no such column: markets_json/i.test(String(e.message)))throw e;r=await db.prepare("SELECT mode,tf FROM v10_background_settings WHERE account='ASSTRADES'").first();}
  const base=normalizeBackgroundSettings(r??{});
  let markets=['BTCUSD','ETHUSD'];
  if(typeof r?.markets_json==='string')try{const parsed=JSON.parse(r.markets_json);if(Array.isArray(parsed)){const allowed=[...new Set(parsed)].filter(x=>['BTCUSD','ETHUSD'].includes(x));if(allowed.length)markets=allowed;}}catch{}
  return {...base,markets};
 },
 async readControls(){
  const s=await this.read(),p=await this.readNotifications();
  return normalizeBulk10C2Settings({
   cloudflare:s.mode==='CLOUD_ACTIVE',
   github:s.mode==='GITHUB_ACTIVE',
   mobilePush:p.mobile,
   telegram:p.telegram,
   markets:s.markets
  });
 },
 async saveControls(input,now=Date.now()){
  const existing=await this.readControls();
  const s=normalizeBulk10C2Settings(input,existing);
  let mode='STOP';
  if(s.cloudflare)mode='CLOUD_ACTIVE';
  if(s.github)mode='GITHUB_ACTIVE';
  await db.prepare("UPDATE v10_background_settings SET mode=?,markets_json=?,updated_at=? WHERE account='ASSTRADES'").bind(mode,JSON.stringify(s.markets),now).run();
  try{await db.prepare("INSERT INTO v12_notification_settings(account,automatic,mobile,telegram) VALUES('ASSTRADES',0,?,?) ON CONFLICT(account) DO UPDATE SET mobile=excluded.mobile,telegram=excluded.telegram").bind(+s.mobilePush,+s.telegram).run();}
  catch(e){if(!/no such table/i.test(String(e.message)))throw e;}
  return s;
 },
 async save(input,now=Date.now()){const s=normalizeBackgroundSettings(input);await db.prepare("UPDATE v10_background_settings SET mode=?,tf=?,updated_at=? WHERE account='ASSTRADES'").bind(s.mode,s.tf,now).run();return s;},
 async claim(provider,now=Date.now()){
 const s=await this.read(),slot=backgroundSlot(s,provider,now);if(!slot)return false;
 const r=await db.prepare("INSERT OR IGNORE INTO v10_background_claims(account,tf,slot,provider) SELECT account,tf,?,? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?").bind(slot.slot,provider,s.mode,s.tf).run();
 return r.success===true&&r.meta?.changes===1;
 },
 async claimEvent(id,now=Date.now()){
 if(typeof id!=='string'||!id.length||id.length>512)throw Error('INVALID_EVENT');
 const r=await db.prepare("INSERT OR IGNORE INTO v10_background_events(account,event_id,created_at) VALUES ('ASSTRADES',?,?)").bind(id,now).run();
 return r.success===true&&r.meta?.changes===1;
 }
 };
}
