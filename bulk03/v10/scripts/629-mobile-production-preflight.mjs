// 629 production control only. No orders, no credential logging.
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {appendFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
const ACCOUNT='0be91e3375cc677d3efbb96d8f97d4a5',DB='f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9';
const BASELINE_MAIN='3257b63cb8391d7388792e3c10681e62a59e4179',BASELINE_HTML='61adda8dd9210600cafb8662b2744abd2c2f3654';
const CANDIDATE='b9f721344b21cb59aeb0dec16d38a986244bcf1a',WORKER_HASH='efe9fff1b2c5fae5106fcdcdcbdc2ad76f455938b9ab1bd8c8f5f3d4972adba3';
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
 const w=await github('/actions/workflows/v10-background-scheduler.yml');check(['active','disabled_manually','disabled_inactivity'].includes(w.state),'GITHUB_WORKFLOW_UNAVAILABLE');console.log('629_SCHEDULER_STATE '+w.state);
}
async function preflight(){
 const b=await inspect({requireLatest:true});const h=await health();await verifyBaseFrontend();
 const k=(()=>{try{key();return true;}catch{return false;}})();
 const dispatchConfigured=(env.DISPATCH_TOKEN_629??'').length>=32;
 let dispatchReadVerified=false; if(dispatchConfigured){try{await githubReady();dispatchReadVerified=true;}catch{console.log('629_DISPATCH_READ_NOT_VERIFIED');}}
 console.log('629_PREFLIGHT '+JSON.stringify({version:b.version,cron:b.cron,dbVerified:true,mode:b.state.mode,automatic:b.state.automatic===1,autoOrders:h.autoOrders,dispatchConfigured,dispatchReadVerified,backupKeyConfigured:k,controlConfigured:(env.CONTROL_TOKEN??'').length>=32}));

 if(env.REQUIRE_ACTIVATION_KEYS==='true'){key();auth();check(dispatchConfigured&&dispatchReadVerified,'DISPATCH_TOKEN_629_MISSING_OR_INVALID');check(!b.config.bindings.some(x=>['HYBRID_FREE_MODE','GITHUB_DISPATCH_TOKEN'].includes(x.name)),'ALREADY_HYBRID_INSPECT_FIRST');}
}
async function selftest(){
 const k=randomBytes(32),x=Buffer.from('629 fixture only'),sealed=seal(x,k);
 check(unseal(sealed,k).equals(x),'ENCRYPTION_ROUNDTRIP_FAILED');
 let rejected=false;try{unseal(sealed,randomBytes(32));}catch{rejected=true;}check(rejected,'ENCRYPTION_WRONG_KEY_ACCEPTED');console.log('629 backup encryption self-test passed');
}
try{
 check(env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&env.GITHUB_REF==='refs/heads/629-mobile-handover-b569b99'&&env.CANDIDATE_SHA===CANDIDATE,'REPOSITORY_BRANCH_OR_PIN_MISMATCH');
 if(op==='selftest')await selftest();
 else if(op==='preflight')await preflight();
 else throw Error('UNKNOWN_OPERATION');
}catch(e){
 const code=/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'RELEASE_OPERATION_FAILED';
 console.error('629_RELEASE_FAILURE '+code);process.exitCode=1;
}
