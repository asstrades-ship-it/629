import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './production-entry.mjs';
import {deliverySchema} from '../github/deliveryLedger.mjs';
import {monitorSettings,telegramMonitor} from '../github/telegramMonitor.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';

function database(){
 const db=new DatabaseSync(':memory:');
 for(const name of ['background','snapshot'])db.exec(readFileSync(new URL('../github/'+name+'-schema.sql',import.meta.url),'utf8'));
 db.exec(deliverySchema);
 db.exec(`UPDATE v10_background_settings SET mode='CLOUD_ACTIVE';
 CREATE TABLE v12_notification_settings(account TEXT PRIMARY KEY,automatic INTEGER DEFAULT 0,mobile INTEGER DEFAULT 0,telegram INTEGER);
 INSERT INTO v12_notification_settings VALUES('ASSTRADES',1,0,1);`);
 return {db,batch(statements){
  db.exec('BEGIN');
  try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}
  catch(e){db.exec('ROLLBACK');throw e;}
 },prepare(sql){
  const stmt=db.prepare(sql);
  let args=[];
  return {bind(...a){args=a;return this},first(){return stmt.get(...args)},run(){return {success:true,meta:stmt.run(...args)}}};
 }};
}

test('scheduled Worker publishes once, authenticates bot and uploads distinct candle PNGs',async t=>{
 const CONTROL_DB=database();
 const env={CONTROL_DB,CONTROL_TOKEN:'x'.repeat(32),CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',TELEGRAM_BOT_TOKEN:' 123:fixture ',TELEGRAM_CHAT_ID:'42'};
 const photos=[],messages=[],calls=[];
 t.mock.method(globalThis,'fetch',async (url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'){
   const frame=u.searchParams.get('resolution'),end=Number(u.searchParams.get('end')),step=RESOLUTION_MS[frame]/1000;
   const result=Array.from({length:500},(_,i)=>{
    const open=1000+step+i,close=i===499?open-300:open+1;
    return {time:end-(500-i)*step,open,close,high:open+2,low:close-2,volume:100+i};
   });
   return Response.json({success:true,result});
  }
  assert.equal(u.hostname,'api.telegram.org');
  assert.ok(u.pathname.startsWith('/bot123%3Afixture/'));
  assert.equal(opts.redirect,'manual');
  const method=u.pathname.split('/').at(-1);
  calls.push(method);
  if(method==='sendMessage')messages.push(JSON.parse(opts.body).text);
  if(method==='sendPhoto'){
   const form=await new Request(url,opts).formData();
   photos.push([form.get('caption'),Buffer.from(await form.get('photo').arrayBuffer())]);
  }
  return Response.json({ok:true,result:{username:'ASSTRADESBot'}});
 });
 const result=await worker.scheduled({},env);
 assert.equal(result.published,true);
 assert.equal(result.delivery.sent,true);
 assert.equal(calls[0],'getMe');
 assert.match(messages.join(' '),/Master MA/);
 assert.ok(messages.every(m=>m.length<=4096));
 assert.equal(photos.length,2);
 for(const [i,frame] of ['1m / 3m / 5m','15m / 30m / 1h'].entries()){
  assert.ok(photos[i][0].includes(frame+' •'));
  assert.equal(photos[i][1].readUInt32BE(20),1260);
  assert.match(messages.join(' '),/Volume .*\nATR14 .*\nSupport .*Resistance/);
  assert.equal(photos[i][1].subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 }
 assert.notDeepEqual(photos[0][1],photos[1][1]);
 assert.equal((await worker.scheduled({},env)).scanned,false);
 assert.equal(photos.length,2);
 assert.equal(CONTROL_DB.db.prepare('SELECT state FROM v10_delivery_ledger').get().state,'SENT');
 CONTROL_DB.db.close();
});

test('frozen choppy range breaks then retests, settings suppress charts and filter triggers',()=>{
 const nowMs=Date.UTC(2026,1,1);
 const rows=Array.from({length:240},(_,i)=>({ts:nowMs-(240-i)*300000,open:100,high:102,low:98,close:100+(i%2),volume:10}));
 Object.assign(rows.at(-2),{close:105,high:106});
 Object.assign(rows.at(-1),{open:105,low:102,high:107,close:106});
 const run=alerts=>telegramMonitor({histories:{'5m':rows},tf:'5m',nowMs,changes:[],settings:monitorSettings(JSON.stringify({frames:['5m'],charts:false,indicators:['EMA21C'],alerts}))});
 const report=run(['retest']);
 assert.match(report.text,/RETEST_BUY/);
 assert.equal(report.triggered,true);
 assert.equal(run(['break']).triggered,false);
 assert.deepEqual(report.charts,[]);
 assert.doesNotMatch(report.text,/WMA12C/);
 assert.throws(()=>monitorSettings('{"autoOrders":true}'));
});

import {completedIndicators,chartKey} from '../../../../v10-assets/dashboard.mjs';
import {createDeliverySenders} from '../github/deliverySenders.mjs';
import {readMonitor} from '../github/monitorStore.mjs';

test('authenticated preferences persist and preserve automatic and mobile controls',async()=>{
 const db=database();
 db.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
 const env={CONTROL_DB:db,CONTROL_TOKEN:'t'.repeat(40)};
 const call=(body,token=env.CONTROL_TOKEN)=>worker.fetch(new Request('https://example.com/background/monitor',{
  headers:{Authorization:'Bearer '+token},method:body?'POST':'GET',body:body&&JSON.stringify(body)
 }),env);
 assert.equal((await call(null,'bad')).status,401);
 const settings={summary:true,frames:['2h','4h'],indicators:['EMA21H'],widths:{EMA21H:6},strategies:['S02']};
 assert.equal((await call({settings,telegram:false})).status,200);
 const data=await (await call()).json();
 assert.equal(data.telegram,false);
 assert.deepEqual(data.settings,await readMonitor(env));
 assert.equal(data.settings.widths.EMA21H,6);
 assert.equal((await call({settings:{widths:{EMA21C:7}},telegram:true})).status,400);
 assert.deepEqual({...db.db.prepare('SELECT * FROM v12_notification_settings').get()},{account:'ASSTRADES',automatic:1,mobile:0,telegram:0});
 db.db.close();
});

test('dashboard and Telegram share all closed HLC values while ignoring an open price spike',()=>{
 const nowMs=Date.UTC(2026,11,15,12);
 const rows=Array.from({length:500},(_,i)=>({ts:nowMs-(500-i)*300000,open:100+i,close:101+i,low:98+i,high:102+i,volume:10+i}));
 const indicators=['VWAP_STANDARD',...['EMA21','EMA50','EMA200','WMA12','WMA144','VWAP'].flatMap(k=>['H','C','L'].map(s=>k+s))];
 const settings=monitorSettings(JSON.stringify({frames:['5m'],indicators,widths:{EMA21H:6},summary:true}));
 const report=telegramMonitor({histories:{'5m':rows},changes:[],nowMs,tf:'5m',settings});
 const chart=report.charts[0].panels[0];
 const browser=rows.map(c=>({t:c.ts,o:c.open,h:c.high,l:c.low,c:c.close,v:c.volume}));
 browser.push({t:nowMs,c:1e8});
 const main=completedIndicators(browser,300000,nowMs);
 for(const key of indicators){
  const values=main[chartKey(key)];
  assert.equal(values.at(-1),null);
  assert.deepEqual(chart.overlays[key].values,values.slice(-61,-1));
 }
 assert.equal(chart.atr,main.atr14.at(-2));
 assert.equal(chart.overlays.EMA21H.width,6);
 assert.equal(chart.overlays.EMA21C.width,3);
 assert.equal(report.charts[1].summary[0].tf,'5m');
 assert.ok(monitorSettings().indicators.every(k=>k.endsWith('C')||k==='VWAP_STANDARD'));
});

test('photo rejection retains text and attempts remaining panels',async()=>{
 const calls=[];
 const sender=createDeliverySenders({botToken:' 1:abc ',chatId:'42',charts:[{},{}],renderChart:async()=>new Uint8Array(8),
  fetchFn:async(url,opts)=>{
   assert.equal(opts.redirect,'manual');
   calls.push(url.split('/').pop());
   return Response.json({ok:calls.length!==3,result:{username:'ASSTRADESbot'}});
  }}).telegram;
 await sender({id:'ASSTRADES-V10:BTCUSD:test',channel:'telegram',messages:['RESEARCH TEST — NOT A LIVE SIGNAL']});
 assert.deepEqual(calls,['getMe','sendMessage','sendPhoto','sendPhoto']);
});

test('manual production test route requires credentials and uses encoded common transport',async t=>{
 const env={CONTROL_TOKEN:'t'.repeat(36),TELEGRAM_BOT_TOKEN:' 123:abc ',TELEGRAM_CHAT_ID:'fixture'};
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(options.redirect,'manual');
  assert.ok(url.startsWith('https://api.telegram.org/bot123%3Aabc/'));
  calls.push(url.split('/').pop());
  return Response.json({ok:true,result:{username:'ASSTRADESbot'}});
 });
 const call=token=>worker.fetch(new Request('https://example.com/background/telegram-test',{method:'POST',headers:{Authorization:'Bearer '+token}}),env);
 assert.equal((await call('bad')).status,401);
 assert.equal((await call(env.CONTROL_TOKEN)).status,200);
 assert.deepEqual(calls,['getMe','sendMessage']);
});

test('manual report verifies photo receipts and rejects incomplete responses',async t=>{
 const env={CONTROL_TOKEN:'t'.repeat(36),TELEGRAM_BOT_TOKEN:' 123:abc ',TELEGRAM_CHAT_ID:'fixture'};
 let confirmed=true;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'){
   const end=Number(u.searchParams.get('end'));
   return Response.json({success:true,result:Array.from({length:500},(_,i)=>({
    time:end-300*(500-i),open:1000+i,high:1002+i,close:1001+i,low:999+i,volume:40
   }))});
  }
  assert.equal(opts.redirect,'manual');
  const result=u.pathname.endsWith('sendPhoto')&&confirmed?
   {message_id:13,photo:[{file_id:'fixture',width:720,height:420}]}:{username:'ASSTRADESbot'};
  return Response.json({ok:true,result});
 });
 const call=()=>worker.fetch(new Request('https://example.com/background/telegram-report?mode=master&tf=5m',{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN}}),env);
 assert.deepEqual((await (await call()).json()).receipts,[13]);
 confirmed=false;
 assert.equal((await call()).status,503);
});

test('optional chart groups, all strategy settings and original indicator colors',()=>{
 const nowMs=Date.UTC(2026,11,15,12);
 const settings=monitorSettings(JSON.stringify({frames:['2h','4h'],summary:true,strategies:Array.from({length:26},(_,i)=>'S'+String(i+1).padStart(2,'0'))}));
 const histories=Object.fromEntries(settings.frames.map(tf=>[tf,Array.from({length:500},(_,i)=>({
  ts:nowMs-(500-i)*RESOLUTION_MS[tf],open:1000+i,high:1002+i,low:999+i,close:1001+i,volume:10
 }))]));
 const {charts}=telegramMonitor({histories,changes:[],tf:'5m',nowMs,settings});
 assert.deepEqual(charts[0].panels.map(p=>p.tf),['2h','4h']);
 assert.equal(charts[1].summary.length,2);
 assert.deepEqual(Object.values(charts[0].panels[0].overlays).map(v=>v.color),['#000000','#00FFFF','#00FF00','#006400','#FF00FF','#6A6AFF']);
});

test('published dashboard calculation modules match the Worker source',()=>{
 for(const path of ['engine/indicators.mjs','engine/hlc.mjs','core/istTime.mjs','core/constants.mjs']){
  const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  assert.equal(readFileSync(new URL('../../../../v10-assets/'+path,import.meta.url),'utf8'),source);
 }
});
