export function controlStore(db){
 if(!db||typeof db.prepare!=='function')throw Error('CONTROL_DB_REQUIRED');
 return {
 async read(){
 const r=await db.prepare("SELECT mode,timeframe,expires_at FROM v10_research_control WHERE account='ASSTRADES'").first();
 return {account:'ASSTRADES',mode:r?.mode??'STOP',timeframe:r?.timeframe??'15m',expiresAt:r?.expires_at??0,researchOnly:true,telegram:false,autoOrders:false};
 },
 async set(mode,now=Date.now()){
 if(!['STOP','GITHUB_ACTIVE'].includes(mode)||!Number.isSafeInteger(now))throw Error('INVALID_CONTROL');
 await db.prepare("UPDATE v10_research_control SET mode=?,expires_at=? WHERE account='ASSTRADES'").bind(mode,mode==='STOP'?0:now+86400000).run();
 },
 async claimSlot(slot,now=Date.now()){
 if(!Number.isSafeInteger(slot)||slot!==Math.floor(now/900000)*900000)return false;
 const r=await db.prepare("INSERT OR IGNORE INTO v10_research_slots(account,slot,claimed_at) SELECT account,?,? FROM v10_research_control WHERE account='ASSTRADES' AND mode='GITHUB_ACTIVE' AND timeframe='15m' AND expires_at>?").bind(slot,now,now).run();
 return r.success===true&&r.meta?.changes===1;
 }
 };
}
