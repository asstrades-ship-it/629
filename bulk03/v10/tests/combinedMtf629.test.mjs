import test from 'node:test';
import assert from 'node:assert/strict';
import {deliverCombined629} from '../src/github/combinedDelivery629.mjs';
const now=Date.UTC(2026,11,25,12,30),market='BTCUSD';
const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
const chart={market,pageNumber:1,eventSnapshotClose:now,caption:'629 BTCUSD Image 1',panels:frames.map(tf=>({tf,closedAt:now,signal:tf==='5m'?'BUY':tf==='1h'?'SELL':'WAIT',direction:'LONG',signalScope:tf==='5m'?'ENTRY':'CHART_ONLY'}))};
const p={markets:[market],telegramText:true,charts:true,hdChart:false,darkChart:false};
const main={eventKey:'5m:'+(now-300000),silent:false,messages:['SIGNAL ALERT — FRESH BUY — AUTO ORDERS OFF\n629 BTCUSD\nEntry: 100\nSL: 95\nTarget: 115'],charts:[chart]};
const other={eventKey:'15m:'+(now-900000)+':EVENTS',eventClose:now,frame:'15m',action:'RETEST',silent:false,messages:['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n629 BTCUSD\nWMA12H RETEST CONFIRMED SHORT'],charts:[chart]};
test('629 primary and independent events share one text, one photo and individual dedup claims',async()=>{
 const seen=new Set(),done=[],calls=[];
 const args={monitor:{report:main,eventReports:[other],decision:{action:'BUY'}},snapshot:{market,tf:'5m'},prefs:p,primary:{action:'BUY',frame:'5m',closed:now},channels:{telegram:true},clock:()=>now,ledger:{claim:async e=>{if(seen.has(e.id))return false;seen.add(e.id);return true;},finish:async(e,ok)=>done.push([e.id,ok])},deliver:async({monitor,ledger})=>{const report=monitor.report;calls.push(report);assert.equal(await ledger.claim({channel:'telegram'}),true);await ledger.finish({},true);return {sent:true};}};
 assert.equal((await deliverCombined629(args)).sent,true);
 assert.equal(calls.length,1);assert.equal(calls[0].messages.length,1);assert.equal(calls[0].charts.length,1);
 assert.match(calls[0].messages[0],/Entry: 100/);assert.match(calls[0].messages[0],/WMA12H RETEST CONFIRMED SHORT/);
 assert.match(calls[0].messages[0],/CHART ONLY \(not new entries\)/);
 assert.match(calls[0].messages[0],/1h \| 🔵 LONG \/ 🔴 SELL/);
 assert.equal(seen.size,2);assert.equal(done.length,2);
 assert.equal((await deliverCombined629(args)).sent,false);assert.equal(calls.length,1);
});
test('629 no fresh event produces no delivery',async()=>{
 assert.equal((await deliverCombined629({monitor:{report:{silent:true},eventReports:[]},snapshot:{market,tf:'5m'},prefs:p,channels:{telegram:true},clock:()=>now,ledger:{claim:()=>{throw Error('unexpected');}},deliver:()=>{throw Error('unexpected');}})).sent,false);
});

for(const action of ['BUY','SELL','SL','TARGET','EXIT'])test('629 combined lifecycle '+action+' plus independent event, no replay',async()=>{
 const terminal=['SL','TARGET','EXIT'].includes(action);
 const heading=terminal?'TRADE MANAGEMENT ALERT — '+action+' — NOT A NEW ENTRY — AUTO ORDERS OFF':'SIGNAL ALERT — FRESH '+action+' — AUTO ORDERS OFF';
 const report={...main,eventKey:'5m:'+(now-300000)+(terminal?':'+action:''),messages:[heading+'\n629 BTCUSD\n'+action+' | Entry: 100 | SL: 95 | Target: 115']};
 const seen=new Set(),done=[],calls=[];
 const args={monitor:{report,eventReports:[other],decision:{action}},snapshot:{market,tf:'5m'},prefs:p,primary:{action,frame:'5m',closed:now},channels:{telegram:true},provider:'CLOUD',clock:()=>now,ledger:{claim:async e=>{if(seen.has(e.id))return false;seen.add(e.id);return true;},finish:async(e,ok)=>done.push([e.id,ok])},deliver:async({monitor,ledger,provider})=>{assert.equal(provider,'CLOUD');calls.push(monitor.report);assert.equal(await ledger.claim({channel:'telegram'}),true);await ledger.finish({},true);return {sent:true};}};
 assert.equal((await deliverCombined629(args)).sent,true);
 assert.equal(calls[0].messages.length,1);assert.equal(calls[0].charts.length,1);
 assert.ok(calls[0].messages[0].startsWith(heading));
 assert.match(calls[0].messages[0],/WMA12H RETEST CONFIRMED SHORT/);
 assert.equal(seen.size,2);assert.equal(done.length,2);
 assert.equal((await deliverCombined629(args)).sent,false);assert.equal(calls.length,1);
});

test('629 original target milestones are present for long and short lifecycle text',async()=>{
 for(const side of ['BUY','SELL']){
  const sign=side==='BUY'?1:-1,plan={side,entry:100,risk:5,stop:100-sign*5,target:100+sign*15,frame:'5m',closed:now};
  const report={...main,messages:['SIGNAL ALERT — FRESH '+side+' — AUTO ORDERS OFF\n629 BTCUSD\nEntry: 100\nSL: '+plan.stop+'\nTarget: '+plan.target]};
  let message;
  const result=await deliverCombined629({monitor:{report,eventReports:[other],decision:{action:side,plan}},snapshot:{market,tf:'5m'},prefs:p,primary:{action:side,frame:'5m',closed:now},channels:{telegram:true},clock:()=>now,ledger:{claim:async()=>true,finish:async()=>{}},deliver:async({monitor})=>{message=monitor.report.messages[0];return {sent:true}}});
  assert.equal(result.sent,true);
  for(const n of [1,2,3])assert.ok(message.includes('T'+n+': '+(100+sign*5*n).toFixed(2)));
  assert.ok(message.indexOf('T1:')<message.indexOf('ALL TIMEFRAMES'));
 }
});


test('629 one short block per candle, T123 once, and independent optional images',async()=>{
 const plan={side:'BUY',entry:100,risk:5,stop:95,target:115,frame:'5m',closed:now};
 const page2={...chart,pageNumber:2,caption:'629 BTCUSD Image 2'};
 const page3={...chart,pageNumber:3,caption:'629 BTCUSD Image 3'};
 const report={...main,charts:[chart,page2,page3],messages:[main.messages[0]+'\nT1: 105.00 | T2: 110.00 | T3: 115.00']};
 const event={...other,frame:'5m',eventKey:'5m:'+(now-300000)+':EVENTS',charts:[chart,page2,page3],messages:['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n629 BTCUSD\nTARGET 1 REACHED\nTARGET 2 REACHED\nTARGET 3 REACHED']};
 let delivered;
 const args={monitor:{report,eventReports:[event],decision:{action:'BUY',plan}},snapshot:{market,tf:'5m'},prefs:{...p,charts:false,hdChart:true,darkChart:true},primary:{action:'BUY',frame:'5m',closed:now},channels:{telegram:true},clock:()=>now,ledger:{claim:async()=>true,finish:async()=>{}},deliver:async({monitor})=>{delivered=monitor.report;return {sent:true}}};
 assert.equal((await deliverCombined629(args)).sent,true);
 assert.deepEqual(delivered.charts.map(c=>c.pageNumber),[2,3]);
 assert.equal(delivered.messages.length,1);
 const msg=delivered.messages[0];
 assert.equal((msg.match(/T1:/g)??[]).length,1);
 assert.equal((msg.match(/5M \|/g)??[]).length,1);
 assert.ok(msg.includes('TARGET 1 REACHED')&&msg.includes('TARGET 2 REACHED')&&msg.includes('TARGET 3 REACHED'));
 assert.ok(msg.includes('🟡 WAIT'));
});
