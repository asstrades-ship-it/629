import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import production from './production-entry.mjs';
import modular from './modular-entry.mjs';
const isProduction=process.env.TEST_MODULAR!=='1';
const worker=isProduction?production:modular;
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

for(const side of (isProduction?['BUY','SELL']:['SELL']))for(const pages of [[1,2,3]])
test('scheduled Worker publishes '+side+' once, authenticates bot and uploads only enabled PNGs ('+pages.join(', ')+')',async t=>{
 const CONTROL_DB=database();
 // Pin the clock so the second idempotency check cannot cross a five-minute candle boundary.
 t.mock.method(Date,'now',()=>Date.UTC(2026,11,22,16,50,30));
 const env={CONTROL_DB,CONTROL_TOKEN:'x'.repeat(32),CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',TELEGRAM_BOT_TOKEN:' 123:fixture ',TELEGRAM_CHAT_ID:'42',ASSTRADES_ALERT_SETTINGS:JSON.stringify({alertControlsVersion:1,markets:['BTCUSD']})};
 if(isProduction){
  CONTROL_DB.db.exec("UPDATE v10_background_settings SET tf='5m'");
  CONTROL_DB.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
  CONTROL_DB.db.prepare("INSERT INTO v15_monitor_settings VALUES('ASSTRADES',?)").run(JSON.stringify({alertControlsVersion:1,markets:['BTCUSD'],charts:pages.includes(1),hdChart:pages.includes(2),darkChart:pages.includes(3),telegramText:true}));
 }
 else{
  CONTROL_DB.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
  CONTROL_DB.db.prepare("INSERT INTO v15_monitor_settings VALUES('ASSTRADES',?)").run(JSON.stringify({alertControlsVersion:1,markets:['BTCUSD'],every5mStatus:true,charts:true,hdChart:true,darkChart:true,telegramText:true}));
 }
 if(pages.length===3){
  CONTROL_DB.db.exec(readFileSync(new URL('../../migrations/0016_telegram_outbox.sql',import.meta.url),'utf8'));
 }
 const photos=[],messages=[],calls=[];
 let photoReject=isProduction&&side==='SELL'&&pages.length===1;
 const testPhotoRetry=photoReject;
 t.mock.method(globalThis,'fetch',async (url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'&&u.pathname.startsWith('/v2/products/'))assert.fail('Alert path requested product metadata');
  if(u.hostname==='api.india.delta.exchange'){
   const frame=u.searchParams.get('resolution'),end=Number(u.searchParams.get('end')),step=RESOLUTION_MS[frame]/1000;
   const result=Array.from({length:500},(_,i)=>{
    if(isProduction){
     const direction=side==='BUY'?1:-1;
     const close=90000+direction*((frame==='1d'?10000:frame==='5m'?0:-1000)+10*i-(i===498?80:0));
     return {time:end-(500-i)*step,open:close+1,high:close+3,low:close-3,close,volume:100+i};
    }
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
   if(photoReject){photoReject=false;return Response.json({ok:false,error_code:429,parameters:{retry_after:1}},{status:429});}
   const form=await new Request(url,opts).formData();
   photos.push([form.get('caption'),Buffer.from(await form.get('photo').arrayBuffer())]);
  }
  return Response.json({ok:true,result:{username:'ASSTRADESBot',message_id:1,photo:[{file_id:'fixture',width:1,height:1}]}});
 });
 const result=await worker.scheduled({},env);
 assert.equal(result.published,true);
 assert.equal(result.delivery.sent,true);
 assert.equal(calls[0],'getMe');
 assert.equal(messages.length,isProduction?1:(result.monitor.decision.action==='WAIT'?0:1));
 assert.ok(messages.every(m=>m.length<=4096));
 if(isProduction){
   const expectedCalls=['getMe','sendMessage',...(testPhotoRetry?['sendPhoto']:[]),...pages.map(()=>'sendPhoto')];
   const mainClose=result.monitor.decision.plan.closed;
   const separate=result.monitor.eventReports??[];
   assert.ok(separate.every(r=>r.frame!=='5m'||r.eventClose!==mainClose));
   assert.deepEqual(calls,expectedCalls);
   assert.equal(photos.length,pages.length);
   assert.ok(messages[0].startsWith('SIGNAL ALERT — FRESH '+side+' — AUTO ORDERS OFF'));
   assert.match(messages[0],new RegExp('FRESH '+side+' — (?:RETEST )?ENTRY CONFIRMED'));
   assert.match(messages[0],/ALL TIMEFRAMES — STATUS ONLY/);
   assert.ok(result.delivery.results.some(r=>r.status==='SENT'&&r.telegramParts?.text.every(p=>p.status==='SENT')&&r.telegramParts?.images.length===pages.length&&r.telegramParts.images.every(p=>p.status==='SENT')));
  assert.deepEqual(result.monitor.charts.map(c=>c.pageNumber),pages);
  for(const [i,[caption,png]] of photos.slice(0,pages.length).entries()){
   const page=pages[i],chart=result.monitor.charts[i];
   assert.match(caption,new RegExp('FRESH '+side));
   assert.match(caption,/BTCUSD/);
   assert.ok(caption.includes('Image '+page));
   assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   assert.ok(png.length<10_000_000);
   const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
   if(page===1){
    assert.deepEqual([width,height],[2160,4050]);
    assert.deepEqual(chart.panels.map(p=>p.tf),['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']);
     const panel=chart.panels.find(p=>p.tf==='5m');
     assert.ok(panel&&!panel.missing);
     assert.equal(panel.close,panel.candles.at(-1).close);
     assert.equal(panel.closedAt,panel.candles.at(-1).ts+RESOLUTION_MS['5m']);
     assert.equal(panel.closedAt,result.monitor.decision.plan.closed);

     for(const p of chart.panels.filter(p=>!p.missing)){
      assert.equal(p.close,p.candles.at(-1).close);
      assert.equal(p.closedAt,p.candles.at(-1).ts+RESOLUTION_MS[p.tf]);
      assert.ok(p.closedAt<=Date.now());
     }

     assert.match(caption,/629 BTCUSD \| .* IST/);
     assert.doesNotMatch(caption,/5m \u2022 .* IST \u2022 \d+\.\d{2}/);
   }else if(page===2){
    assert.deepEqual([width,height],[2160,4050]);
    assert.deepEqual(chart.panels.map(p=>p.tf),['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']);
    assert.match(caption,/Image 2/);
   }else{
    assert.equal(width,1440);
    assert.ok(height>1760);
    assert.equal(chart.summary.length,10);
   }
  }
 }else{
  assert.equal(photos.length,3);
  assert.deepEqual(result.monitor.charts.map(c=>c.pageNumber),[1,2,3]);
  const sizes=photos.map(([,png])=>[png.readUInt32BE(16),png.readUInt32BE(20)]);
  assert.deepEqual(sizes[0],[2160,4050]);
  assert.deepEqual(sizes[1],[2160,4050]);
  assert.equal(sizes[2][0],1440);
  assert.ok(sizes[2][1]>1760);
  assert.ok(photos.every(([,png])=>png.length<10_000_000&&png.subarray(0,8).toString('hex')==='89504e470d0a1a0a'));
  assert.ok(photos.every(([caption])=>caption.includes('BTCUSD')));
  assert.deepEqual(result.monitor.charts[1].panels.map(p=>p.tf),['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']);
  assert.deepEqual(Object.keys(result.monitor.charts[1].panels[2].overlays),['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC']);
  assert.equal(result.monitor.charts[2].summary.length,10);
  assert.match(result.monitor.text,/OHLC .*INDICATORS: .*WMA12H.*NEAREST SUPPORTS .*NEAREST RESISTANCES .*CROSSOVERS .*BREAKOUT .*BREAKDOWN .*RETEST/s);
  assert.match(result.monitor.text,/IST/);
 }
 const beforeRepeat={photos:photos.length,messages:messages.length,calls:calls.length};
 assert.equal((await worker.scheduled({},env)).scanned,false);
 assert.deepEqual({photos:photos.length,messages:messages.length,calls:calls.length},beforeRepeat);
 assert.equal(photos.length,pages.length);
 if(isProduction){
  assert.ok(CONTROL_DB.db.prepare('SELECT state FROM v10_delivery_ledger').all().every(r=>r.state==='SENT'));
  if(pages.length===3)assert.equal(CONTROL_DB.db.prepare('SELECT COUNT(*) n FROM v16_telegram_outbox').get().n,0);
 }else if(pages.length===3){
  const outbox=CONTROL_DB.db.prepare('SELECT state,part FROM v16_telegram_outbox').get();
  assert.equal(outbox.state,'DONE');
  assert.equal(outbox.part,4);
 }else assert.equal(CONTROL_DB.db.prepare('SELECT state FROM v10_delivery_ledger').get().state,'SENT');
 CONTROL_DB.db.close();
});

test('frozen choppy range breaks then retests, settings suppress charts and filter triggers',()=>{
 const nowMs=Date.UTC(2026,1,1);
 const rows=Array.from({length:240},(_,i)=>({ts:nowMs-(240-i)*300000,open:100,high:102,low:98,close:100+(i%2),volume:10}));
 Object.assign(rows.at(-2),{close:105,high:106});
 Object.assign(rows.at(-1),{open:105,low:102,high:107,close:106});
 const run=alerts=>telegramMonitor({histories:{'5m':rows},tf:'5m',nowMs,changes:[],settings:monitorSettings(JSON.stringify({frames:['5m'],charts:false,hdChart:false,darkChart:false,telegramText:false,indicators:['EMA21C'],alerts}))});
 const report=run(['retest']);
 assert.match(report.text,/RETEST_BUY/);
 assert.equal(report.triggered,true);
 assert.deepEqual(report.charts,[]);
 assert.throws(()=>monitorSettings('{"autoOrders":true}'));
});

import {completedIndicators,chartKey} from '../../../../v10-assets/dashboard.mjs';
import {createDeliverySenders} from '../github/deliverySenders.mjs';
import {readMonitor} from '../github/monitorStore.mjs';

test('fresh bulk06 fallback matches approved visibility and image defaults',()=>{
 const db=database();
 for(const file of ['0015_monitor','0017_bulk06_monitor_defaults']){
  db.db.exec(readFileSync(new URL('../../migrations/'+file+'.sql',import.meta.url),'utf8'));
  if(file==='0015_monitor')db.db.exec("INSERT INTO v15_monitor_settings VALUES('ASSTRADES','{}')");
 }
 const saved=JSON.parse(db.db.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").get().payload);
 const defaults=monitorSettings();
 for(const key of ['indicators','markets','charts','hdChart','darkChart','summary','every5mStatus','levels'])
  assert.deepEqual(saved[key],defaults[key],key);
});

test('bulk06 migration changes monitor defaults while preserving execution and notification controls',()=>{
 const db=database();
 db.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
 db.db.prepare("INSERT INTO v15_monitor_settings VALUES('ASSTRADES',?)").run(JSON.stringify({
  markets:['ETHUSD'],indicators:['EMA21C'],strategies:['S02'],rr:5,images:['EMA21C']
 }));
 db.db.exec(readFileSync(new URL('../../migrations/0017_bulk06_monitor_defaults.sql',import.meta.url),'utf8'));
 const settings=JSON.parse(db.db.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").get().payload);
 assert.deepEqual(settings.markets,['ETHUSD'],'Explicit saved market selection must survive default migration.');
 assert.deepEqual(settings.indicators,['EMA21C'],'Saved indicator ON/OFF selection must survive default migration.');
 assert.deepEqual(settings.strategies,['S02'],'Saved strategy selection must survive default migration.');
 assert.deepEqual(settings.images,['EMA21C'],'Saved image selection must survive default migration.');
 assert.equal(settings.signalTf,'5m');
 assert.equal(settings.rr,5);
 assert.deepEqual(settings.images,['EMA21C']);
 assert.equal(settings.breakoutEntry,true);
 assert.equal(settings.retestEntry,true);
 assert.equal(settings.buyEntry,true);
 assert.equal(settings.sellEntry,true);
 assert.equal(settings.every5mStatus,false);
 assert.equal(settings.hdChart,false);
 assert.equal(settings.darkChart,false);
 assert.equal(settings.telegramText,true);
 assert.equal(db.db.prepare('SELECT tf FROM v10_background_settings').get().tf,'5m');
 assert.equal(db.db.prepare('SELECT mode FROM v10_background_settings').get().mode,'CLOUD_ACTIVE');
 assert.deepEqual({...db.db.prepare('SELECT * FROM v12_notification_settings').get()},{account:'ASSTRADES',automatic:1,mobile:0,telegram:1});
 db.db.close();
});

test('authenticated preferences persist and preserve automatic and mobile controls',async()=>{
 const db=database();
 db.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
 const env={CONTROL_DB:db,CONTROL_TOKEN:'t'.repeat(40)};
 const call=(body,token=env.CONTROL_TOKEN)=>worker.fetch(new Request('https://example.com/background/monitor',{
  headers:{Authorization:'Bearer '+token},method:body?'POST':'GET',body:body&&JSON.stringify(body)
 }),env);
 assert.equal((await call(null,'bad')).status,401);
 const settings={summary:true,frames:['2h','4h'],indicators:['EMA21H'],colors:{EMA21H:'#4622FF'},styles:{EMA21H:'dashed'},widths:{EMA21H:5},strategies:['S02'],hdChart:false,darkChart:true,telegramText:false};
 assert.equal((await call({settings,telegram:false})).status,200);
 const data=await (await call()).json();
 assert.equal(data.telegram,false);
 assert.equal((await call({settings,telegram:false,interval:'1m'})).status,400);
 const saved=await (await call({settings,telegram:false,interval:'5m'})).json();
 assert.equal(saved.interval,'5m');
 assert.equal(db.db.prepare('SELECT mode FROM v10_background_settings').get().mode,'CLOUD_ACTIVE');
 const persisted=JSON.parse(db.db.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").get().payload);
 assert.equal(persisted.alertControlsVersion,1);
 const {alertControlsVersion,...persistedPreferences}=persisted;
 assert.deepEqual(data.settings,persistedPreferences);
 if(!isProduction)assert.deepEqual(data.settings,await readMonitor(env));
 assert.equal(data.settings.widths.EMA21H,5);
 assert.deepEqual(data.settings.styles,settings.styles);
 assert.deepEqual(data.settings.colors,settings.colors);
 assert.equal(persisted.hdChart,false);
 assert.equal(persisted.darkChart,true);
 assert.equal(persisted.telegramText,false);
 assert.equal((await call({settings:{widths:{EMA21C:7}},telegram:true})).status,400);
 assert.deepEqual({...db.db.prepare('SELECT * FROM v12_notification_settings').get()},{account:'ASSTRADES',automatic:1,mobile:0,telegram:0});
 db.db.close();
});

test('HD dashboard and Telegram share the exact closed-candle indicator values',()=>{
 const nowMs=Date.UTC(2026,11,15,12);
 const rows=Array.from({length:500},(_,i)=>({ts:nowMs-(500-i)*300000,open:100+i,close:101+i,low:98+i,high:102+i,volume:10+i}));
 const indicators=['WMA12H','WMA12C','WMA12L','WMA144H','WMA144C','WMA144L','EMA21C','EMA50H','EMA50C','EMA50L','EMA200H','EMA200C','EMA200L','VWAPC'];
 const settings=monitorSettings(JSON.stringify({frames:['5m'],indicators,widths:{EMA21C:5},hdChart:true}));
 const report=telegramMonitor({histories:{'5m':rows},changes:[],nowMs,tf:'5m',settings});
 const chart=report.charts.find(c=>c.pageNumber===2).panels.find(p=>p.tf==='5m');
 const browser=rows.map(c=>({t:c.ts,o:c.open,h:c.high,l:c.low,c:c.close,v:c.volume}));
 browser.push({t:nowMs,c:1e8});
 const main=completedIndicators(browser,300000,nowMs);
 for(const key of indicators){
  const values=main[chartKey(key)];
  assert.equal(values.at(-1),null);
  assert.deepEqual(chart.overlays[key].values,values.slice(-61,-1));
 }
 assert.equal(chart.overlays.EMA21C.width,5);
 assert.equal(chart.overlays.EMA21H,undefined);
 assert.deepEqual(monitorSettings().indicators,['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC']);
});

test('photo rejection retains text and attempts remaining panels',async()=>{
 const calls=[];
 const sender=createDeliverySenders({botToken:' 1:abc ',chatId:'42',charts:[{},{}],renderChart:async()=>new Uint8Array(8),
  fetchFn:async(url,opts)=>{
   assert.equal(opts.redirect,'manual');
   calls.push(url.split('/').pop());
   return Response.json({ok:calls.length!==3,result:{username:'ASSTRADESbot',message_id:1}});
  }}).telegram;
 await assert.rejects(sender({id:'ASSTRADES-V10:BTCUSD:test',channel:'telegram',messages:['RESEARCH TEST — NOT A LIVE SIGNAL']}),/PHOTO_FAILED/);
 assert.deepEqual(calls,['getMe','sendMessage','sendPhoto','sendPhoto']);
});

test('manual production test route requires credentials and uses encoded common transport',async t=>{
 const env={CONTROL_TOKEN:'t'.repeat(36),TELEGRAM_BOT_TOKEN:' 123:abc ',TELEGRAM_CHAT_ID:'fixture',ASSTRADES_ALERT_SETTINGS:JSON.stringify({alertControlsVersion:1,markets:['BTCUSD']})};
 const calls=[];
 if(isProduction){
  env.CONTROL_DB=database();
  t.after(()=>env.CONTROL_DB.db.close());
 }
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'&&u.pathname.startsWith('/v2/products/'))assert.fail('Alert path requested product metadata');
  if(u.hostname==='api.india.delta.exchange'){
   const end=Number(u.searchParams.get('end')),step=RESOLUTION_MS[u.searchParams.get('resolution')]/1000;
   return Response.json({success:true,result:Array.from({length:500},(_,i)=>({
    time:end-(500-i)*step,open:100,high:101,low:99,close:100,volume:5}))});
  }
  assert.equal(options.redirect,'manual');
  assert.ok(url.startsWith('https://api.telegram.org/bot123%3Aabc/'));
  calls.push(url.split('/').pop());
  return Response.json({ok:true,result:{username:'ASSTRADESbot',message_id:calls.length,photo:[{file_id:'fixture',width:1440,height:1760}]}});
 });
 const call=token=>worker.fetch(new Request('https://example.com/background/telegram-test',{method:'POST',headers:{Authorization:'Bearer '+token}}),env);
 assert.equal((await call('bad')).status,401);
 const response=await call(env.CONTROL_TOKEN);
 assert.equal(response.status,200,await response.text());
 assert.deepEqual(calls,['getMe','sendMessage']);
 if(isProduction)assert.equal(env.CONTROL_DB.db.prepare('SELECT COUNT(*) n FROM v10_latest_snapshot').get().n,0);
});

for(const market of ['BTCUSD','ETHUSD'])
test('manual report verifies photo receipts and rejects incomplete responses '+market,async t=>{
 const env={CONTROL_TOKEN:'t'.repeat(36),TELEGRAM_BOT_TOKEN:' 123:abc ',TELEGRAM_CHAT_ID:'fixture'};
 let confirmed=true;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'&&u.pathname.startsWith('/v2/products/'))assert.fail('Alert path requested product metadata');
  if(u.hostname==='api.india.delta.exchange'){
   assert.equal(u.searchParams.get('symbol'),market);
   const end=Number(u.searchParams.get('end'));
   return Response.json({success:true,result:Array.from({length:500},(_,i)=>({
    time:end-300*(500-i),open:1000+i,high:1002+i,close:1001+i,low:999+i,volume:40
   }))});
  }
  assert.equal(opts.redirect,'manual');
  if(u.pathname.endsWith('sendPhoto'))assert.match(opts.body.get('caption'),new RegExp(market));
  if(u.pathname.endsWith('sendMessage'))assert.match(JSON.parse(opts.body).text,new RegExp(market));
  const result=u.pathname.endsWith('sendPhoto')&&confirmed?
   {message_id:13,photo:[{file_id:'fixture',width:720,height:420}]}:{username:'ASSTRADESbot',message_id:1};
  return Response.json({ok:true,result});
 });
 const call=()=>worker.fetch(new Request('https://example.com/background/telegram-report?mode=master&tf=5m'+(market==='ETHUSD'?'&market=ETHUSD':''),{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN}}),env);
 assert.deepEqual((await (await call()).json()).receipts,[13]);
 confirmed=false;
 assert.equal((await call()).status,503);
});

test('HD chart always has ten timeframes and exactly fourteen default indicator overlays',()=>{
 const nowMs=Date.UTC(2026,11,15,12);
 const settings=monitorSettings(JSON.stringify({frames:['2h','4h'],charts:false,hdChart:true,strategies:Array.from({length:26},(_,i)=>'S'+String(i+1).padStart(2,'0'))}));
 const histories=Object.fromEntries(settings.frames.map(tf=>[tf,Array.from({length:500},(_,i)=>({
  ts:nowMs-(500-i)*RESOLUTION_MS[tf],open:1000+i,high:1002+i,low:999+i,close:1001+i,volume:10
 }))]));
 const {charts}=telegramMonitor({histories,changes:[],tf:'5m',nowMs,settings});
 assert.equal(charts.length,1);
 assert.deepEqual(charts[0].panels.map(p=>p.tf),['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']);
 assert.deepEqual(Object.keys(charts[0].panels[6].overlays),['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC']);
 assert.deepEqual(Object.values(charts[0].panels[6].overlays).map(v=>v.color),['#000000','#000000','#000000','#00FF00','#008000','#008000','#008000','#00FFFF','#00FFFF','#00FFFF','#FF00FF','#FF00FF','#FF00FF','#6A6AFF']);
});

test('published dashboard calculation modules match the Worker source',()=>{
 for(const path of ['engine/indicators.mjs','engine/hlc.mjs','core/istTime.mjs','core/constants.mjs']){
  const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  assert.equal(readFileSync(new URL('../../../../v10-assets/'+path,import.meta.url),'utf8'),source);
 }
});

import {snapshotApi} from '../github/snapshotApi.mjs';

test('offset cron recovers intermediate closes across partial and failed scans without resending',async t=>{
 const CONTROL_DB=database();
 CONTROL_DB.db.exec("UPDATE v10_background_settings SET tf='5m'");
 const env={CONTROL_DB,CONTROL_TOKEN:'a'.repeat(36),CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',
  TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_CHAT_ID:'42',ASSTRADES_ALERT_SETTINGS:JSON.stringify({
   alertControlsVersion:1,markets:['BTCUSD'],frames:['1m','3m'],alertFrames:['1m','3m'],alerts:[],strategies:['S10'],hdChart:false,darkChart:false,telegramText:false,details:false
  })};
 const start=Date.UTC(2026,11,15,18,27);
 const minute=60000;
 let now=start,missing='',messages=[];
 t.mock.method(Date,'now',()=>now);
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'&&u.pathname.startsWith('/v2/products/'))assert.fail('Alert path requested product metadata');
  if(u.hostname==='api.telegram.org'){
   if(u.pathname.endsWith('/sendMessage'))messages.push(JSON.parse(opts.body).text);
   return Response.json({ok:true,result:{username:'ASSTRADESbot',message_id:1}});
  }
  const frame=u.searchParams.get('resolution'),step=RESOLUTION_MS[frame];
  if(frame===missing)return new Response(null,{status:503});
  const end=Math.floor(now/step)*step;
  const result=Array.from({length:501},(_,i)=>{
   const ts=end-(500-i)*step;
   const spike=ts+step===start+3*minute||ts+step===start+12*minute||ts===end;
   return {time:ts/1000,open:100,high:spike?112:102,low:98,close:spike?110:100,volume:12};
  });
  return Response.json({success:true,result});
 });
 const run=()=>worker.scheduled({},env);
 const first=await run();
 assert.equal(first.published,true);
 assert.equal(messages.length,0,JSON.stringify(messages));
 now+=5*minute;
 missing='3m';
 const partial=await run();
 assert.equal(partial.snapshot.fastCloses['3m'],start);
 assert.equal(partial.snapshot.fastCloses['1m'],now);
 assert.match(partial.monitor.fastSummary,/1m 2026-12-16 00:00:00 IST/);
 assert.equal(messages.length,0,JSON.stringify(messages));
 assert.match(partial.monitor.text,/1m 2026-12-16 00:00:00 IST • S10 CLOSE_BROKE_PREV_HIGH/);
 assert.doesNotMatch(partial.monitor.text,/3m .*S10/);
 const stale=new Request('https://example.com/background/snapshot',{method:'POST',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN},body:JSON.stringify({...partial.snapshot,generatedAt:now+1})});
 now+=1000;
 assert.equal((await snapshotApi(stale,env,'CLOUD',start)).status,409);
 now=start+10*minute;
 missing='5m';
 assert.equal((await run()).scanned,false);
 now=start+15*minute;
 missing='';
 const recovered=await run();
 assert.equal(recovered.published,true);
 assert.equal(messages.length,0);
 assert.match(recovered.monitor.text,/3m 2026-12-16 00:00:00 IST • S10/);
 assert.doesNotMatch(recovered.monitor.text,/1m 2026-12-16 00:00:00 IST • S10/);
 assert.equal((partial.monitor.text+recovered.monitor.text).match(/S10 CLOSE_BROKE_PREV_HIGH/g).length,4);
 assert.equal((await run()).scanned,false);
 now+=5*minute;
 assert.equal((await run()).delivery.sent,false);
 assert.equal(messages.length,0);
 CONTROL_DB.db.close();
});

test('intermediate status and MA crossings match independent completed-prefix scans',async()=>{
 const {timeframeStatus,statusTransition}=await import('../engine/mtfStatus.mjs');
 const {maCrossovers}=await import('../engine/mtfCrossovers.mjs');
 const nowMs=Date.UTC(2026,11,15,12);
 const rows=Array.from({length:300},(_,i)=>{
  const close=i<296?1000+i:800;
  return {ts:nowMs-(300-i)*60000,open:close,high:close+1,low:close-1,close,volume:50};
 });
 const settings=monitorSettings(JSON.stringify({frames:['1m'],alerts:['status','cross']}));
 const args={histories:{'1m':rows},nowMs,tf:'5m',changes:[],settings};
 const result=telegramMonitor({...args,lastCloses:{'1m':nowMs-300000}});
 const expected=[];
 for(let n=296;n<=300;n++){
  const slice=rows.slice(0,n),time=slice.at(-1).ts+60000;
  const current=timeframeStatus(slice,'1m',time);
  const previous=timeframeStatus(slice.slice(0,-1),'1m',time-60000);
  expected.push(...[statusTransition('BTCUSD',previous,current),...maCrossovers('BTCUSD','1m',slice,time)].filter(Boolean));
 }
 assert.ok(expected.some(e=>e.pair)&&expected.some(e=>e.previousStatus));
 assert.equal(result.text.split('\n').filter(line=>line.startsWith('1m 2026')).length,expected.length);
 assert.equal(telegramMonitor({...args,lastCloses:result.fastCloses}).triggered,false);
});

test('HD panels and dark summary outputs can be disabled independently',()=>{
 const nowMs=Date.UTC(2026,11,15,12);
 const histories=Object.fromEntries(['5m','2h','4h'].map(tf=>[tf,Array.from({length:220},(_,i)=>({
  ts:nowMs-(220-i)*RESOLUTION_MS[tf],open:100,high:102,low:98,close:101,volume:10
 }))]));
 const charts=input=>telegramMonitor({histories,nowMs,tf:'5m',settings:monitorSettings(JSON.stringify(input)),changes:[]}).charts;
 assert.equal(charts({frames:['5m'],charts:false,hdChart:false,darkChart:false}).length,0);
 assert.deepEqual(charts({frames:['5m'],charts:true,hdChart:false,darkChart:false}).map(c=>c.pageNumber),[1]);
 assert.deepEqual(charts({frames:['5m','2h','4h'],charts:false,hdChart:true,darkChart:false})[0].panels.map(p=>p.tf),['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']);
});

import {drain,enqueue} from '../github/telegramOutbox.mjs';
import {reportParts} from '../github/reportPlan.mjs';
function outboxFixture(){
 const db=database(),now=Date.now();
 db.db.exec("UPDATE v10_background_settings SET tf='15m'");
 db.db.exec(readFileSync(new URL('../../migrations/0016_telegram_outbox.sql',import.meta.url),'utf8'));
 const tf='15m',candleTs=Math.floor(now/900000)*900000-900000;
 db.db.prepare("INSERT INTO v10_latest_snapshot VALUES('ASSTRADES','BTCUSD','15m',?,?,?)").run(candleTs,now,'{}');
 const add=job=>enqueue(db,{market:'BTCUSD',tf,candleTs,generatedAt:now},job).run();
 const status=()=>db.db.prepare('SELECT state,part,attempts FROM v16_telegram_outbox').get();
 const calls=[];
 let fail;
 const transport={botToken:' 12:fixture ',chatId:'1',renderChart:async()=>new Uint8Array(8),fetchFn:async(url,opts)=>{
  assert.ok(url.startsWith('https://api.telegram.org/bot12%3Afixture/'));
  assert.equal(opts.redirect,'manual');
  if(url.endsWith('/getMe'))return Response.json({ok:true,result:{username:'asstradesbot'}});
  const part=url.endsWith('/sendPhoto')?opts.body.get('caption'):JSON.parse(opts.body).text;
  calls.push(part);
  if(fail)return fail(part);
  return Response.json({ok:true,result:{message_id:calls.length,photo:[{file_id:'photo',width:720,height:420}]}});
 }};
 return {db,add,now,status,calls,run:(delta=0)=>drain(db,transport,now+delta),failWith:fn=>fail=fn};
}

test('outbox resumes only rate-limited part after process restart, respects server delay and refuses replay',async()=>{
 const f=outboxFixture(),job={action:'BUY',messages:['signal'],charts:[{caption:'image'}],fallback:'fallback'};
 f.add(job);
 f.failWith(part=>part==='signal'?Response.json({ok:true,result:{message_id:10}}):Response.json({ok:false,error_code:429,parameters:{retry_after:180}},{status:429}));
 assert.equal((await f.run()).status,'RETRY');
 assert.equal(f.status().part,1);
 assert.equal((await f.run(120000)).status,'EMPTY');
 f.failWith(null);
 await Promise.all([f.run(300000),f.run(300000)]);
 assert.equal(f.status().state,'DONE');
 f.add(job);
 assert.equal((await f.run(400000)).status,'EMPTY');
 assert.deepEqual(f.calls,['signal','image','image']);
 f.db.db.close();
});

test('ambiguous write and abandoned in-flight claim are quarantined',async()=>{
 for(const crash of [true,false]){
  const f=outboxFixture();
  f.add({action:'BUY',messages:['entry'],charts:[]});
  if(crash)f.db.db.exec("UPDATE v16_telegram_outbox SET state='SENDING'");
  else{
   f.failWith(()=>{throw new TypeError('lost reply');});
   assert.equal((await f.run()).status,'UNCERTAIN');
  }
  await f.run(300000);
  assert.equal(f.status().state,'UNCERTAIN');
  assert.equal(f.calls.length,crash?0:1);
  f.db.db.close();
 }
});

test('Telegram 5xx write is quarantined and never automatically resent',async()=>{
 const f=outboxFixture();
 f.add({messages:['SIGNAL ALERT — FRESH BUY — AUTO ORDERS OFF'],charts:[]});
 f.failWith(()=>Response.json({ok:false,error_code:500},{status:500}));
 assert.equal((await f.run()).status,'UNCERTAIN');
 assert.equal(f.status().state,'UNCERTAIN');
 await f.run(300000);
 assert.equal(f.calls.length,1);
 f.db.db.close();
});

test('legacy WAIT jobs are quarantined without Telegram activity even when delivery is enabled',async()=>{
 const f=outboxFixture();
 const job=reportParts({decision:{action:'WAIT'},charts:[{caption:'short'}],events:[],frame:'5m',nowMs:f.now,details:'WAIT',textEnabled:false,delivery:{periodicDue:true}});
 assert.deepEqual(job.messages,[]);
 f.add(job);
 f.db.db.exec('UPDATE v12_notification_settings SET telegram=0');
 assert.equal((await f.run()).status,'EMPTY');
 f.db.db.exec('UPDATE v12_notification_settings SET telegram=1');
 f.failWith(part=>part===job.fallback?Response.json({ok:true,result:{message_id:5}}):Response.json({ok:false,error_code:400},{status:400}));
 assert.equal((await f.run()).status,'FAILED');
 assert.deepEqual(f.calls,[]);
 f.db.db.close();
});

for(const pageOne of (isProduction?[true,false]:[false]))
test(pageOne?'scheduled WAIT stays silent with legacy periodic status enabled':'quiet five-minute bar with charts off publishes without outbox or transport activity',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Math.floor(Date.now()/300000)*300000+120000});
 const db=database();
 db.db.exec("UPDATE v10_background_settings SET tf='5m'");
 db.db.exec(readFileSync(new URL('../../migrations/0016_telegram_outbox.sql',import.meta.url),'utf8'));
 db.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
 db.db.prepare("INSERT INTO v15_monitor_settings VALUES('ASSTRADES',?)").run(JSON.stringify({alertControlsVersion:1,markets:['BTCUSD'],charts:pageOne,hdChart:false,darkChart:false,telegramText:pageOne,every5mStatus:pageOne}));
 const env={CONTROL_DB:db,CONTROL_TOKEN:'t'.repeat(36),TELEGRAM_BOT_TOKEN:' 123:abc ',TELEGRAM_CHAT_ID:'fixture',CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',ASSTRADES_ALERT_SETTINGS:JSON.stringify({alertControlsVersion:1,markets:['BTCUSD']})};
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'&&u.pathname.startsWith('/v2/products/'))assert.fail('Alert path requested product metadata');
  if(u.hostname==='api.india.delta.exchange'){
   const step=RESOLUTION_MS[u.searchParams.get('resolution')]/1000,end=Number(u.searchParams.get('end'));
   return Response.json({success:true,result:Array.from({length:500},(_,i)=>({time:end-(500-i)*step,open:100,high:101,low:99,close:100,volume:5}))});
  }
  assert.equal(u.hostname,'api.telegram.org');
  if(u.pathname.endsWith('/sendPhoto')){
   const caption=opts.body.get('caption');
   assert.match(caption,/WAIT/);
   assert.match(caption,/Image 1 • Main Chart/);
   assert.match(caption,/1m \/ 3m \/ 5m \/ 15m \/ 30m \/ 1h \/ 2h \/ 4h \/ 6h \/ 1d/);
   const png=Buffer.from(await opts.body.get('photo').arrayBuffer());
   assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2160,4050]);
  }
  calls.push(u.pathname.split('/').at(-1));
  return Response.json({ok:true,result:{username:'asstradesbot',message_id:calls.length,photo:[{file_id:'id',width:720,height:1260}]}});
 });
 const result=await worker.scheduled({},env);
 assert.equal(result.published,true);
 assert.equal(result.monitor.decision.action,'WAIT');
 assert.equal(result.delivery.sent,false);
 assert.equal(db.db.prepare('SELECT COUNT(*) n FROM v10_latest_snapshot').get().n,1);
 assert.equal(db.db.prepare('SELECT COUNT(*) n FROM v16_telegram_outbox').get().n,0);
 assert.equal((await worker.scheduled({},env)).scanned,false);
 assert.deepEqual(calls,[]);
 t.mock.timers.tick(300000);
 assert.equal((await worker.scheduled({},env)).delivery.sent,false);
 assert.deepEqual(calls,[]);
 assert.equal(db.db.prepare('SELECT COUNT(*) n FROM v16_telegram_outbox').get().n,0);
 db.db.close();
});

test('a permanent photo rejection after confirmed text fails without resending text',async()=>{
 const f=outboxFixture();
 f.add({action:'BUY',messages:['entry'],charts:[{caption:'first'},{caption:'second'}],fallback:'unexpected'});
 f.failWith(part=>part==='entry'?Response.json({ok:true,result:{message_id:1}}):Response.json({ok:false,error_code:400},{status:400}));
 assert.equal((await f.run()).status,'FAILED');
 assert.equal(f.status().part,1);
 assert.equal((await f.run(300000)).status,'EMPTY');
 assert.deepEqual(f.calls,['entry','first']);
 f.db.db.close();
});

test('legacy WAIT fallback jobs cannot emit standalone text',async()=>{
 const f=outboxFixture();
 f.add({messages:[],charts:[{caption:'photo'}],fallback:'old fallback'});
 f.db.db.exec('UPDATE v16_telegram_outbox SET fallback=1,part=1');
 assert.equal((await f.run()).status,'FAILED');
 assert.deepEqual(f.calls,[]);
 f.db.db.close();
});

test('same recovered event remains unique across scan candles and concurrent drains',async()=>{
 const f=outboxFixture();
 const job={eventKey:'5m:1797465600000:SL',messages:['SL'],charts:[{caption:'image'}]};
 f.add(job);
 enqueue(f.db,{market:'BTCUSD',tf:'15m',generatedAt:f.now,candleTs:f.now+900000},job).run();
 await Promise.all([f.run(),f.run()]);
 assert.deepEqual(f.calls,['SL','image']);
 assert.equal((await f.run(300000)).status,'EMPTY');
 f.db.db.close();
});

test('missing photo receipt is quarantined even after a successful HTTP response',async()=>{
 const f=outboxFixture();
 f.add({action:'BUY',messages:[],charts:[{caption:'photo'}]});
 f.failWith(()=>Response.json({ok:true,result:{message_id:11}}));
 assert.equal((await f.run()).status,'UNCERTAIN');
 assert.equal((await f.run(300000)).status,'EMPTY');
 assert.deepEqual(f.calls,['photo']);
 f.db.db.close();
});

test('09 selected markets share one slot, isolate histories, skip disabled markets and reject concurrent scans',async t=>{
 const CONTROL_DB=database();
 t.after(()=>CONTROL_DB.db.close());
 CONTROL_DB.db.exec("UPDATE v12_notification_settings SET telegram=0;UPDATE v10_background_settings SET tf='5m'");
 const env={CONTROL_DB,CONTROL_TOKEN:'a'.repeat(36),CLOUD_DELIVERY_READY:"true",CLOUD_SCAN_READY:'true',CLOUD_CRON_READY:'true'};
 const {MARKETS}=await import('../core/constants.mjs');
 const seen=new Set();
 let now=Date.UTC(2026,11,15,18,27);
 t.mock.method(Date,'now',()=>now);
 t.mock.method(globalThis,'fetch',async url=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'&&u.pathname.startsWith('/v2/products/'))assert.fail('Alert path requested product metadata');
  assert.equal(u.hostname,'api.india.delta.exchange');
  const market=u.searchParams.get('symbol'),tf=u.searchParams.get('resolution');
  if(!tf)return Response.json({success:false});
  const end=+u.searchParams.get('end'),step=RESOLUTION_MS[tf]/1000;
  seen.add(market);
  const close=100+MARKETS.indexOf(market);
  const result=Array.from({length:500},(_,i)=>({symbol:market,time:end-(500-i)*step,open:close,high:close+1,low:close-1,close,volume:5}));
  return Response.json({success:true,result});
 });
 const run=()=>worker.scheduled({},env,{waitUntil(){}});
 const select=markets=>env.ASSTRADES_ALERT_SETTINGS=JSON.stringify({alertControlsVersion:1,markets,charts:false,summary:false,alertFrames:['5m']});
 select([]);
 assert.equal((await run()).scanned,false);
 assert.equal(seen.size,0);
 select(['ETHUSD','SOLUSD']);
 const concurrent=await Promise.all([run(),run()]);
 assert.equal(concurrent.filter(x=>x.scanned).length,1);
 assert.deepEqual([...seen],['ETHUSD','SOLUSD']);
 now+=300000;
 select(MARKETS);
 const result=await run();
 assert.equal(result.markets.length,7);
 for(const [i,r] of result.markets.entries()){
  assert.ok(r.published,r.market+' '+r.reason);
  assert.equal(r.snapshot.market,MARKETS[i]);
  assert.equal(r.snapshot.price,100+i);
  assert.equal(r.snapshot.autoOrders,false);
  assert.equal(r.diagnostics.cpuMs,null);
 }
 assert.equal(CONTROL_DB.db.prepare('SELECT count(*) n FROM v10_latest_snapshot').get().n,7);
 assert.equal(CONTROL_DB.db.prepare('SELECT count(*) n FROM v10_background_claims').get().n,2);
});

test('09 stale lease recovers and disabled market outbox stays unsent',async t=>{
 const f=outboxFixture();
 t.after(()=>f.db.db.close());
 f.db.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
 const settings=JSON.stringify({alertControlsVersion:1,markets:['ETHUSD']});
 f.db.db.prepare("INSERT INTO v15_monitor_settings VALUES('ASSTRADES',?)").run(settings);
 f.add({messages:['disabled BTC'],charts:[]});
 assert.equal((await f.run()).status,'EMPTY');
 assert.equal(f.status().state,'READY');
 assert.equal(f.calls.length,0);
 const env={CONTROL_DB:f.db,CLOUD_SCAN_READY:'true',CLOUD_CRON_READY:'true',CLOUD_DELIVERY_READY:'true',CONTROL_TOKEN:'x'.repeat(40)};
 f.db.db.exec("UPDATE v12_notification_settings SET telegram=0");
 const now=f.now;
 t.mock.method(Date,'now',()=>now);
 const id='629:cloud:scanner:lease';
 f.db.db.prepare("INSERT INTO v10_background_events VALUES('ASSTRADES',?,?)").run(id,now-299999);
 assert.equal((await worker.scheduled({},env)).scanned,false);
 f.db.db.prepare("UPDATE v10_background_events SET created_at=? WHERE event_id=?").run(now-300001,id);
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:503}));
 await worker.scheduled({},env).catch(e=>assert.match(e.message,/CLOUD_SCAN_FAILED/));
 assert.equal(f.db.db.prepare('SELECT count(*) n FROM v10_background_events WHERE event_id=?').get(id).n,0);
 assert.equal(f.db.db.prepare('SELECT count(*) n FROM v10_background_claims').get().n,1);
});

if(isProduction)test('09 ETH WMA signal needs no product request and text/photo retain market identity',async t=>{
 const CONTROL_DB=database();
 t.after(()=>CONTROL_DB.db.close());
 CONTROL_DB.db.exec("UPDATE v10_background_settings SET tf='5m'");
 const env={CONTROL_DB,CONTROL_TOKEN:'x'.repeat(32),CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',
 TELEGRAM_BOT_TOKEN:'123:fixture',TELEGRAM_CHAT_ID:'42',ASSTRADES_ALERT_SETTINGS:JSON.stringify({alertControlsVersion:1,markets:['ETHUSD'],summary:true,charts:true,darkChart:false})};
 let now=Date.UTC(2026,11,15,18,27);
 const sent=[];
 let productRequests=0;
 t.mock.method(Date,'now',()=>now);
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const u=new URL(url);
  if(u.hostname==='api.india.delta.exchange'){
   if(u.pathname.startsWith('/v2/products/')){
    productRequests++;
    throw Error('Product metadata is not part of alerts');
   }
   assert.equal(u.searchParams.get('symbol'),'ETHUSD');
   const frame=u.searchParams.get('resolution'),end=+u.searchParams.get('end'),step=RESOLUTION_MS[frame]/1000;
   const result=Array.from({length:500},(_,i)=>{
    const close=1800-((frame==='1d'?200:frame==='5m'?0:-20)+.2*i-(i===498?1.6:0));
    return {time:end-(500-i)*step,open:close+.02,high:close+.06,low:close-.06,close,volume:100+i};
   });
   return Response.json({success:true,result});
  }
  assert.equal(u.hostname,'api.telegram.org');
  if(u.pathname.endsWith('sendMessage'))sent.push(JSON.parse(opts.body).text);
  if(u.pathname.endsWith('sendPhoto'))sent.push(opts.body.get('caption'));
  return Response.json({ok:true,result:{username:'ASSTRADESbot',message_id:1,photo:[{file_id:'mock',width:1440,height:1760}]}});
 });
 const run=()=>worker.scheduled({},env);
 const result=await run();
 assert.equal(result.snapshot.signal.action,'SELL');
 assert.equal(result.snapshot.researchPlan.market,'ETHUSD');
 assert.equal(result.snapshot.researchPlan.qty,undefined);
 assert.equal(result.monitor.dataReasons.product, undefined);
 assert.equal(productRequests,0);
 assert.equal(sent.length,2);
 for(const text of sent){
  assert.match(text,/ETHUSD/);
  assert.doesNotMatch(text,/BTCUSD/);
 }
 assert.match(sent[0],/^SIGNAL ALERT .*FRESH SELL/);
 assert.match(sent[0],/🔴 FRESH SELL — (?:RETEST )?ENTRY CONFIRMED/);
 assert.match(sent[1],/🔴 FRESH SELL — (?:RETEST )?ENTRY CONFIRMED/);
 assert.match(sent[1],/Image 1/);
 assert.match(sent[0],/CROSSOVER BELOW|crossed BELOW/i);
 assert.ok((result.monitor.eventReports??[]).every(
  r=>r.frame!=='5m'||r.eventClose!==result.monitor.decision.plan.closed
 ));
 assert.ok(sent.every(s=>!/Image [23]/.test(s)));
 const beforeRepeat=sent.slice();
 assert.equal((await run()).scanned,false);
 assert.deepEqual(sent,beforeRepeat);
});


test('unversioned D1 controls normalize defaults without rewriting the row; verified saves survive restart',async t=>{
 const db=database();t.after(()=>db.db.close());
 db.db.exec(readFileSync(new URL('../../migrations/0015_monitor.sql',import.meta.url),'utf8'));
 const legacy={markets:['ETHUSD','SOLUSD'],charts:false,hdChart:true,darkChart:true,summary:true,every5mStatus:true,images:['EMA21C'],strategies:['S02'],indicators:['EMA21C'],signalTf:'15m',widths:{EMA21C:3}};
 const raw=JSON.stringify(legacy);
 db.db.prepare("INSERT INTO v15_monitor_settings VALUES('ASSTRADES',?)").run(raw);
 const env={CONTROL_DB:db,CONTROL_TOKEN:'x'.repeat(40)};
 const call=body=>worker.fetch(new Request('https://example.com/background/monitor',{method:body?'POST':'GET',headers:{Authorization:'Bearer '+env.CONTROL_TOKEN},body:body&&JSON.stringify(body)}),env);
 const first=(await (await call()).json()).settings;
 assert.deepEqual(first.markets,['BTCUSD']);
 assert.deepEqual([first.charts,first.hdChart,first.darkChart,first.every5mStatus],[true,false,false,false]);
 assert.deepEqual(first.strategies,legacy.strategies);
 assert.deepEqual(first.indicators,legacy.indicators);
 assert.deepEqual(first.widths,legacy.widths);
 assert.equal(first.signalTf,legacy.signalTf);
 assert.equal(db.db.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").get().payload,raw);
 const modified={...first,markets:['ETHUSD','OILUSD'],charts:false,hdChart:true,darkChart:true,every5mStatus:true};
 const saved=(await (await call({settings:modified,telegram:true})).json()).settings;
 assert.equal(JSON.parse(db.db.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").get().payload).alertControlsVersion,1);
 assert.deepEqual(saved.markets,['ETHUSD','OILUSD']);
 assert.deepEqual([saved.charts,saved.hdChart,saved.darkChart,saved.every5mStatus],[false,true,true,false]);
 assert.deepEqual((await (await call()).json()).settings,saved);
});

test('queued actionable report skips disabled image pages without suppressing text or enabled image',async()=>{
 const f=outboxFixture();
 f.add({action:'BUY',messages:['signal'],charts:[{pageNumber:1,caption:'main'},{pageNumber:2,caption:'hd'},{pageNumber:3,caption:'summary'}]});
 await f.run();
 assert.deepEqual(f.calls,['signal','main']);
 assert.equal(f.status().state,'DONE');
 f.db.db.close();
});

