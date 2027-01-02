// 629 production control only. No orders, no credential logging.
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
const ACCOUNT='0be91e3375cc677d3efbb96d8f97d4a5',DB='f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9';
const BASE='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/',SCRIPT='workers/scripts/629',D1='d1/database/'+DB,URL='https://629.asstrades.workers.dev',CRON='2-59/5 * * * *';
const env=process.env,op=process.argv[2],check=(v,code)=>{if(!v)throw new Error(code);};
const sha=b=>createHash('sha256').update(b).digest('hex'),gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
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
 const r=await query("SELECT b.mode,b.tf,n.automatic,n.telegram,n.mobile,m.payload FROM v10_background_settings b JOIN v12_notification_settings n USING(account) JOIN v15_monitor_settings m USING(account) WHERE b.account='ASSTRADES'");
 check(r.length===1&&r[0].payload&&['STOP','CLOUD_ACTIVE','GITHUB_ACTIVE'].includes(r[0].mode),'D1_SETTINGS_INVALID');return r[0];
}
async function active(){
 const v=(await api(SCRIPT+'/deployments')).deployments?.[0]?.versions??[];
 check(v.length===1&&v[0].percentage===100&&/^[0-9a-f-]{36}$/i.test(v[0].version_id),'ACTIVE_VERSION_INVALID');return v[0].version_id;
}
async function inspect({requireLatest=false}={}){
 const version=await active(),config=await api(SCRIPT+'/settings'),cron=(await api(SCRIPT+'/schedules')).schedules.map(x=>x.cron);
 check(config.bindings.every(x=>['secret_text','plain_text'].includes(x.type)||(x.type==='d1'&&x.name==='CONTROL_DB')||(x.type==='kv_namespace'&&x.name==='HD629')),'UNEXPECTED_BINDING');
 const binding=config.bindings.filter(x=>x.type==='d1'&&x.name==='CONTROL_DB');
 check(binding.length===1&&(binding[0].id??binding[0].database_id)===DB,'D1_BINDING_MISMATCH');
 if(requireLatest)check((await api(SCRIPT+'/versions')).items?.[0]?.id===version,'LATEST_VERSION_MISMATCH');
 config.bindings.sort((a,b)=>a.name.localeCompare(b.name));const state=await rows();return {version,config,cron,state,settingsHash:sha(JSON.stringify(state))};
}
async function health(){
 const r=await fetch(URL+'/health',{redirect:'error',signal:AbortSignal.timeout(15000)});
 check(r.ok,'HEALTH_HTTP_'+r.status);const h=await r.json();
 check(h.app==='629'&&h.account==='ASSTRADES'&&h.autoOrders===false,'HEALTH_SAFETY');return h;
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
async function selftest(){
 const k=randomBytes(32),x=Buffer.from('629 fixture only'),sealed=seal(x,k);
 check(unseal(sealed,k).equals(x),'ENCRYPTION_ROUNDTRIP_FAILED');
 let rejected=false;try{unseal(sealed,randomBytes(32));}catch{rejected=true;}check(rejected,'ENCRYPTION_WRONG_KEY_ACCEPTED');console.log('629 backup encryption self-test passed');
}
import {DatabaseSync} from 'node:sqlite';
const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
const dir=resolve(env.RUNNER_TEMP||'.','629-private-backup');
const file=n=>resolve(dir,n);
const context={schema:'629-02G',run:env.GITHUB_RUN_ID,commit:env.GITHUB_SHA};
async function capture(){
 const k=key();
 await health();
 const before=await inspect({requireLatest:true});
 check(before.version==='27f323f9-41aa-46de-b662-a0fadfae0e25','VERSION');
 const response=await raw(SCRIPT+'/content/v2');
 const worker=Buffer.from(await response.arrayBuffer());
 check(worker.length>0&&worker.includes(Buffer.from('629')),'WORKER_CONTENT');
 const detail=await api(SCRIPT+'/versions/'+before.version);
 check(detail.id===before.version,'VERSION');
 const sql=await exportD1();
 const after=await inspect({requireLatest:true});
 await health();
 check(same(before,after),'SETTINGS_CHANGED');
 const meta={...context,createdAt:new Date().toISOString(),workerBytes:worker.length,d1SqlBytes:sql.length,workerHash:sha(worker),sqlHash:sha(sql)};
 const payload=Buffer.from(JSON.stringify({meta,before,detail,contentType:response.headers.get('content-type'),worker:worker.toString('base64'),sql:sql.toString('base64')}));
 const encrypted=seal(payload,k);
 check(unseal(encrypted,k).equals(payload),'ROUNDTRIP');
 mkdirSync(dir,{mode:0o700});
 writeFileSync(file('629-production-backup.enc'),encrypted,{mode:0o600});
 writeFileSync(file('manifest.json'),JSON.stringify({...context,createdAt:meta.createdAt,encryptedSHA256:sha(encrypted)},null,2),{mode:0o600});
 console.log('629 health autoOrders false before and after. Active version, settings and cron unchanged.');
}
function restore(){
 const bytes=readFileSync(file('629-production-backup.enc'));
 const manifest=JSON.parse(readFileSync(file('manifest.json')));
 const {meta,before,detail,worker,sql}=JSON.parse(unseal(bytes,key()));
 check(same(manifest,{...context,createdAt:meta.createdAt,encryptedSHA256:sha(bytes)})&&Object.keys(context).every(k=>context[k]===meta[k]),'IDENTITY');
 const w=Buffer.from(worker,'base64'),s=Buffer.from(sql,'base64');
 check(w.length===meta.workerBytes&&sha(w)===meta.workerHash&&sha(s)===meta.sqlHash&&s.length===meta.d1SqlBytes&&detail.id===before.version,'CONTENT');
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF;');
 db.exec(s.toString('utf8'));
 check(db.prepare("SELECT count(*) AS n FROM alert_switches_629 WHERE account='ASSTRADES'").get().n===1,'SWITCH_ROW');
 check(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok','INTEGRITY');
 check(!db.prepare('PRAGMA foreign_key_check').get(),'FOREIGN_KEYS');
 const rows=db.prepare("SELECT b.mode,b.tf,n.automatic,n.telegram,n.mobile,m.payload FROM v10_background_settings b JOIN v12_notification_settings n USING(account) JOIN v15_monitor_settings m USING(account) WHERE b.account='ASSTRADES'").all();
 check(rows.length===1&&Object.keys(before.state).every(k=>before.state[k]===rows[0][k])&&sha(JSON.stringify(before.state))===before.settingsHash,'SETTINGS');
 console.log('629_OFFLINE_RESTORE_PASS',sha(bytes));
 }finally{db.close()}
}
try{
 check(env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&env.GITHUB_REF==='refs/heads/629-fresh-backup-20270102'&&env.GITHUB_RUN_ATTEMPT==='1'&&context.commit&&context.run,'ISOLATION');
 if(op==='capture'){await selftest();await capture()}
 else if(op==='restore'){check(!env.CLOUDFLARE_API_TOKEN,'OFFLINE');restore()}
 else throw Error('OP');
}catch(e){console.error(/^[A-Z_0-9]{1,70}$/.test(e.message)?e.message:'629_CHECK_FAILED');process.exitCode=1}
