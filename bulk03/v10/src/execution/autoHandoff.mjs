// Research-only slot arbitration. A claim is never reassigned within a slot.
import {claimResearchEvent} from '../github/persistentLedger.mjs';
export async function autoHandoff(runner,env,fetchFn=fetch,now=Date.now(),claim=claimResearchEvent){
 if(env.AUTO_HANDOFF!=='true')return {allowed:false,reason:'AUTO_DISABLED'};
 if(!['CLOUD','GITHUB'].includes(runner)||env.AUTO_ORDERS!=='false'||env.TELEGRAM_LIVE!=='false'||env.PERSISTENT_RESEARCH_LEDGER!=='true')return {allowed:false,reason:'SAFETY_LOCK'};
 const repository=env.RESEARCH_LEDGER_REPOSITORY||env.GITHUB_REPOSITORY;
 if(repository!=='asstrades-ship-it/delta-btc-monitor'||!env.RESEARCH_LEDGER_TOKEN||!env.RESEARCH_LEDGER_BRANCH)return {allowed:false,reason:'SHARED_CONFIG_REQUIRED'};
 const slot=Math.floor(now/300000),phase=now%300000;
 try{
 const headers={Authorization:`Bearer ${env.RESEARCH_LEDGER_TOKEN}`,Accept:'application/vnd.github+json'};
 const r=await fetchFn(`https://api.github.com/repos/${repository}/contents/.asstrades-control.json?ref=${encodeURIComponent(env.RESEARCH_LEDGER_BRANCH)}`,{headers});
 if(!r.ok)throw Error('CONTROL_UNAVAILABLE');
 const b=await r.json(),c=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b.content),x=>x.charCodeAt(0))));
 if(c.account!=='ASSTRADES'||c.mode!=='AUTO_RESEARCH')return {allowed:false,reason:'STOP_ALL'};
 // Cloud gets first three minutes; backup may claim only the remaining window.
 if((runner==='CLOUD'&&phase>=180000)||(runner==='GITHUB'&&phase<180000))return {allowed:false,reason:'PREFERENCE_WINDOW'};
 const won=await claim({eventId:`auto-research-slot:${slot}`},{token:env.RESEARCH_LEDGER_TOKEN,repository,branch:env.RESEARCH_LEDGER_BRANCH,fetchFn});
 return {allowed:won,reason:won?'SLOT_CLAIMED':'SLOT_ALREADY_CLAIMED',slot};
 }catch{return {allowed:false,reason:'SHARED_CONTROL_FAILED'};}
}
