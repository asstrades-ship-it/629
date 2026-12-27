// 629 diagnostic-only release. No orders, credentials or plaintext backup logs.
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';

const ACCOUNT='0be91e3375cc677d3efbb96d8f97d4a5',DB='f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9';
const BASELINE='5539d51a-ed07-4be2-9166-8fb38dce14ac',MAIN='d02ae8ab3a100b1188180a92159bb1844c39c594';
const CANDIDATE='84a63b0e91d3bab818c69c6c1aa14d4ba6e3f6e1',WORKER_HASH='1799a2bf4ee5082a470130249fd954c961c466470876d33773a0eab6f2c811f2';
const BASE='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/',SCRIPT='workers/scripts/629',D1='d1/database/'+DB,URL='https://629.asstrades.workers.dev',CRON='2-59/5 * * * *';
const env=process.env,op=process.argv[2],check=(v,code)=>{if(!v)throw Error(code);};
const sha=b=>createHash('sha256').update(b).digest('hex'),hash=x=>sha(JSON.stringify(x));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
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
 const r=await query("SELECT b.mode,b.tf,b.markets_json,n.automatic,n.telegram,n.mobile,m.payload,i.value AS image_settings FROM v10_background_settings b JOIN v12_notification_settings n USING(account) JOIN v15_monitor_settings m USING(account) LEFT JOIN asstrades_image_settings_v1 i ON i.id=1 WHERE b.account='ASSTRADES'");
 check(r.length===1&&r[0].payload&&r[0].mode==='GITHUB_ACTIVE'&&r[0].tf==='5m'&&[0,1].includes(r[0].automatic),'D1_SETTINGS_INVALID');return r[0];
}
async function active(){
 const v=(await api(SCRIPT+'/deployments')).deployments?.[0]?.versions??[];
 check(v.length===1&&v[0].percentage===100&&/^[0-9a-f-]{36}$/i.test(v[0].version_id),'ACTIVE_VERSION_INVALID');return v[0].version_id;
}

const FLAG='fetch_redirect_error';
const expectedInventory=['secret_text/CF_CRON_TOKEN','plain_text/CLOUD_CRON_READY','plain_text/CLOUD_DELIVERY_READY','plain_text/CLOUD_SCAN_READY','d1/CONTROL_DB','secret_text/CONTROL_TOKEN','secret_text/GITHUB_DISPATCH_TOKEN','plain_text/HYBRID_FREE_MODE','secret_text/TELEGRAM_BOT_TOKEN','secret_text/TELEGRAM_CHAT_ID','secret_text/VAPID_PRIVATE_KEY','secret_text/VAPID_PUBLIC_KEY'].sort();
const inventory=c=>c.bindings.map(x=>x.type+'/'+x.name).sort();
function configIdentity(c){
 return {compatibility_date:c.compatibility_date,compatibility_flags:c.compatibility_flags??[],observability:c.observability??null,bindings:c.bindings.map(b=>({type:b.type,name:b.name,...(b.type==='plain_text'?{text:b.text}:b.type==='d1'?{id:b.id??b.database_id}:{})})).sort((a,b)=>a.name.localeCompare(b.name))};
}
async function inspect({requireLatest=false}={}){
 const version=await active(),config=await api(SCRIPT+'/settings'),cron=(await api(SCRIPT+'/schedules')).schedules.map(x=>x.cron);
 check(JSON.stringify(cron)===JSON.stringify([CRON]),'CRON_MISMATCH');
 check(config.compatibility_date==='2026-12-13'&&config.observability?.logs?.enabled===true,'COMPATIBILITY_OR_LOGGING_MISMATCH');
 check(JSON.stringify(inventory(config))===JSON.stringify(expectedInventory),'BINDING_INVENTORY_MISMATCH');
 const db=config.bindings.find(x=>x.type==='d1'&&x.name==='CONTROL_DB');
 check((db.id??db.database_id)===DB,'D1_BINDING_MISMATCH');
 check(config.bindings.find(x=>x.name==='HYBRID_FREE_MODE')?.text==='true','HYBRID_MODE_MISMATCH');
 if(requireLatest)check((await api(SCRIPT+'/versions')).items?.[0]?.id===version,'LATEST_VERSION_MISMATCH');
 const state=await rows();return {version,config,cron,state,settingsHash:hash(state),configHash:hash(configIdentity(config))};
}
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

async function exportD1(){
 let bookmark;
 const deadline=Date.now()+180000;
 while(Date.now()<deadline){
  const r=await api(D1+'/export',{output_format:'polling',...(bookmark?{current_bookmark:bookmark}:{})});
  if(r?.status==='error')throw Error('D1_EXPORT_FAILED');
  const signed=r?.result?.signed_url??r?.signed_url;
  if(signed){
   check(new globalThis.URL(signed).protocol==='https:','UNSAFE_EXPORT_URL');
   const response=await fetch(signed,{redirect:'error',signal:AbortSignal.timeout(90000)});
   check(response.ok,'D1_EXPORT_DOWNLOAD_FAILED');
   const bytes=Buffer.from(await response.arrayBuffer());check(bytes.length>0&&bytes.length<=200000000,'D1_EXPORT_SIZE');
   check(/\b(CREATE TABLE|INSERT INTO|BEGIN TRANSACTION)\b/i.test(bytes.subarray(0,65536).toString()),'D1_EXPORT_NOT_SQL');
   return bytes;
  }
  bookmark=r?.at_bookmark;check(typeof bookmark==='string'&&bookmark.length>0,'D1_EXPORT_BOOKMARK_MISSING');await sleep(1000);
 }
 throw Error('D1_EXPORT_TIMEOUT');
}

async function mainPin(){
 const r=await fetch('https://api.github.com/repos/asstrades-ship-it/629/git/ref/heads/main',{headers:{Accept:'application/vnd.github+json','User-Agent':'629-diagnostic-release'},redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'MAIN_READ_HTTP_'+r.status);check((await r.json()).object?.sha===MAIN,'MAIN_CHANGED');
}
const folder=()=>resolve(env.RUNNER_TEMP,'629-diagnostic-backup');
async function backup(){
 const k=key();auth();await mainPin();await health();
 const b=await inspect({requireLatest:true});check(b.version===BASELINE&&b.state.automatic===0&&(b.config.compatibility_flags??[]).length===0,'UNAPPROVED_BASELINE_OR_DELIVERY_NOT_PAUSED');
 const script=Buffer.from(await (await raw(SCRIPT+'/content/v2')).arrayBuffer());check(script.length>0,'WORKER_CONTENT_EMPTY');
 const detail=await api(SCRIPT+'/versions/'+b.version);const sql=await exportD1();
 const end=await inspect({requireLatest:true});
 check(end.version===b.version&&end.settingsHash===b.settingsHash&&end.configHash===b.configHash,'BACKUP_BASELINE_CHANGED');
 const payload=Buffer.from(JSON.stringify({schema:'629-backup-v1',createdAt:new Date().toISOString(),candidate:CANDIDATE,previousVersion:b.version,settings:b.state,workerConfiguration:b.config,workerVersion:detail,cron:b.cron,workerContentBase64:script.toString('base64'),databaseSqlBase64:sql.toString('base64')}));
 const encrypted=seal(payload,k);check(sha(unseal(encrypted,k))===sha(payload),'BACKUP_ENCRYPTION_VERIFY_FAILED');
 mkdirSync(folder(),{recursive:true,mode:0o700});
 writeFileSync(resolve(folder(),'629-production-backup.enc'),encrypted,{mode:0o600});
 const manifest={schema:'629-backup-v1',candidate:CANDIDATE,version:b.version,settingsHash:b.settingsHash,configHash:b.configHash,encryptedSHA256:sha(encrypted),workerBytes:script.length,d1SqlBytes:sql.length,createdAt:new Date().toISOString()};
 writeFileSync(resolve(folder(),'manifest.json'),JSON.stringify(manifest,null,2),{mode:0o600});
 console.log('629_BACKUP_VERIFIED '+JSON.stringify({version:b.version,workerBytes:script.length,d1SqlBytes:sql.length,encryptedSHA256:manifest.encryptedSHA256,roundtrip:true}));
}
async function pause(){
 await query("UPDATE v12_notification_settings SET automatic=0 WHERE account='ASSTRADES'");
 const state=await rows();check(state.automatic===0,'PAUSE_NOT_VERIFIED');return state;
}
async function deploy(){
 check(env.ALLOW_629_RELEASE==='true','RELEASE_DISABLED');auth();await mainPin();await health();
 const file=readFileSync('bulk03/v10/src/worker/production-entry.mjs');check(sha(file)===WORKER_HASH,'CANDIDATE_BUNDLE_HASH_MISMATCH');
 const manifest=JSON.parse(readFileSync(resolve(folder(),'manifest.json'),'utf8')),enc=readFileSync(resolve(folder(),'629-production-backup.enc'));
 check(manifest.candidate===CANDIDATE&&manifest.version===BASELINE&&manifest.encryptedSHA256===sha(enc),'BACKUP_ARTIFACT_MISMATCH');
 const privateBackup=JSON.parse(unseal(enc,key()));
 check(privateBackup.previousVersion===BASELINE&&privateBackup.candidate===CANDIDATE&&privateBackup.databaseSqlBase64&&privateBackup.workerContentBase64&&hash(privateBackup.settings)===manifest.settingsHash&&hash(configIdentity(privateBackup.workerConfiguration))===manifest.configHash,'BACKUP_CONTENT_INVALID');
 const b=await inspect({requireLatest:true});check(b.version===BASELINE&&b.settingsHash===manifest.settingsHash&&b.configHash===manifest.configHash,'BACKUP_BASELINE_CHANGED');
 check(b.state.automatic===0&&(b.config.compatibility_flags??[]).length===0,'DELIVERY_NOT_PAUSED_OR_FLAGS_CHANGED');
 const outstanding=await query("SELECT count(*) AS count FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('READY','SENDING')");check(outstanding[0]?.count===0,'OUTBOX_NOT_DRAINED');
 const pausedExpected={...b.state,automatic:0};
 const expectedConfigHash=hash(configIdentity({...b.config,compatibility_flags:[FLAG]}));
 let next,paused=false;
 try{
  const p=await pause();paused=true;check(hash(p)===hash(pausedExpected),'PAUSE_STATE_CHANGED');
  console.log('629_AUTOMATIC_DELIVERY_PAUSED_VERIFIED');
  // Delivery was verified paused before backup and outbox is drained; do not replay historical messages.
  const stop=await inspect({requireLatest:true});check(stop.version===BASELINE&&stop.settingsHash===hash(pausedExpected)&&stop.configHash===b.configHash,'PAUSED_BASELINE_CHANGED');
  const bindings=stop.config.bindings.map(x=>({type:'inherit',name:x.name}));
  const form=new FormData();
  form.set('metadata',JSON.stringify({main_module:'production-entry.mjs',compatibility_date:stop.config.compatibility_date,compatibility_flags:[FLAG],bindings}));
  form.set('production-entry.mjs',new Blob([file],{type:'application/javascript+module'}),'production-entry.mjs');
  next=(await api(SCRIPT+'/versions',form)).id;check(/^[0-9a-f-]{36}$/i.test(next??'')&&next!==BASELINE,'NEW_VERSION_INVALID');
  const detail=await api(SCRIPT+'/versions/'+next);check(JSON.stringify(inventory(detail.resources))===JSON.stringify(expectedInventory),'NEW_BINDING_MISMATCH');
  check(await active()===BASELINE,'ACTIVE_BASELINE_CHANGED');
  await api(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:next,percentage:100}]});
  const after=await inspect();check(after.version===next&&after.settingsHash===hash(pausedExpected)&&after.configHash===expectedConfigHash,'POST_DEPLOY_INVARIANT_FAILED');
  const h=await health(),ready=await control('hybrid');check(h.autoOrders===false&&ready.ready===true&&ready.autoOrders===false&&ready.settings?.mode==='GITHUB_ACTIVE','PRODUCTION_READBACK_FAILED');
  console.log('629_DISPATCH_FLAG_DEPLOYED_PAUSED '+JSON.stringify({version:next,rollbackVersion:BASELINE,candidate:CANDIDATE,bundleSHA256:WORKER_HASH,autoOrders:false,automaticDelivery:false,provider:'GITHUB_ACTIVE',compatibilityFlag:FLAG}));
 }catch(e){
  // Never resume delivery, retry uncertain deployment, or alter unrelated settings.
  if(paused){try{await pause();if(next&&await active()===next){await api(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:BASELINE,percentage:100}]});check(await active()===BASELINE,'ROLLBACK_NOT_VERIFIED');console.log('629_ROLLBACK_VERIFIED_AUTOMATIC_OFF');}}catch{console.log('629_ROLLBACK_UNCONFIRMED_DO_NOT_RETRY');}}
  throw e;
 }
}
async function selftest(){
 const k=randomBytes(32),x=Buffer.from('629 fixture only'),sealed=seal(x,k);check(unseal(sealed,k).equals(x),'ENCRYPTION_ROUNDTRIP_FAILED');
 let rejected=false;try{unseal(sealed,randomBytes(32));}catch{rejected=true;}check(rejected,'ENCRYPTION_WRONG_KEY_ACCEPTED');
 const state={automatic:1,mode:'GITHUB_ACTIVE',payload:'fixture'};check(hash({...state,automatic:0})!==hash(state),'STATE_GUARD_FAILED');
 console.log('629 diagnostic backup encryption and pause guard self-test passed');
}
try{
 check(env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&env.GITHUB_REF==='refs/heads/629-dispatch-diagnostics-2026-12-27'&&env.GITHUB_RUN_ATTEMPT==='1','REPOSITORY_BRANCH_OR_ATTEMPT_MISMATCH');
 if(op==='selftest')await selftest();
 else if(op==='backup')await backup();
 else if(op==='deploy')await deploy();
 else throw Error('UNKNOWN_OPERATION');
}catch(e){console.error('629_DIAGNOSTIC_RELEASE_FAILURE '+(/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'RELEASE_OPERATION_FAILED'));process.exitCode=1;}

