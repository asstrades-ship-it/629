import {MARKETS} from '../core/constants.mjs';
export const deliverySchema = `CREATE TABLE IF NOT EXISTS v10_delivery_ledger (
 account TEXT NOT NULL CHECK(account='ASSTRADES'),
 event_id TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel IN ('telegram','push')),
 state TEXT NOT NULL CHECK(state IN ('CLAIMED','SENT','FAILED')),
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(account,event_id,channel)
);`;
export function deliveryLedger(db,provider='GITHUB'){
 if(!['GITHUB','CLOUD'].includes(provider))throw Error('INVALID_PROVIDER');
 return {
 async claim(event,tf,now=Date.now()){
 if(!['telegram','push'].includes(event.channel)||typeof event.id!=='string'||!MARKETS.some(m=>event.id.startsWith('ASSTRADES-V10:'+m+':'))||event.id.length>512||!['5m','15m'].includes(tf))throw Error('INVALID_EVENT');
 const r=await db.prepare("INSERT OR IGNORE INTO v10_delivery_ledger(account,event_id,channel,state,updated_at) SELECT 'ASSTRADES',?,?,'CLAIMED',? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?").bind(event.id,event.channel,now,provider+'_ACTIVE',tf).run();
 return r.meta?.changes===1;
 },
 async finish(event,success,now=Date.now()){
 const r=await db.prepare("UPDATE v10_delivery_ledger SET state=?,updated_at=? WHERE account='ASSTRADES' AND event_id=? AND channel=? AND state='CLAIMED'").bind(success?'SENT':'FAILED',now,event.id,event.channel).run();
 return r.meta?.changes===1;
 }
 };
}
export async function deliverResearchEvents({events,tf,ledger,senders,approved=false}){
 if(approved!==true)throw Error('DELIVERY_NOT_APPROVED');
 const results=[];
 for(const event of events){
 const send=senders[event.channel];
 if(typeof send!=='function')continue;
 if(!await ledger.claim(event,tf)){results.push({channel:event.channel,status:'SKIPPED'});continue;}
 let success=false,errorCode,telegramDiagnostic;
 try{await send(event);success=true;}catch(e){const status=Number(e?.statusCode);errorCode=Number.isInteger(status)&&status>=400&&status<=599?'HTTP_'+status:['PUSH_REDIRECT','PUSH_EXPIRED', 'PUSH_ENCRYPTION', 'VAPID_PAIR_INVALID', 'PUSH_NETWORK', 'PUSH_TIMEOUT','INVALID_PUSH_KEYS','PUSH_TOO_LARGE','INVALID_PUSH_ENDPOINT','TELEGRAM_DESTINATION_MISMATCH','INVALID_PUSH_EVENT','INVALID_EVENT','BOT_ISOLATION','INVALID_MESSAGE','TELEGRAM_HTTP_FAILURE','TELEGRAM_REJECTED'].includes(e?.message)?e.message:'TRANSPORT_ERROR';const d=e?.telegramDiagnostic;if(event.channel==='telegram'&&['getMe','sendMessage','sendPhoto'].includes(d?.method)){telegramDiagnostic={method:d.method,reason:['NETWORK_OR_RESPONSE_FAILURE','RATE_LIMIT','SERVER_FAILURE','REJECTED','PHOTO_UNCONFIRMED_OR_RENDER_FAILURE','IMAGE_PROCESSING','RENDER_FAILURE'].includes(d.reason)?d.reason:'UNCONFIRMED',...(Number.isInteger(d.httpStatus)?{httpStatus:d.httpStatus}:{}),...(Number.isInteger(d.apiCode)?{apiCode:d.apiCode}:{})};}}
 await ledger.finish(event,success);
 results.push({channel:event.channel,status:success?'SENT':'FAILED',...(event.telegramParts?{telegramParts:event.telegramParts}:{}),...(!success?{errorCode,...(telegramDiagnostic?{telegramDiagnostic}:{})}:{})});
 }
 return results;
}
