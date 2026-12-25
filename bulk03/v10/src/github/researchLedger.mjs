import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
export async function recordResearchEvents(directory,events){
 await mkdir(directory,{recursive:true}); const accepted=[];
 for(const event of events){
 if(typeof event.eventId!=='string'||!event.eventId.length)throw Error('INVALID_EVENT');
 const path=join(directory,createHash('sha256').update(event.eventId).digest('hex')+'.json');
 try{await writeFile(path,JSON.stringify(event),{flag:'wx'});accepted.push(event);}
 catch(e){if(e.code!=='EEXIST')throw e; const prior=JSON.parse(await readFile(path,'utf8'));if(prior.eventId!==event.eventId)throw Error('LEDGER_CORRUPT');}
 }return accepted;
}
export function handoffAllowed(env){return env.CLOUD_STOP_CONFIRMED==='true' && env.ACCOUNT_ISOLATION_ID==='ASSTRADES' && env.REQUESTED_MODE==='GITHUB_ACTIVE';}
