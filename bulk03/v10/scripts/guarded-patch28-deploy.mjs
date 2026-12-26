// 629-only pinned code release. Production backup was created and verified on owner's PC.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const ACCOUNT='0be91e3375cc677d3efbb96d8f97d4a5',DB='f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9';
const CANDIDATE='70073f7aecfca1f1de06b0e43ce96ef1f0005663',BUNDLE='46773595c8b90781f4d83591f0f4f44bc9f25dd6e9687d80339aa688897e4f22';
const OLD='29d08fcc-7718-4d6e-a88b-79548f7a1559',BACKUP='3da80b4502ef44f017b782d5a1e173909437ac2400891483ea071bd144a01329';
const ROOT='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/',SCRIPT='workers/scripts/629',D1='d1/database/'+DB,URL='https://629.asstrades.workers.dev';
const env=process.env, check=(x,c)=>{if(!x)throw Error(c);}, sha=x=>createHash('sha256').update(x).digest('hex');
const inventory=b=>b.map(x=>x.type+'/'+x.name).sort();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function cf(path,body){
 const r=await fetch(ROOT+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,...(body===undefined||body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
 check(r.ok,'CF_HTTP_'+r.status);const j=await r.json();check(j.success===true,'CF_API_REJECTED');return j.result;
}
async function query(sql,params=[]){
 const r=await cf(D1+'/query',{sql,params});check(Array.isArray(r)&&r.every(x=>x.success!==false),'D1_REJECTED');return r[0]?.results??[];
}
async function rows(){
 const r=await query("SELECT b.mode,b.tf,n.automatic,n.telegram,n.mobile,m.payload FROM v10_background_settings b JOIN v12_notification_settings n USING(account) JOIN v15_monitor_settings m USING(account) WHERE b.account='ASSTRADES'");
 check(r.length===1&&typeof r[0].payload==='string','D1_SETTINGS_INVALID');return r[0];
}
async function active(){
 const a=(await cf(SCRIPT+'/deployments')).deployments?.[0]?.versions??[];
 check(a.length===1&&a[0].percentage===100&&/^[0-9a-f-]{36}$/i.test(a[0].version_id),'ACTIVE_VERSION_INVALID');return a[0].version_id;
}
async function inspect(id){
 check(await active()===id,'ACTIVE_VERSION_CHANGED');
 const cfg=await cf(SCRIPT+'/settings'),cron=(await cf(SCRIPT+'/schedules')).schedules.map(x=>x.cron);
 check(JSON.stringify(cron)===JSON.stringify(['2-59/5 * * * *']),'CRON_CHANGED');
 check(cfg.compatibility_date==='2026-12-13'&&cfg.bindings.every(x=>['secret_text','plain_text','d1'].includes(x.type)),'BINDINGS_OR_COMPATIBILITY_CHANGED');
 const d=cfg.bindings.filter(x=>x.type==='d1'&&x.name==='CONTROL_DB');check(d.length===1&&(d[0].id??d[0].database_id)===DB,'D1_MISMATCH');
 return cfg;
}
async function health(){
 const r=await fetch(URL+'/health',{redirect:'error',signal:AbortSignal.timeout(15000)});check(r.ok,'HEALTH_HTTP_'+r.status);const h=await r.json();check(h.app==='629'&&h.account==='ASSTRADES'&&h.autoOrders===false,'HEALTH_SAFETY');
}
async function monitor(){
 const r=await fetch(URL+'/background/monitor',{headers:{Authorization:'Bearer '+env.CONTROL_TOKEN},redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'CONTROL_HTTP_'+r.status);const m=await r.json();check(m.ok===true,'CONTROL_FAILED');return m;
}
async function pause(){
 await query("UPDATE v12_notification_settings SET automatic=0 WHERE account='ASSTRADES'");
 await query("UPDATE v10_background_settings SET mode='STOP' WHERE account='ASSTRADES'");
 const a=await rows();check(a.automatic===0&&a.mode==='STOP','PAUSE_FAILED');return a;
}
async function deploy(){
 check(env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&env.GITHUB_REF==='refs/heads/629-patch28-release-control-2026-12-26'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.ALLOW_629_RELEASE==='true','RELEASE_NOT_AUTHORIZED');
 check(env.CANDIDATE_SHA===CANDIDATE&&env.PRIVATE_BACKUP_SHA===BACKUP&&env.PREFLIGHT_VERSION===OLD&&env.PREFLIGHT_SETTINGS_HASH,'EXACT_CANDIDATE_BACKUP_PREFLIGHT_REQUIRED');
 check(env.CLOUDFLARE_API_TOKEN&&env.CONTROL_TOKEN,'RELEASE_CREDENTIALS_REQUIRED');
 const file=readFileSync('629-worker/production-entry.mjs');check(sha(file)===BUNDLE&&readFileSync('629-worker/candidate.sha','utf8').trim()===CANDIDATE,'BUNDLE_MISMATCH');
 const cfg=await inspect(OLD);check((await cf(SCRIPT+'/versions')).items?.[0]?.id===OLD,'LATEST_VERSION_MISMATCH');
 const before=await rows();check(sha(JSON.stringify(before))===env.PREFLIGHT_SETTINGS_HASH&&before.mode==='CLOUD_ACTIVE'&&before.tf==='5m'&&before.automatic===1&&before.telegram===1&&before.mobile===1,'BASELINE_CHANGED');
 await health();
 let next,mutated=false;
 try{
  mutated=true;const stopped=await pause();
  check(stopped.payload===before.payload&&stopped.tf===before.tf&&stopped.telegram===before.telegram&&stopped.mobile===before.mobile,'SETTINGS_CHANGED');
  console.log('629 automatic alerts paused; draining prior five-minute scan before code-only release.');
  await sleep(305000);
  const paused=await rows();check(JSON.stringify(paused)===JSON.stringify(stopped),'PAUSED_SETTINGS_CHANGED');
  const stable=await inspect(OLD);check((await cf(SCRIPT+'/versions')).items?.[0]?.id===OLD&&JSON.stringify(inventory(stable.bindings))===JSON.stringify(inventory(cfg.bindings)),'BASELINE_BINDINGS_CHANGED');
  const form=new FormData();
  form.set('metadata',JSON.stringify({main_module:'production-entry.mjs',compatibility_date:stable.compatibility_date,compatibility_flags:stable.compatibility_flags??[],bindings:stable.bindings.map(x=>({type:'inherit',name:x.name}))}));
  form.set('production-entry.mjs',new Blob([file],{type:'application/javascript+module'}),'production-entry.mjs');
  next=(await cf(SCRIPT+'/versions',form)).id;check(/^[0-9a-f-]{36}$/i.test(next??'')&&next!==OLD,'NEW_VERSION_INVALID');
  const detail=await cf(SCRIPT+'/versions/'+next);
  check(JSON.stringify(inventory(detail.resources.bindings))===JSON.stringify(inventory(cfg.bindings)),'NEW_BINDINGS_MISMATCH');
  check(await active()===OLD,'ACTIVE_VERSION_CHANGED');
  await cf(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:next,percentage:100}]});
  const current=await inspect(next);check(JSON.stringify(inventory(current.bindings))===JSON.stringify(inventory(cfg.bindings)),'LIVE_BINDINGS_MISMATCH');
  await health();const m=await monitor();
  check(JSON.stringify(m.settings.markets)==='["BTCUSD"]'&&m.settings.charts===true&&m.settings.hdChart===false&&m.settings.summary===false&&m.settings.telegramText===true&&m.settings.every5mStatus===false&&m.telegram===true&&m.mobile===true&&m.interval==='5m','APP_DEFAULTS_MISMATCH');
  check(JSON.stringify(await rows())===JSON.stringify(stopped),'D1_SETTINGS_CHANGED');
  console.log('629_PATCH28_WORKER_VERIFIED '+JSON.stringify({version:next,rollbackVersion:OLD,candidate:CANDIDATE,autoOrders:false,automaticAlerts:false,mode:'STOP',btcOnly:true,image1:true,image2:false,image3:false}));
 }catch(e){
  if(mutated){
   try{
    await pause();
    const live=await active();
    if(next&&live===next){await cf(SCRIPT+'/deployments',{strategy:'percentage',versions:[{version_id:OLD,percentage:100}]});await inspect(OLD);await health();console.log('629 rollback verified; delivery remains STOP/OFF.');}
    else if(live===OLD)console.log('629 old version retained; delivery remains STOP/OFF.');
    else console.log('629 active version uncertain: inspect before any retry.');
   }catch{console.log('629 rollback or STOP unconfirmed: inspect before any retry.');}
  }
  throw e;
 }
}
try{await deploy();}catch(e){console.error('629_RELEASE_FAILURE '+(/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'RELEASE_OPERATION_FAILED'));process.exitCode=1;}
