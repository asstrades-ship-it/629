import {scheduledResearchGate} from './scheduledResearch.mjs';
import {executePortableScanner} from './portableScanner.mjs';
import {researchStatus} from './researchStatus.mjs';
export async function runScheduledResearch({control,claimSlot,scan=executePortableScanner,now=Date.now()}={}){
 const gate=scheduledResearchGate(control,now);
 if(!gate.allowed)return {scanned:false,reason:gate.reason};
 if(typeof claimSlot!=='function'||!await claimSlot(gate.slot))return {scanned:false,reason:'SLOT_NOT_CLAIMED'};
 const result=await scan({nowMs:now,env:{REQUESTED_MODE:'GITHUB_ACTIVE',DRY_RUN:'false',INDEPENDENT_RESEARCH:'true',ACCOUNT_ISOLATION_ID:'ASSTRADES',TELEGRAM_LIVE:'false',AUTO_ORDERS:'false',SCAN_MARKETS:(gate.markets??['BTCUSD','ETHUSD']).join(','),SCAN_TIMEFRAMES:'15m',SCAN_STRATEGIES:'S01'}});
 return {scanned:result.scanned===true,slot:gate.slot,status:researchStatus(result,now)};
}
