import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import * as monitor from '../src/github/telegramMonitor.mjs';
import * as plans from '../src/github/reportPlan.mjs';
import * as renderer from '../src/github/workerChartPng.mjs';
import * as transport from '../src/github/deliverySenders.mjs';

// The optional offline run exercises the same fixtures on the audited bundle.
const file=process.env.REVIEW_WORKER;
const api=file?await import('data:text/javascript;base64,'+Buffer.from(readFileSync(file,'utf8')+
 '\nexport {telegramMonitor,monitorSettings,reportPlan,reportParts,workerChartPng,createDeliverySenders};').toString('base64')):
 {...monitor,...plans,...renderer,...transport};
const nowMs=Date.UTC(2026,11,15,12);
const settings=api.monitorSettings(JSON.stringify({every5mStatus:true,charts:true,hdChart:true,darkChart:true}));
function scan(action,previousPlan){
 const histories=Object.fromEntries(settings.alertFrames.map(tf=>{
  const span=RESOLUTION_MS[tf],end=Math.floor(nowMs/span)*span;
  return [tf,Array.from({length:300},(_,i)=>{
   const close=action==='WAIT'?90000:90000+(action==='SELL'?-1:1)*(i*10-(tf==='5m'&&(!previousPlan||previousPlan.side==='SELL')&&i===298?40:0));
   return {ts:end-(300-i)*span,open:close-1,high:close+20,low:close-20,close,volume:i+1};
  })];
 }));
 return api.telegramMonitor({histories,settings,changes:[],nowMs,tf:'5m',baseDecision:{decision:action},previousPlan,previousDirection:null});
}
for(const action of ['BUY','SELL','WAIT','SL','TARGET','EXIT']){
 test('TEST research delivery '+action,async()=>{
  const previous=['SL','TARGET','EXIT'].includes(action)?{
   frame:'5m',closed:nowMs-600000,side:action==='EXIT'?'SELL':'BUY',entry:92980,
   stop:action==='SL'?92970:action==='EXIT'?94000:92000,target:action==='TARGET'?93000:action==='EXIT'?90000:94000,rr:3
  }:undefined;
  const {decision,report,charts}=scan(previous?'BUY':action,previous);
  assert.equal(decision.action,action);
  assert.equal(report.charts.length,action==='WAIT'?0:3);
  assert.equal(report.messages.length,action==='WAIT'?0:1);
  if(!file)assert.deepEqual(report.charts.map(c=>c.pageNumber),action==='WAIT'?[]:[1,2,3]);
  if(action==='WAIT'){assert.equal(report.fallback,'');assert.equal(report.silent,true);assert.ok(charts.some(c=>c.pageNumber===1));return;}
  else{
   const body=report.messages[0],plan=previous??decision.plan;
   if(['BUY','SELL'].includes(action))assert.ok(body.startsWith('SIGNAL ALERT — FRESH '+action+' — AUTO ORDERS OFF'));
   else assert.ok(body.startsWith('TRADE MANAGEMENT ALERT — '+action+' — NOT A NEW ENTRY — AUTO ORDERS OFF'));
   assert.ok(body.includes(plan.side==='BUY'?'BUY / LONG':'SELL / SHORT'));
   for(const [label,key] of [['Entry','entry'],['SL','stop'],['Target','target']])
    assert.ok(body.includes(label+': '+plan[key].toFixed(2)));
   if(file)assert.ok(body.includes('Estimated net RR: 1:3'));
   else if(!previous){
    const multiple=Math.abs(plan.target-plan.entry)/Math.abs(plan.entry-plan.stop);
    assert.ok(Math.abs(multiple-3)<1e-10);
   }
   assert.ok(body.includes('Auto orders OFF'));
   assert.ok(body.includes(['SL','TARGET'].includes(action)?'17:25:00 IST':'17:30:00 IST'));
  }
  const calls=[];
  const sender=api.createDeliverySenders({chatId:'fixture',botToken:'fixture',charts:report.charts,
   renderChart:api.workerChartPng,fetchFn:async(url,{body})=>{
    const method=url.split('/').pop();
    calls.push(method);
    if(method==='sendPhoto'){
     const png=Buffer.from(await body.get('photo').arrayBuffer());
     assert.equal(png.subarray(1,4).toString(),'PNG');
     const size=[png.readUInt32BE(16),png.readUInt32BE(20)];
     if(file)assert.deepEqual(size,body.get('caption').includes('Master Summary')?[1440,1760]:[2880,2640]);
    }
    return Response.json({ok:true,result:{username:'asstradesbot',message_id:calls.length,photo:[{file_id:'test',width:1,height:1}]}});
   }}).telegram;
  await sender({channel:'telegram',id:'ASSTRADES-V10:BTCUSD:test',messages:report.messages,receipts:[]});
  assert.deepEqual(calls,['getMe',...report.messages.map(()=>'sendMessage'),...report.charts.map(()=>'sendPhoto')]);
 });
}
for(const side of ['BUY','SELL']){
 test(side+' respects disabled Telegram text and preserves selected images',()=>{
  const {decision,report}=scan(side);
  const forced=api.reportParts({market:'BTCUSD',decision,charts:report.charts,events:[],frame:'5m',nowMs,textEnabled:false});
  assert.equal(forced.messages.length,0);
  assert.ok(report.messages[0].startsWith('SIGNAL ALERT — FRESH '+side+' — AUTO ORDERS OFF'));
  assert.ok(report.messages[0].includes('Entry:'));
  assert.ok(report.messages[0].includes('SL:'));
  assert.ok(report.messages[0].includes('Target:'));
  assert.equal(forced.charts.length,3);
 });
}
test('manual test labels both text and photos, including photos-only WAIT',async()=>{
 const seen=[];
 const sender=api.createDeliverySenders({testMode:true,botToken:'fixture',chatId:'1',charts:[{caption:'629'}],
  renderChart:async()=>new Uint8Array(8),fetchFn:async(url,{body})=>{
   if(url.endsWith('/sendMessage'))seen.push(JSON.parse(body).text);
   if(url.endsWith('/sendPhoto'))seen.push(body.get('caption'));
   return Response.json({ok:true,result:{username:'asstradesbot',message_id:1,photo:[{file_id:'fixture',width:1,height:1}]}});
  }}).telegram;
 for(const messages of [['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL'],[]])
  await sender({channel:'telegram',id:'ASSTRADES-V10:BTCUSD:test',messages});
 assert.equal(seen.length,3);
 for(const part of seen)assert.match(part,/\bTEST\b/);
});
