import {deliverTelegram} from './telegramTransport.mjs';
import {claimResearchEvent} from '../github/persistentLedger.mjs';
// Research build: scanner calls this adapter, but real delivery remains locked.
export async function scannerDelivery(event,env={},fetchFn=fetch){
 return deliverTelegram({eventId:event.eventId,text:`ASSTRADES | ${event.market} | ${event.tf} | ${event.strategy}\n${event.signal?.action ?? 'UNKNOWN'}`},{account:'ASSTRADES',enabled:false,token:env.TELEGRAM_BOT_TOKEN,chatId:env.TELEGRAM_CHAT_ID,fetchFn,claim:e=>claimResearchEvent({eventId:'telegram:'+e.eventId},{token:env.RESEARCH_LEDGER_TOKEN,repository:env.RESEARCH_LEDGER_REPOSITORY||env.GITHUB_REPOSITORY,branch:env.RESEARCH_LEDGER_BRANCH,fetchFn})});
}
