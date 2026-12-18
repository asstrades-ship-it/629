import {execFileSync} from 'node:child_process';
// Linux only. Pass an isolated npm prefix with miniflare installed, never live credentials.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const {Miniflare}=createRequire(resolve(process.argv[2],'package.json'))('miniflare');
import {readFileSync as read} from 'node:fs';
import {createECDH,randomBytes,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {deliverySchema} from '../src/github/deliveryLedger.mjs';
const key=()=>{const k=createECDH('prime256v1');k.generateKeys();return k};
const vapid=key(),CONTROL_TOKEN=randomBytes(32).toString('hex');
const bindings={CONTROL_TOKEN,CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',TELEGRAM_BOT_TOKEN:'123:fixture',TELEGRAM_CHAT_ID:'42',VAPID_PUBLIC_KEY:vapid.getPublicKey('base64url'),VAPID_PRIVATE_KEY:Buffer.from(vapid.getPrivateKey().toString('hex').padStart(64,'0'),'hex').toString('base64url')};
const sub={endpoint:'https://fcm.googleapis.com/fake',keys:{auth:randomBytes(16).toString('base64url'),p256dh:key().getPublicKey('base64url')}};
const expected=process.env.SIGNAL?1:0;
let images=[],calls=[],frames=[],push=0;
const outboundService=async req=>{
 const u=new URL(req.url);
 if(u.hostname==='api.india.delta.exchange'){
 const tf=u.searchParams.get('resolution'),end=+u.searchParams.get('end'),step=parseInt(tf)*({m:60,h:3600,d:86400}[tf.at(-1)]);
 frames.push(tf);
 return Response.json({success:true,result:Array.from({length:500},(_,i)=>{
 if(process.env.SIGNAL){
 const sign=process.env.SIGNAL==='BUY'?1:-1;
 const close=90000+sign*((tf==='1d'?10000:tf==='5m'?0:-1000)+10*i-(i===498?80:0));
 return {time:end-(500-i)*step,open:close-sign,high:close+3,low:close-3,close,volume:100+i};
 }
 const open=1000+step+i,close=i===499?open-300:open+1;
 return {time:end-(500-i)*step,open,close,high:open+2,low:close-2,volume:100+i};
 })});
 }
 if(u.hostname==='fcm.googleapis.com'){push++;return new Response(null,{status:201})}
 assert.equal(u.hostname,'api.telegram.org');
 const method=u.pathname.split('/').at(-1);calls.push(method);
 if(method==='sendMessage')assert.ok((await req.json()).text.includes(process.env.SIGNAL));
 if(method==='sendPhoto'){
 const b=Buffer.from(await (await req.formData()).get('photo').arrayBuffer());
 images.push([b.readUInt32BE(16),b.readUInt32BE(20),createHash('sha256').update(b).digest('hex').slice(0,12)]);
 }
 return Response.json({ok:true,result:{username:'ASSTRADESBot',message_id:1,chat:{id:42},photo:[{file_id:'fixture',width:1,height:1}]}});
};
const mf=new Miniflare({host:'127.0.0.1',modules:true,script:read('src/worker/production-entry.mjs','utf8'),compatibilityDate:'2026-07-30',bindings,d1Databases:['CONTROL_DB'],outboundService});
try{
 const db=await mf.getD1Database('CONTROL_DB');
 const files=['src/github/background-schema','src/github/snapshot-schema','src/github/push-subscription-schema','migrations/0012_notification_settings','migrations/0015_monitor','migrations/0016_telegram_outbox'];
 for(const sql of [...files.map(f=>read(f+'.sql','utf8')),deliverySchema])for(const stmt of sql.split(';'))if(stmt.trim())await db.prepare(stmt).run();
 await db.prepare("UPDATE v10_background_settings SET mode='CLOUD_ACTIVE',tf='5m'").run();
 await db.prepare("UPDATE v12_notification_settings SET automatic=1,telegram=1,mobile=1").run();
 await db.prepare("INSERT INTO v10_push_subscription VALUES('ASSTRADES',?,1,0)").bind(JSON.stringify(sub)).run();
 for(let i=0;i<6;i++)await db.prepare("INSERT INTO v16_telegram_outbox(account,id,tf,created,due,part,state,payload) VALUES('ASSTRADES',?,'5m',0,0,?,'UNCERTAIN','')").bind('fixture'+i,[0,0,0,0,1,2][i]).run();
 const get=path=>mf.dispatchFetch('http://localhost'+path,{headers:{Authorization:'Bearer '+CONTROL_TOKEN}});
 const diag=await (await get('/background/push-subscription?check=crypto')).json();
 console.log('crypto',diag.ok,diag.error,'outbound',calls.length+push+frames.length);
 assert.deepEqual(diag,{ok:true,crypto:true,transportTested:false});assert.equal(calls.length+push+frames.length,0);
 const health=await (await get('/health')).json();
 assert.equal(health.scanner,'CLOUD_ACTIVE');assert.equal(health.autoOrders,false);
 const hz=Number(execFileSync('getconf',['CLK_TCK']));
 const child=execFileSync('pgrep',['-P',String(process.pid),'workerd'],{encoding:'utf8'}).trim().split(/\s+/)[0];
 const cpu=()=>{const stat=read('/proc/'+child+'/stat','utf8').split(' ');return (+stat[13]+ +stat[14])*1000/hz};
 const worker=await mf.getWorker();
 for(let i=0;i<Number(process.env.RUNS||4);i++){
 for(const table of ['v10_background_claims','v10_latest_snapshot','v10_delivery_ledger','v10_background_events','v16_telegram_outbox'])await db.prepare('DELETE FROM '+table+(table.startsWith('v16')?" WHERE state<>'UNCERTAIN'":"")).run();
 images=[];calls=[];frames=[];push=0;
 const start=cpu(); const r=await worker.scheduled({cron:'2-59/5 * * * *'});
 console.log('scheduled',i,r.outcome,cpu()-start,images,frames.length,push,calls);
 assert.equal(images.length,expected);assert.equal(new Set(frames).size,10);
 assert.equal(push,expected);
 assert.equal(calls.filter(c=>c==='sendMessage').length,process.env.SIGNAL?1:0);
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM v10_delivery_ledger WHERE channel='push' AND state='SENT'").first()).n,expected);
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM v16_telegram_outbox WHERE state='UNCERTAIN' AND attempts=0").first()).n,6);
 await worker.scheduled({cron:'2-59/5 * * * *'});assert.equal(images.length,expected);assert.equal(push,expected);
 }
}finally{await mf.dispose()}
