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
 CREATE TABLE v12_notification_settings(account TEXT,automatic INTEGER,mobile INTEGER,telegram INTEGER);
 INSERT INTO v12_notification_settings VALUES('ASSTRADES',1,0,1);`);
 return {db,prepare(sql){
  const stmt=db.prepare(sql);
  let args=[];
  return {bind(...a){args=a;return this},first(){return stmt.get(...args)},run(){return {success:true,meta:stmt.run(...args)}}};
 }};
}

test('scheduled Worker publishes once, authenticates bot and uploads distinct candle PNGs',async t=>{
 const CONTROL_DB=database();
 const env={CONTROL_DB,CONTROL_TOKEN:'x'.repeat(32),CLOUD_SCAN_READY:'true',CLOUD_DELIVERY_READY:'true',CLOUD_CRON_READY:'true',TELEGRAM_BOT_TOKEN:'fixture',TELEGRAM_CHAT_ID:'42'};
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
 assert.equal(photos.length,3);
 for(const [i,frame] of ['5m','15m','1h'].entries()){
  assert.ok(photos[i][0].includes(frame+' •'));
  assert.match(photos[i][0].replaceAll("\r",""),/Volume .*\nATR14 .*\nSupport .*Resistance/);
  assert.equal(photos[i][1].subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 }
 assert.notDeepEqual(photos[0][1],photos[1][1]);
 assert.equal((await worker.scheduled({},env)).scanned,false);
 assert.equal(photos.length,3);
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
