// 629 production control only. No orders, no credential logging.
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
const ACCOUNT='0be91e3375cc677d3efbb96d8f97d4a5',DB='f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9';
const BASELINE_MAIN='6f7e9b37d4efe4e1b6c3dcd5f025a9466aae1329',BASELINE_HTML='5174ec5570097a209754ae966eeebb486c5320a8';
const CANDIDATE='0b59fc5e9199c54b7f330a92508bce24d54edb47',WORKER_HASH='24226a335f3b6dc8d420d126b445f87e333b1894222b999fc71e7dad724870cb';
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
 const w=await github('/actions/workflows/v10-background-scheduler.yml');check(w.state==='active','GITHUB_WORKFLOW_UNAVAILABLE');
}
const OLD='4fea1de4-e18a-4db9-acc0-6ec2b249cd12',OLD_PIN='086670369d2b1f9e61f89d4dc814ac6fe80a8784',BACKUP_HASH='448dbf9c3e0968ab452130f82caf407ed1d343fb3fc99699925b55b152bc5df7';
const isVersion=id=>/^[0-9a-f-]{36}$/i.test(id??'');
function verifiedBackup(){
 const dir=resolve(env.RUNNER_TEMP,'629-encrypted-backup');
 const manifest=JSON.parse(readFileSync(resolve(dir,'manifest.json'),'utf8'));
 const encrypted=readFileSync(resolve(dir,'629-production-backup.enc'));
 check(manifest.candidate===CANDIDATE&&manifest.version===OLD&&manifest.encryptedSHA256===BACKUP_HASH&&sha(encrypted)===BACKUP_HASH,'BACKUP_IDENTITY');
 const payload=JSON.parse(unseal(encrypted,key()).toString());
 check(payload.candidate===CANDIDATE&&payload.previousVersion===OLD&&sha(JSON.stringify(payload.settings))===manifest.settingsHash,'BACKUP_PAYLOAD_IDENTITY');
 check(payload.settings.mode==='GITHUB_ACTIVE'&&payload.settings.automatic===1,'UNEXPECTED_BACKUP_CONTROL_STATE');
 check(payload.cron.length===1&&payload.cron[0]===CRON&&payload.workerContentBase64&&payload.databaseSqlBase64,'BACKUP_CONTENT');
 return {manifest,payload};
}
function configEqual(actual,original){
 check(JSON.stringify(inventory(actual))===JSON.stringify(inventory(original))&&actual.compatibility_date===original.compatibility_date&&JSON.stringify(actual.compatibility_flags??[])===JSON.stringify(original.compatibility_flags??[]),'BINDINGS_OR_COMPATIBILITY_CHANGED');
 for(const binding of original.bindings){
  const b=actual.bindings.find(x=>x.name===binding.name);
  if(binding.type==='plain_text')check(b.text===binding.text,'PLAIN_BINDING_CHANGED');
  if(binding.type==='d1')check((b.id??b.database_id)===(binding.id??binding.database_id),'D1_BINDING_CHANGED');
 }
}
function stateEquals(actual,expected,paused=false){
 return sha(JSON.stringify(actual))===sha(JSON.stringify(paused?{...expected,mode:'STOP',automatic:0}:expected));
}
async function pause(original){
 check(stateEquals(await rows(),original),'SETTINGS_CHANGED_BEFORE_PAUSE');
 await query("UPDATE v12_notification_settings SET automatic=0 WHERE account='ASSTRADES' AND automatic=1");
 await query("UPDATE v10_background_settings SET mode='STOP' WHERE account='ASSTRADES' AND mode='GITHUB_ACTIVE'");
 check(stateEquals(await rows(),original,true),'PAUSE_NOT_VERIFIED');
 console.log('629_ALERTS_PAUSED_VERIFIED');
}
async function resume(original){
 check(stateEquals(await rows(),original,true),'PAUSED_SETTINGS_CHANGED');
 await query("UPDATE v10_background_settings SET mode='GITHUB_ACTIVE' WHERE account='ASSTRADES' AND mode='STOP'");
 await query("UPDATE v12_notification_settings SET automatic=1 WHERE account='ASSTRADES' AND automatic=0");
 check(stateEquals(await rows(),original),'RESUMED_SETTINGS_MISMATCH');
}
async function safety(){
 const h=await health(),s=(await control('settings')).settings,r=await control('hybrid'),m=await control('monitor'),n=await control('notifications');
 check(h.status==='ONLINE'&&h.cloudReady===true&&h.deliveryReady===true&&s.account==='ASSTRADES'&&s.autoOrders===false&&s.researchOnly===true&&s.liveDelivery===false&&r.ready===true&&r.autoOrders===false,'WORKER_READINESS_FAILED');
 check(m.settings&&n.preferences&&n.preferences.account==='ASSTRADES','CONTROL_READBACK_FAILED');
 return {mode:s.mode,tf:s.tf,automatic:n.preferences.automatic,telegram:n.preferences.telegram,markets:m.settings.markets,image1:m.settings.charts,image2:m.settings.hdChart,image3:m.settings.darkChart,text:m.settings.telegramText,autoOrders:false};
}
async function deploy(){
 check(env.PIN===OLD_PIN,'CURRENT_PIN_CHANGED');
 const {manifest,payload}=verifiedBackup();
 const file=readFileSync(resolve(env.RUNNER_TEMP,'629-candidate','production-entry.mjs'));
 check(sha(file)===WORKER_HASH,'WORKER_ARTIFACT_HASH_MISMATCH');
 auth();await githubReady();await verifyBaseFrontend();
 const b=await inspect({requireLatest:true});configEqual(b.config,payload.workerConfiguration);
 check(b.version===OLD&&b.settingsHash===manifest.settingsHash,'PRODUCTION_BASELINE_CHANGED');
 check(b.config.bindings.some(x=>x.name==='HYBRID_FREE_MODE'&&x.type==='plain_text'&&x.text==='true')&&b.config.bindings.some(x=>x.name==='GITHUB_DISPATCH_TOKEN'&&x.type==='secret_text'),'HYBRID_BINDING_MISSING');
 await safety();await api(SCRIPT+'/versions/'+OLD);
 let next,paused=false;
 try{
  // Stage exact Worker bytes before pausing. All bindings are inherited.
  const form=new FormData();
  form.set('metadata',JSON.stringify({main_module:'production-entry.mjs',compatibility_date:b.config.compatibility_date,compatibility_flags:b.config.compatibility_flags??[],bindings:b.config.bindings.map(x=>({type:'inherit',name:x.name}))}));
  form.set('production-entry.mjs',new Blob([file],{type:'application/javascript+module'}),'production-entry.mjs');
  next=(await api(SCRIPT+'/versions',form)).id;
  check(isVersion(next)&&next!==OLD,'STAGED_VERSION_INVALID');
  const detail=await api(SCRIPT+'/versions/'+next);
  check(JSON.stringify(inventory(detail.resources))===JSON.stringify(inventory(b.config)),'STAGED_BINDING_INVENTORY_MISMATCH');
  check(await active()===OLD,'STAGING_ACTIVATED_UNEXPECTEDLY');
  console.log('629_VERSION_STAGED '+next);
  paused=true;await pause(payload.settings);
  // Drain the prior five-minute slot and prevent simultaneous delivery.
  await sleep(300000);
  const stop=await inspect();configEqual(stop.config,b.config);
  check(stop.version===OLD&&stateEquals(stop.state,payload.settings,true),'BASELINE_CHANGED_DURING_DRAIN');
  await api(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:next,percentage:100}]});
  const after=await inspect();configEqual(after.config,b.config);
  check(after.version===next&&stateEquals(after.state,payload.settings,true),'DEPLOYMENT_READBACK_FAILED');
  const state=await safety();check(state.mode==='STOP'&&state.automatic===false,'DEPLOYMENT_NOT_PAUSED');
  console.log('629_DEPLOYED_PAUSED '+JSON.stringify({version:next,rollbackVersion:OLD,candidate:CANDIDATE,...state}));
 }catch(e){
  const code=/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'UNEXPECTED_DEPLOY_ERROR';
  console.error('629_RELEASE_STAGE_FAILURE '+code);
  if(paused){
   try{
    const current=await active();
    check(current===OLD||current===next,'UNEXPECTED_ACTIVE_VERSION');
    if(current===next){await api(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:OLD,percentage:100}]});}
    check(await active()===OLD,'ROLLBACK_VERSION_UNCONFIRMED');
    const r=await rows();
    if(stateEquals(r,payload.settings,true))await resume(payload.settings);
    else if(stateEquals(r,{...payload.settings,automatic:0})){
     await query("UPDATE v12_notification_settings SET automatic=1 WHERE account='ASSTRADES' AND automatic=0");
    }
    check(stateEquals(await rows(),payload.settings),'ROLLBACK_SETTINGS_UNCONFIRMED');
    await safety();
    console.log('629_ROLLBACK_AND_ORIGINAL_CONTROLS_VERIFIED');
   }catch{console.error('629_ROLLBACK_UNCONFIRMED — INSPECT BEFORE RETRY');}
  }
  throw Error('GUARDED_DEPLOY_FAILED');
 }
}
async function activate(){
 check(env.PIN===CANDIDATE&&isVersion(env.EXPECTED_VERSION)&&env.EXPECTED_VERSION!==OLD,'APPROVED_PIN_OR_VERSION_MISSING');
 const {payload}=verifiedBackup();auth();await githubReady();
 const b=await inspect();configEqual(b.config,payload.workerConfiguration);
 check(b.version===env.EXPECTED_VERSION&&stateEquals(b.state,payload.settings,true),'ACTIVATION_BASELINE_CHANGED');
 const s=await safety();check(s.mode==='STOP'&&s.automatic===false,'ACTIVATION_NOT_PAUSED');
 try{
  await resume(payload.settings);
  const after=await inspect();configEqual(after.config,b.config);
  check(after.version===b.version&&stateEquals(after.state,payload.settings),'ACTIVATED_STATE_MISMATCH');
  const ready=await safety();check(ready.mode==='GITHUB_ACTIVE'&&ready.automatic===true,'ACTIVATION_READBACK_FAILED');
  console.log('629_ACTIVATION_VERIFIED '+JSON.stringify({version:b.version,candidate:CANDIDATE,...ready}));
 }catch(e){
  // Prevent further delivery if verification fails; do not revert to an old
  // Worker while the scheduler variable names the new code.
  try{
   await query("UPDATE v12_notification_settings SET automatic=0 WHERE account='ASSTRADES'");
   await query("UPDATE v10_background_settings SET mode='STOP' WHERE account='ASSTRADES'");
   check(stateEquals(await rows(),payload.settings,true),'STOP_READBACK_FAILED');
   console.error('629_ACTIVATION_FAILED_PAUSE_VERIFIED');
  }catch{console.error('629_ACTIVATION_STOP_UNCONFIRMED');}
  throw Error('GUARDED_ACTIVATION_FAILED');
 }
}
try{
 check(env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&env.GITHUB_REF==='refs/heads/629-alert-color-format-2026-12-28'&&env.CANDIDATE_SHA===CANDIDATE&&env.GITHUB_RUN_ATTEMPT==='1'&&env.ALLOW_629_RELEASE==='true'&&env.ALLOW_629_HYBRID==='true','RELEASE_GUARD');
 if(op==='deploy')await deploy();else if(op==='activate')await activate();else throw Error('UNKNOWN_CONFIG');
}catch(e){
 const code=/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'RELEASE_OPERATION_FAILED';
 console.error('629_RELEASE_FAILURE '+code);process.exitCode=1;
}
