// 629 production control only. No orders, no credential logging.
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
const ACCOUNT='0be91e3375cc677d3efbb96d8f97d4a5',DB='f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9';
const BASELINE_MAIN='3257b63cb8391d7388792e3c10681e62a59e4179',BASELINE_HTML='61adda8dd9210600cafb8662b2744abd2c2f3654';
const CANDIDATE='bb039599d46602625222768f0c9ae52d44198871',WORKER_HASH='b0853a5fc8de6940ae287bfb5007f7af1c9b02ed651c81b77923ba937191a796';
const BASE='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/',SCRIPT='workers/scripts/629',D1='d1/database/'+DB,URL='https://629.asstrades.workers.dev',CRON='2-59/5 * * * *';
const expectedMainBlobs={'.github/workflows/v10-background-scheduler.yml':'6d857120da556c39da822b92005340fd66779ea6','index.html':'3471cca4dfc653316d35546073a5c82dfef4f8c0','v12-remote-controls.js':'9672ff5ee0802828e10bd7f3c2c2fc173baaf822'};
const env=process.env,op=process.argv[2],check=(v,code)=>{if(!v)throw new Error(code);};
const sha=b=>createHash('sha256').update(b).digest('hex'),gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out=(key,val)=>{if(env.GITHUB_OUTPUT)appendFileSync(env.GITHUB_OUTPUT,key+'='+val+'\n');};
function key(){
 const k=env.BACKUP_KEY_629??'';
 check(/^[A-Za-z0-9+/_-]{43}=?$/.test(k)&&Buffer.from(k,'base64').length===32,'BACKUP_KEY_629_MISSING_OR_INVALID');
 return Buffer.from(k,'base64');
}
function seal(bytes,k){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',k,iv);
 return Buffer.concat([Buffer.from('629B1'),iv,cipher.update(gzipSync(bytes)),cipher.final(),cipher.getAuthTag()]);
}
function unseal(bytes,k){
 check(bytes.subarray(0,5).toString()==='629B1','BACKUP_FORMAT');
 const d=createDecipheriv('aes-256-gcm',k,bytes.subarray(5,17));d.setAuthTag(bytes.subarray(-16));
 return gunzipSync(Buffer.concat([d.update(bytes.subarray(17,-16)),d.final()]));
}
async function raw(path,body){
 check(env.CLOUDFLARE_API_TOKEN,'CF_TOKEN_MISSING');
 const r=await fetch(BASE+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,...(body!==undefined&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
 check(r.ok,'CF_HTTP_'+r.status);return r;
}
async function api(path,body){const j=await (await raw(path,body)).json();check(j.success===true,'CF_REJECTED');return j.result;}
async function query(sql,params=[]){
 const r=await api(D1+'/query',{sql,params});check(Array.isArray(r)&&r.every(x=>x.success!==false),'D1_REJECTED');return r[0]?.results??[];
}
async function rows(){
 const r=await query("SELECT b.mode,b.tf,n.automatic,n.telegram,n.mobile,m.payload FROM v10_background_settings b JOIN v12_notification_settings n USING(account) JOIN v15_monitor_settings m USING(account) WHERE b.account='ASSTRADES'");
 check(r.length===1&&r[0].payload&&['STOP','CLOUD_ACTIVE','GITHUB_ACTIVE'].includes(r[0].mode),'D1_SETTINGS_INVALID');return r[0];
}
async function active(){
 const v=(await api(SCRIPT+'/deployments')).deployments?.[0]?.versions??[];
 check(v.length===1&&v[0].percentage===100&&/^[0-9a-f-]{36}$/i.test(v[0].version_id),'ACTIVE_VERSION_INVALID');return v[0].version_id;
}
async function inspect({requireLatest=false}={}){
 const version=await active(),detail=await api(SCRIPT+'/versions/'+version),config={...detail.resources.script_runtime,bindings:detail.resources.bindings},cron=(await api(SCRIPT+'/schedules')).schedules.map(x=>x.cron);
 check(JSON.stringify(cron)===JSON.stringify([CRON]),'CRON_MISMATCH');
 check(config.compatibility_date==='2026-12-13','COMPATIBILITY_MISMATCH');
 check(config.bindings.every(x=>['secret_text','plain_text','d1'].includes(x.type)),'UNEXPECTED_BINDING');
 const binding=config.bindings.filter(x=>x.type==='d1'&&x.name==='CONTROL_DB');
 check(binding.length===1&&(binding[0].id??binding[0].database_id)===DB,'D1_BINDING_MISMATCH');
 if(requireLatest)check((await api(SCRIPT+'/versions')).items?.[0]?.id===version,'LATEST_VERSION_MISMATCH');
 const state=await rows();return {version,config,cron,state,settingsHash:sha(JSON.stringify(state))};
}
const inventory=c=>c.bindings.map(x=>x.type+'/'+x.name).sort();
async function health(){
 const r=await fetch(URL+'/health',{redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'HEALTH_HTTP_'+r.status);const h=await r.json();
 check(h.app==='629'&&h.account==='ASSTRADES'&&h.autoOrders===false,'HEALTH_SAFETY');return h;
}
const auth=()=>{check(typeof env.CONTROL_TOKEN==='string'&&env.CONTROL_TOKEN.length>=32,'CONTROL_TOKEN_MISSING');return {Authorization:'Bearer '+env.CONTROL_TOKEN,'Content-Type':'application/json'};};
async function control(path,body){
 const r=await fetch(URL+'/background/'+path,{method:body===undefined?'GET':'POST',headers:auth(),body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'CONTROL_HTTP_'+r.status);const data=await r.json();check(data.ok===true,'CONTROL_REJECTED');return data;
}
async function github(path){
 check((env.DISPATCH_TOKEN_629??'').length>=32,'DISPATCH_TOKEN_629_MISSING');
 const r=await fetch('https://api.github.com/repos/asstrades-ship-it/629'+path,{headers:{Authorization:'Bearer '+env.DISPATCH_TOKEN_629,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'629-guarded-release'},redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'GITHUB_HTTP_'+r.status);return r.json();
}
async function githubPublic(path){
 const r=await fetch('https://api.github.com/repos/asstrades-ship-it/629'+path,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'629-guarded-release'},redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'GITHUB_PUBLIC_HTTP_'+r.status);return r.json();
}
async function verifyBaseFrontend(){
 const main=await github('/git/ref/heads/main');check(main.object?.sha===BASELINE_MAIN,'BASELINE_MAIN_CHANGED');
 const front=await fetch('https://asstrades-ship-it.github.io/629/',{redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'});
 check(front.ok&&gitBlob(Buffer.from(await front.arrayBuffer()))===BASELINE_HTML,'BASELINE_PAGES_MISMATCH');
}
async function githubReady(){
 const r=await github('');check(r.full_name==='asstrades-ship-it/629'&&r.visibility==='public'&&r.default_branch==='main','GITHUB_REPOSITORY_MISMATCH');
 const w=await github('/actions/workflows/v10-background-scheduler.yml');check(w.state==='disabled_manually','OLD_GITHUB_SCHEDULER_MUST_STAY_DISABLED');
}
async function pause(){
 // Stop notifications before switching provider; never restore automatic delivery here.
 await query("UPDATE v12_notification_settings SET automatic=0 WHERE account='ASSTRADES'");
 await query("UPDATE v10_background_settings SET mode='STOP' WHERE account='ASSTRADES'");
 const r=await rows();check(r.automatic===0&&r.mode==='STOP','STOP_NOT_VERIFIED');
 console.log('629 delivery disabled and STOP verified.');
}
async function verifyVersion(id){
 check(await active()===id,'ACTIVE_VERSION_MISMATCH');const b=await inspect();check(b.version===id,'VERSION_READBACK_MISMATCH');return b;
}
async function restore(previous,expected){
 const current=await active();check(current===expected,'ROLLBACK_ACTIVE_VERSION_MISMATCH');
 await pause();await api(SCRIPT+'/versions/'+previous);
 await api(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:previous,percentage:100}]});
 await verifyVersion(previous);console.log('629_ROLLBACK_VERIFIED '+previous+' delivery remains STOP/OFF');
}
async function deploy(){
 check(env.ALLOW_629_RELEASE==='true','RELEASE_DISABLED');
 const file=readFileSync('629-worker/production-entry.mjs'),manifest=JSON.parse(readFileSync('629-backup/manifest.json','utf8')),enc=readFileSync('629-backup/629-production-backup.enc');
 check(manifest.version==='a56e3ce4-d256-4050-b340-63f9e9e67ae5','BACKUP_VERSION_MISMATCH');
 env.PREVIOUS_VERSION=manifest.version;env.EXPECTED_SETTINGS_HASH=manifest.settingsHash;
 check(sha(file)===WORKER_HASH&&readFileSync('629-worker/candidate.sha','utf8').trim()===CANDIDATE,'CANDIDATE_ARTIFACT_MISMATCH');
 check(manifest.encryptedSHA256==='6ae795a66faa1dbabed3459723f8218870213462f294e0fbcbe9828f98eff9d2','APPROVED_BACKUP_HASH_MISMATCH');
 check(manifest.candidate===CANDIDATE&&manifest.version===env.PREVIOUS_VERSION&&manifest.settingsHash===env.EXPECTED_SETTINGS_HASH&&manifest.encryptedSHA256===sha(enc),'BACKUP_ARTIFACT_MISMATCH');
 const privateBackup=JSON.parse(unseal(enc,key()));check(privateBackup.previousVersion===manifest.version&&privateBackup.databaseSqlBase64&&privateBackup.workerContentBase64,'BACKUP_CONTENT_INVALID');
 auth();await githubReady();await verifyBaseFrontend();const b=await inspect();
 check(b.version===manifest.version&&b.state.mode==='STOP'&&b.state.automatic===0,'PAUSED_BASELINE_CHANGED');
 check(b.settingsHash===manifest.settingsHash,'BASELINE_SETTINGS_CHANGED');
 check(!b.config.bindings.some(x=>['HYBRID_FREE_MODE','GITHUB_DISPATCH_TOKEN'].includes(x.name)),'ALREADY_HYBRID_INSPECT_FIRST');
 let next;
 try{
  await pause();
  // Allow the previous five-minute invocation/lease to finish. Never enable two providers.
  // Previous STOP was verified at 17:02:59 UTC. Do not bypass the drain if a provider change occurred since then.
  const pauseVerified=Date.parse('2026-12-26T17:02:59Z');
  const provider=await query("SELECT updated_at FROM v10_background_settings WHERE account='ASSTRADES'");
  check(provider.length===1,'PROVIDER_STATE_MISSING');
  if(Date.now()<pauseVerified+300000||provider[0].updated_at>pauseVerified)await sleep(300000);
  const stop=await inspect();check(stop.version===b.version&&stop.state.mode==='STOP'&&stop.state.automatic===0&&JSON.stringify(inventory(stop.config))===JSON.stringify(inventory(b.config)),'STOP_OR_BINDING_CHANGED');
  // Redeploy the exact version from the verified upload (not a new upload).
  next='dbf1dbd7-87fd-4767-9aa8-751876c3e6fd';
  check((await api(SCRIPT+'/versions')).items?.[0]?.id===next,'VERIFIED_UPLOADED_VERSION_CHANGED');
  const detail=await api(SCRIPT+'/versions/'+next);
  const wanted=[...inventory(stop.config),'plain_text/HYBRID_FREE_MODE','secret_text/GITHUB_DISPATCH_TOKEN'].sort();
  check(JSON.stringify(inventory(detail.resources))===JSON.stringify(wanted),'NEW_BINDING_MISMATCH');
  check(detail.resources.bindings.some(x=>x.name==='HYBRID_FREE_MODE'&&x.type==='plain_text'&&x.text==='true'),'HYBRID_BINDING_MISMATCH');
  await api(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:next,percentage:100}]});
  await verifyVersion(next);
  // Cloudflare's deployment API can report the new active version before edge propagation.
  let ready=false;
  for(let i=0;i<12;i++){
   const r=await control('hybrid').catch(()=>null);
   if(r?.ready===true&&r.autoOrders===false&&r.settings?.mode==='STOP'){ready=true;break;}
   const state=await rows();check(state.mode==='STOP'&&state.automatic===0,'PAUSE_CHANGED_DURING_PROPAGATION');
   await sleep(10000);
  }
  check(ready,'HYBRID_NOT_READY_AFTER_PROPAGATION');
  // Keep automatic=false; preserve credential values and all fields except approved alert defaults.
  const monitor=await control('monitor');
  check(JSON.stringify(monitor.settings.markets)==='["BTCUSD"]'&&monitor.settings.charts===true&&monitor.settings.hdChart===false&&monitor.settings.darkChart===false&&monitor.settings.every5mStatus===false,'APPROVED_SETTINGS_CHANGED');
  const after=await control('monitor'),row=await rows(),h=await health();
  check(JSON.stringify(after.settings.markets)==='["BTCUSD"]'&&after.settings.charts===true&&after.settings.hdChart===false&&after.settings.darkChart===false&&after.settings.every5mStatus===false&&row.mode==='STOP'&&row.automatic===0&&h.autoOrders===false,'DEFAULTS_READBACK_FAILED');
  console.log('629_DEPLOYED_PAUSED '+JSON.stringify({version:next,rollbackVersion:b.version,candidate:CANDIDATE,autoOrders:false,automaticDelivery:false,mode:'STOP'}));
 }catch(e){
  // No retry of an uncertain deploy or TEST. Always keep automatic delivery paused.
  try{await pause();if(next&&await active()===next)await restore(b.version,next);}catch{console.log('629_ROLLBACK_UNCONFIRMED — DO NOT RETRY');}
  console.log('629_PAUSED_DEPLOY_DETAIL '+(/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'UNCLASSIFIED'));
  throw Error('DEPLOY_FAILED_PAUSED_OR_REQUIRES_INSPECTION');
 }
}
try{
 check(env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&env.GITHUB_REF==='refs/heads/629-mobile-handover-b569b99'&&env.CANDIDATE_SHA===CANDIDATE,'REPOSITORY_BRANCH_OR_PIN_MISMATCH');
 check(env.GITHUB_RUN_ATTEMPT==='1','NO_AUTOMATIC_RETRY');
 check(op==='deploy','UNKNOWN_OPERATION');
 await deploy();
}catch(e){
 const code=/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'RELEASE_OPERATION_FAILED';
 console.error('629_RELEASE_FAILURE '+code);process.exitCode=1;
}
