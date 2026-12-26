// Guarded production activation; no orders or historical sends.
import {createHash} from 'node:crypto';
const env=process.env;
const repo='asstrades-ship-it/629',candidate='bb039599d46602625222768f0c9ae52d44198871';
const main='d02ae8ab3a100b1188180a92159bb1844c39c594';
const root='https://api.github.com/repos/'+repo;
const cf='https://api.cloudflare.com/client/v4/accounts/0be91e3375cc677d3efbb96d8f97d4a5/';
const db='d1/database/f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9/query';
const worker='https://629.asstrades.workers.dev';
const files={'index.html':'5174ec5570097a209754ae966eeebb486c5320a8','delta-cloud-settings.js':'9b0ee795ebf886241d3c814bfeb47c8b40e4cfd4'};
const check=(x,c)=>{if(!x)throw Error(c)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const jsonHeaders={'Content-Type':'application/json','Accept':'application/json'};
async function request(url,token,method='GET',body,allow404=false){
 const r=await fetch(url,{method,headers:{...jsonHeaders,Authorization:'Bearer '+token,'User-Agent':'629-guarded-release'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(25000)});
 if(allow404&&r.status===404)return null;
 check(r.ok,'API_HTTP_'+r.status);
 return r.status===204?null:await r.json();
}
const gh=(p,m,b,a)=>request(root+p,env.DISPATCH_TOKEN_629,m,b,a);
const cfreq=async(p,m,b)=>{const r=await request(cf+p,env.CLOUDFLARE_API_TOKEN,m,b);check(r.success===true,'CF_REJECTED');return r.result};
async function query(sql){const r=await cfreq(db,'POST',{sql});check(r[0]?.success===true,'D1_REJECTED');return r[0].results}
const control=async(p)=>{const r=await request(worker+'/background/'+p,env.CONTROL_TOKEN);check(r.ok===true,'CONTROL_REJECTED');return r};
const state=async()=>{const q=await query("SELECT b.mode,b.tf,n.automatic,n.telegram,n.mobile FROM v10_background_settings b JOIN v12_notification_settings n USING(account) WHERE b.account='ASSTRADES'");check(q.length===1,'SETTINGS_MISSING');return q[0]};
const snapshot=async()=>(await query("SELECT generated_at,candle_ts FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market='BTCUSD' AND tf='5m'"))[0];
async function verifyMain(){
 check((await gh('/git/ref/heads/main')).object.sha===main,'MAIN_CHANGED');
 check((await gh('/contents/.github/workflows/v10-background-scheduler.yml?ref='+main)).sha==='c61f460724dac326ab00ca6bf013726717d5f512','SCHEDULER_HASH_CHANGED');
 for(const [path,hash] of Object.entries(files)){
  const r=await fetch('https://asstrades-ship-it.github.io/629/'+path+'?release='+main,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)return false;
  const b=Buffer.from(await r.arrayBuffer());
  if(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')!==hash)return false;
 }return true
}
async function setVar(name,value){
 const path='/actions/variables/'+name,old=await gh(path,'GET',undefined,true);
 if(old?.value!==value)await gh(old?path:'/actions/variables',old?'PATCH':'POST',{name,value});
 check((await gh(path)).value===value,'VARIABLE_READBACK_FAILED');
}
async function verifyWorker(){
 const d=await cfreq('workers/scripts/629/deployments');
 check(d.deployments[0]?.versions?.length===1&&d.deployments[0].versions[0].version_id===env.EXPECTED_WORKER&&d.deployments[0].versions[0].percentage===100,'WORKER_CHANGED');
 const cron=await cfreq('workers/scripts/629/schedules');
 check(cron.schedules.length===1&&cron.schedules[0].cron==='2-59/5 * * * *','CRON_CHANGED');
 const h=await control('hybrid');check(h.ready===true&&h.autoOrders===false,'HYBRID_NOT_READY');
 const m=(await control('monitor')).settings;
 check(JSON.stringify(m.markets)==='["BTCUSD"]'&&m.charts===true&&m.hdChart===false&&m.darkChart===false&&m.every5mStatus===false,'MONITOR_DEFAULTS_CHANGED');
}
let started=false;
try{
 check(env.GITHUB_REPOSITORY===repo&&env.GITHUB_REF==='refs/heads/629-mobile-handover-b569b99'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.ALLOW_629_RELEASE==='true','RELEASE_NOT_APPROVED');
 check(/^[0-9a-f-]{36}$/.test(env.EXPECTED_WORKER??'')&&env.EXPECTED_WORKER!=='a56e3ce4-d256-4050-b340-63f9e9e67ae5','INVALID_EXPECTED_VERSION');
 await verifyWorker();const prior=await state();check(prior.mode==='STOP'&&prior.automatic===0&&prior.tf==='5m'&&prior.telegram===1,'PAUSED_SETTINGS_CHANGED');
 let published=false;
 for(let i=0;i<25;i++){if(await verifyMain()){published=true;break}await sleep(12000)}
 check(published,'PAGES_NOT_PUBLISHED');
 console.log('629_PAGES_VERIFIED');
 // Use the existing restricted dispatch credential; fail closed if variable write is not permitted.
 await setVar('ASSTRADES_629_HYBRID_SHA',candidate);
 await setVar('ALLOW_629_HYBRID','true');
 const path='/actions/workflows/v10-background-scheduler.yml';
 const w=await gh(path);check(['active','disabled_manually'].includes(w.state),'SCHEDULER_STATE');
 if(w.state!=='active')await gh(path+'/enable','PUT');
 check((await gh(path)).state==='active','SCHEDULER_ENABLE_FAILED');
 await verifyWorker();
 const s=await state();check(s.mode==='STOP'&&s.automatic===0&&s.tf==='5m'&&s.telegram===1,'PAUSE_CHANGED');
 const old=await snapshot(),since=Date.now();
 await query("UPDATE v10_background_settings SET mode='GITHUB_ACTIVE' WHERE account='ASSTRADES' AND mode='STOP' AND tf='5m'");
 started=true;
 const on=await state();check(on.mode==='GITHUB_ACTIVE'&&on.automatic===0,'MONITOR_START_FAILED');
 console.log('629_MONITOR_ONLY_ACTIVE; waiting for real Cloudflare-dispatched scan');
 let passed=false;
 for(let i=0;i<45;i++){
  const snap=await snapshot(),s=await state();check(s.mode==='GITHUB_ACTIVE'&&s.automatic===0&&s.telegram===1,'MONITOR_STATE_CHANGED');
  if(snap?.generated_at>=since&&snap.generated_at>(old?.generated_at??0)){
   const runs=await gh(path+'/runs?event=workflow_dispatch&branch=main&per_page=10');
   const success=runs.workflow_runs.find(r=>r.head_sha===main&&r.conclusion==='success'&&Date.parse(r.created_at)>=since-1000);
   if(success){
    const jobs=await gh('/actions/runs/'+success.id+'/jobs');
    if(jobs.jobs.some(j=>j.name==='scan'&&j.conclusion==='success')){passed=true;console.log('629_FIRST_CLOUD_DISPATCH_SCAN_VERIFIED '+JSON.stringify({run:success.id,generatedAt:snap.generated_at,candle:snap.candle_ts}));break}
   }
  }
  await sleep(12000);
 }
 check(passed,'FIRST_SCAN_NOT_VERIFIED');
 await verifyWorker();check(await verifyMain(),'PAGES_CHANGED');
 const final=await state();check(final.mode==='GITHUB_ACTIVE'&&final.automatic===0&&final.telegram===1,'ALERT_STATE_CHANGED');
 await query("UPDATE v12_notification_settings SET automatic=1 WHERE account='ASSTRADES' AND automatic=0 AND telegram=1 AND EXISTS(SELECT 1 FROM v10_background_settings WHERE account='ASSTRADES' AND mode='GITHUB_ACTIVE')");
 const activated=await state();check(activated.mode==='GITHUB_ACTIVE'&&activated.automatic===1&&activated.telegram===1,'ALERT_ACTIVATION_FAILED');
 console.log('629_PRODUCTION_ACTIVE '+JSON.stringify({...activated,autoOrders:false,source:candidate,worker:env.EXPECTED_WORKER}));
}catch(e){
 if(started){try{await query("UPDATE v12_notification_settings SET automatic=0 WHERE account='ASSTRADES'");await query("UPDATE v10_background_settings SET mode='STOP' WHERE account='ASSTRADES'");console.log('629_SAFE_PAUSE_VERIFIED '+JSON.stringify(await state()))}catch{console.log('629_PAUSE_REQUIRES_INSPECTION')}}
 console.error('629_ACTIVATION_HOLD '+(/^[A-Z0-9_]{1,100}$/.test(e?.message??'')?e.message:'UNEXPECTED_ERROR'));process.exitCode=1;
}
