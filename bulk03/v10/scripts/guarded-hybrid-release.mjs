// 629 production control only. No orders, no credential logging.
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
const ACCOUNT='0be91e3375cc677d3efbb96d8f97d4a5',DB='f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9';
const BASELINE_MAIN='f0697ef7136af5e2cb6b3618bbe8d9184e40fdc3',BASELINE_HTML='a0b8a4294812b37ac4a4d813b245c598a584851f';
const CANDIDATE='e668a6f248dcfdd6278a053082be01b07341708d',WORKER_HASH='7e2c41b25c4558c4fd575176132d219f32e797592fd481ac284aa8771504dfaf';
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
 const version=await active(),config=await api(SCRIPT+'/settings'),cron=(await api(SCRIPT+'/schedules')).schedules.map(x=>x.cron);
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
 const main=await githubPublic('/git/ref/heads/main');check(main.object?.sha===BASELINE_MAIN,'BASELINE_MAIN_CHANGED');
 const front=await fetch('https://asstrades-ship-it.github.io/629/',{redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'});
 check(front.ok&&gitBlob(Buffer.from(await front.arrayBuffer()))===BASELINE_HTML,'BASELINE_PAGES_MISMATCH');
}
async function githubReady(){
 const r=await github('');check(r.full_name==='asstrades-ship-it/629'&&r.visibility==='public'&&r.default_branch==='main','GITHUB_REPOSITORY_MISMATCH');
 const w=await github('/actions/workflows/v10-background-scheduler.yml');check(w.state==='active','GITHUB_WORKFLOW_DISABLED');
}
async function pause(){
 // Stop notifications before switching provider; never restore automatic delivery here.
 await query("UPDATE v12_notification_settings SET automatic=0 WHERE account='ASSTRADES'");
 await query("UPDATE v10_background_settings SET mode='STOP' WHERE account='ASSTRADES'");
 const r=await rows();check(r.automatic===0&&r.mode==='STOP','STOP_NOT_VERIFIED');
 console.log('629 delivery disabled and STOP verified.');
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
async function preflight(){
 const b=await inspect({requireLatest:true});const h=await health();await verifyBaseFrontend();
 const k=(()=>{try{key();return true;}catch{return false;}})();
 const dispatchConfigured=(env.DISPATCH_TOKEN_629??'').length>=32;
 if(dispatchConfigured)await githubReady();
 console.log('629_PREFLIGHT '+JSON.stringify({version:b.version,cron:b.cron,dbVerified:true,mode:b.state.mode,automatic:b.state.automatic===1,autoOrders:h.autoOrders,dispatchConfigured,dispatchReadVerified:dispatchConfigured,backupKeyConfigured:k,controlConfigured:(env.CONTROL_TOKEN??'').length>=32}));
 out('previous_version',b.version);out('settings_hash',b.settingsHash);
 if(env.REQUIRE_ACTIVATION_KEYS==='true'){key();auth();check(dispatchConfigured,'DISPATCH_TOKEN_629_MISSING');check(!b.config.bindings.some(x=>['HYBRID_FREE_MODE','GITHUB_DISPATCH_TOKEN'].includes(x.name)),'ALREADY_HYBRID_INSPECT_FIRST');}
}
async function backup(){
 check(env.PREVIOUS_VERSION&&env.EXPECTED_SETTINGS_HASH,'PREFLIGHT_REQUIRED');const k=key();
 const b=await inspect({requireLatest:true});
 check(b.version===env.PREVIOUS_VERSION&&b.settingsHash===env.EXPECTED_SETTINGS_HASH,'BASELINE_CHANGED');
 const script=Buffer.from(await (await raw(SCRIPT+'/content/v2')).arrayBuffer());check(script.length>0,'WORKER_CONTENT_EMPTY');
 const detail=await api(SCRIPT+'/versions/'+b.version);
 const sql=await exportD1(),end=await inspect({requireLatest:true});
 check(end.version===b.version&&end.settingsHash===b.settingsHash,'BACKUP_BASELINE_CHANGED');
 const payload=Buffer.from(JSON.stringify({schema:'629-backup-v1',createdAt:new Date().toISOString(),candidate:CANDIDATE,previousVersion:b.version,settings:b.state,workerConfiguration:b.config,workerVersion:detail,cron:b.cron,workerContentBase64:script.toString('base64'),databaseSqlBase64:sql.toString('base64')}));
 const encrypted=seal(payload,k);check(sha(unseal(encrypted,k))===sha(payload),'BACKUP_ENCRYPTION_VERIFY_FAILED');
 const folder=resolve(env.RUNNER_TEMP,'629-private-backup');mkdirSync(folder,{recursive:true,mode:0o700});
 writeFileSync(resolve(folder,'629-production-backup.enc'),encrypted,{mode:0o600});
 const manifest={schema:'629-backup-v1',candidate:CANDIDATE,version:b.version,settingsHash:b.settingsHash,encryptedSHA256:sha(encrypted),workerBytes:script.length,d1SqlBytes:sql.length,createdAt:new Date().toISOString()};
 writeFileSync(resolve(folder,'manifest.json'),JSON.stringify(manifest,null,2),{mode:0o600});
 console.log('629_BACKUP_VERIFIED '+JSON.stringify({version:b.version,workerBytes:script.length,d1SqlBytes:sql.length,encryptedSHA256:manifest.encryptedSHA256}));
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
 check(env.ALLOW_629_RELEASE==='true','RELEASE_DISABLED');check(env.EXPECTED_SETTINGS_HASH&&env.PREVIOUS_VERSION,'PREFLIGHT_REQUIRED');
 const file=readFileSync('629-worker/production-entry.mjs'),manifest=JSON.parse(readFileSync('629-backup/manifest.json','utf8')),enc=readFileSync('629-backup/629-production-backup.enc');
 check(sha(file)===WORKER_HASH&&readFileSync('629-worker/candidate.sha','utf8').trim()===CANDIDATE,'CANDIDATE_ARTIFACT_MISMATCH');
 check(manifest.candidate===CANDIDATE&&manifest.version===env.PREVIOUS_VERSION&&manifest.settingsHash===env.EXPECTED_SETTINGS_HASH&&manifest.encryptedSHA256===sha(enc),'BACKUP_ARTIFACT_MISMATCH');
 const privateBackup=JSON.parse(unseal(enc,key()));check(privateBackup.previousVersion===manifest.version&&privateBackup.databaseSqlBase64&&privateBackup.workerContentBase64,'BACKUP_CONTENT_INVALID');
 auth();await githubReady();await verifyBaseFrontend();const b=await inspect({requireLatest:true});
 check(b.version===manifest.version&&b.settingsHash===manifest.settingsHash,'BASELINE_CHANGED');
 check(!b.config.bindings.some(x=>['HYBRID_FREE_MODE','GITHUB_DISPATCH_TOKEN'].includes(x.name)),'ALREADY_HYBRID_INSPECT_FIRST');
 let next;
 try{
  await pause();
  // Allow the previous five-minute invocation/lease to finish. Never enable two providers.
  await sleep(300000);
  const stop=await inspect({requireLatest:true});check(stop.version===b.version&&stop.state.mode==='STOP'&&stop.state.automatic===0&&JSON.stringify(inventory(stop.config))===JSON.stringify(inventory(b.config)),'STOP_OR_BINDING_CHANGED');
  const bindings=stop.config.bindings.map(x=>({type:'inherit',name:x.name}));
  bindings.push({type:'plain_text',name:'HYBRID_FREE_MODE',text:'true'},{type:'secret_text',name:'GITHUB_DISPATCH_TOKEN',text:env.DISPATCH_TOKEN_629});
  const form=new FormData();
  form.set('metadata',JSON.stringify({main_module:'production-entry.mjs',compatibility_date:stop.config.compatibility_date,compatibility_flags:stop.config.compatibility_flags??[],bindings}));
  form.set('production-entry.mjs',new Blob([file],{type:'application/javascript+module'}),'production-entry.mjs');
  next=(await api(SCRIPT+'/versions',form)).id;
  check(/^[0-9a-f-]{36}$/i.test(next??'')&&next!==b.version,'NEW_VERSION_INVALID');
  const detail=await api(SCRIPT+'/versions/'+next);
  const wanted=[...inventory(stop.config),'plain_text/HYBRID_FREE_MODE','secret_text/GITHUB_DISPATCH_TOKEN'].sort();
  check(JSON.stringify(inventory(detail.resources))===JSON.stringify(wanted),'NEW_BINDING_MISMATCH');
  await api(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:next,percentage:100}]});
  await verifyVersion(next);
  const ready=await control('hybrid');check(ready.ready===true&&ready.autoOrders===false,'HYBRID_NOT_READY');
  // Keep automatic=false; preserve credential values and all fields except approved alert defaults.
  const monitor=await control('monitor');
  await control('monitor',{settings:{...monitor.settings,markets:['BTCUSD'],charts:true,hdChart:false,darkChart:false,every5mStatus:false},telegram:monitor.telegram,mobile:monitor.mobile});
  const after=await control('monitor'),row=await rows(),h=await health();
  check(JSON.stringify(after.settings.markets)==='["BTCUSD"]'&&after.settings.charts===true&&after.settings.hdChart===false&&after.settings.darkChart===false&&after.settings.every5mStatus===false&&row.mode==='STOP'&&row.automatic===0&&h.autoOrders===false,'DEFAULTS_READBACK_FAILED');
  console.log('629_DEPLOYED_PAUSED '+JSON.stringify({version:next,rollbackVersion:b.version,candidate:CANDIDATE,autoOrders:false,automaticDelivery:false,mode:'STOP'}));
 }catch(e){
  // No retry of an uncertain deploy or TEST. Always keep automatic delivery paused.
  try{await pause();if(next&&await active()===next)await restore(b.version,next);}catch{console.log('629_ROLLBACK_UNCONFIRMED — DO NOT RETRY');}
  throw Error('DEPLOY_FAILED_PAUSED_OR_REQUIRES_INSPECTION');
 }
}
async function monitor(){
 check(env.ALLOW_629_RELEASE==='true'&&env.ALLOW_629_HYBRID==='true'&&env.ASSTRADES_629_HYBRID_SHA===CANDIDATE,'HYBRID_VARIABLES_NOT_PINNED');
 check(env.EXPECTED_CURRENT_VERSION_ID,'EXPECTED_VERSION_REQUIRED');const b=await verifyVersion(env.EXPECTED_CURRENT_VERSION_ID);
 check(b.state.mode==='STOP'&&b.state.automatic===0&&b.config.bindings.some(x=>x.name==='HYBRID_FREE_MODE'&&x.type==='plain_text'&&x.text==='true')&&b.config.bindings.some(x=>x.name==='GITHUB_DISPATCH_TOKEN'&&x.type==='secret_text'),'PAUSED_HYBRID_REQUIRED');
 await githubReady();
 for(const [path,expected] of Object.entries(expectedMainBlobs)){
  const actual=await githubPublic('/contents/'+path+'?ref=main');check(actual.sha===expected,'MAIN_SOURCE_NOT_PINNED');
 }
 for(const path of ['index.html','v12-remote-controls.js']){
  const front=await fetch('https://asstrades-ship-it.github.io/629/'+(path==='index.html'?'':path),{redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'});
  check(front.ok&&gitBlob(Buffer.from(await front.arrayBuffer()))===expectedMainBlobs[path],'PAGES_NOT_MATCHING');
 }
 const ready=await control('hybrid'),m=await control('monitor');check(ready.ready===true&&m.telegram===true&&JSON.stringify(m.settings.markets)==='["BTCUSD"]'&&m.settings.charts===true&&m.settings.hdChart===false&&m.settings.darkChart===false,'HYBRID_DEFAULTS_MISMATCH');
 try{
  await query("UPDATE v10_background_settings SET mode='GITHUB_ACTIVE' WHERE account='ASSTRADES' AND mode='STOP'");
  const after=await rows();check(after.mode==='GITHUB_ACTIVE'&&after.automatic===0,'MONITOR_MODE_NOT_VERIFIED');
 }catch{try{await pause();}catch{console.log('629_STOP_UNCONFIRMED');}throw Error('MONITOR_ACTIVATION_FAILED');}
 console.log('629_SCAN_ACTIVE_DELIVERY_PAUSED — WAIT FOR ANDROID TEST CONFIRMATION');
}
async function observe(){
 const b=await inspect(),h=await health(),date=new Date().toISOString().slice(0,10);
 const queryString='query D1($accountTag:String!,$date:Date!,$databaseId:String!){viewer{accounts(filter:{accountTag:$accountTag}){d1AnalyticsAdaptiveGroups(limit:10000,filter:{date_geq:$date,date_leq:$date,databaseId:$databaseId}){sum{readQueries writeQueries rowsRead rowsWritten}}}}}';
 const r=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({query:queryString,variables:{accountTag:ACCOUNT,date,databaseId:DB}}),signal:AbortSignal.timeout(15000)});
 check(r.ok,'D1_METRICS_HTTP');const data=await r.json();check(!data.errors?.length&&data.data?.viewer?.accounts,'D1_METRICS_UNAVAILABLE');
 const a=data.data.viewer.accounts.flatMap(x=>x.d1AnalyticsAdaptiveGroups??[]),sum=k=>a.reduce((n,x)=>n+Number(x.sum?.[k]??0),0);
 console.log('629_OBSERVATION '+JSON.stringify({version:b.version,mode:b.state.mode,automatic:b.state.automatic===1,autoOrders:h.autoOrders,date,readQueries:sum('readQueries'),writeQueries:sum('writeQueries'),rowsRead:sum('rowsRead'),rowsWritten:sum('rowsWritten')}));
}
async function selftest(){
 const k=randomBytes(32),x=Buffer.from('629 fixture only'),sealed=seal(x,k);
 check(unseal(sealed,k).equals(x),'ENCRYPTION_ROUNDTRIP_FAILED');
 let rejected=false;try{unseal(sealed,randomBytes(32));}catch{rejected=true;}check(rejected,'ENCRYPTION_WRONG_KEY_ACCEPTED');console.log('629 backup encryption self-test passed');
}
try{
 if(op==='selftest')await selftest();
 else{
  check(env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&env.GITHUB_REF==='refs/heads/629-alert-control-repair-2026-12-23'&&env.CANDIDATE_SHA===CANDIDATE,'REPOSITORY_BRANCH_OR_PIN_MISMATCH');
  if(op==='preflight')await preflight();else if(op==='observe')await observe();
  else{
   check(env.GITHUB_EVENT_NAME==='workflow_dispatch','MANUAL_OPERATION_REQUIRED');
   if(op==='backup')await backup();else if(op==='deploy')await deploy();else if(op==='monitor')await monitor();else if(op==='rollback'){
    check(env.ALLOW_629_RELEASE==='true'&&/^[0-9a-f-]{36}$/i.test(env.ROLLBACK_VERSION_ID??'')&&/^[0-9a-f-]{36}$/i.test(env.EXPECTED_CURRENT_VERSION_ID??''),'ROLLBACK_GUARD');
    await restore(env.ROLLBACK_VERSION_ID,env.EXPECTED_CURRENT_VERSION_ID);
   }else throw Error('UNKNOWN_OPERATION');
  }
 }
}catch(e){
 // Redact unexpected library/network errors (may contain signed URLs or other secrets).
 const code=/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'RELEASE_OPERATION_FAILED';
 console.error('629_RELEASE_FAILURE '+code);process.exitCode=1;
}
