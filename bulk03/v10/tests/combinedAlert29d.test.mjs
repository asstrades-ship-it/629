import test from 'node:test';
import assert from 'node:assert/strict';
import {eventReports629,primaryCandle629} from '../src/github/eventReports629.mjs';
import {standaloneReports629} from '../src/github/standaloneDelivery629.mjs';
import {reportParts} from '../src/github/reportPlan.mjs';

const close=1800000, frame='5m', market='BTCUSD';

const charts=[
 {market,pageNumber:1,caption:'629 BTCUSD Image 1'},
 {market,pageNumber:2,caption:'629 BTCUSD Image 2'}
];

const settings={
 signalTf:frame,markets:[market],
 telegramText:true,charts:true,
 hdChart:false,darkChart:false
};

const events=[
 {frame,close,message:'WMA12C RETEST CONFIRMED LONG'},
 {frame,close,message:'WMA12 CLOSE CROSSOVER ABOVE'},
 {frame,close,message:'EMA50 / EMA200 crossed BELOW'}
];

const make=(extra={})=>eventReports629({
 market,events,charts,settings,nowMs:close,...extra
});

const decision={
 action:'BUY',
 plan:{side:'BUY',frame,closed:close,entry:100,stop:90,target:120}
};

test('same candle: one text one Image 1 and all actions',()=>{
 const reports=make({events:[...events,events[0]]});
 assert.equal(reports.length,1);
 const [r]=reports;
 assert.equal(r.eventKey,'5m:1500000:EVENTS');
 assert.equal(r.messages.length,1);
 assert.equal(r.charts.length,1);
 for(const e of events)assert.ok(r.messages[0].includes(e.message));
 assert.equal(r.messages[0].split(events[0].message).length,2);
 assert.equal(standaloneReports629({eventReports:reports},market,settings,close).length,1);
});

test('distinct current timeframe stays distinct; recovered candle is not delivered',()=>{
 const r=make({events:[...events,{...events[0],frame:'3m',message:'EMA200 ALIGNMENT LONG | NOT A NEW ENTRY'},{...events[0],frame:'1m'},{...events[0],close:close-300000}]});
 assert.equal(r.length,2);
 assert.ok(r.every(x=>x.eventClose===close));
});

test('WAIT and HOLD alone produce no event report',()=>{
 assert.equal(make({events:[
 {frame,close,message:'WAIT'},
 {frame,close,message:'HOLD'}
 ]}).length,0);
});

test('primary entry owns its candle; different frame remains',()=>{
 const other={...events[0],frame:'3m',message:'EMA200 ALIGNMENT SHORT | NOT A NEW ENTRY'};
 const primary=primaryCandle629(decision,frame);
 assert.deepEqual(primary,{frame,close});

 const r=make({events:[...events,other],primary});
 assert.equal(r.length,1);
 assert.equal(r[0].frame,'3m');

 const report=reportParts({
 market,decision,frame,nowMs:close,charts,
 events:[...events,{...other,message:'WMA144C RETEST CONFIRMED SHORT'}]
 });

 for(const e of events)assert.ok(report.messages[0].includes(e.message));

 assert.ok(!report.messages[0].includes('WMA144C RETEST CONFIRMED SHORT'));

 assert.deepEqual(primaryCandle629({
 action:'SL',closed:close,completedPlan:decision.plan
 },frame),primary);
});

test('image-only retains event details; disabled outputs stay silent',()=>{
 const [r]=make({settings:{...settings,telegramText:false}});
 assert.equal(r.messages.length,0);
 assert.equal(r.charts.length,1);

 for(const e of events)assert.ok(r.charts[0].caption.includes(e.message));

 const primary=reportParts({
 market,decision,frame,nowMs:close,
 charts:[charts[0]],events,textEnabled:false
 });

 for(const e of events)assert.ok(primary.charts[0].caption.includes(e.message));

 assert.equal(make({
 settings:{...settings,telegramText:false,charts:false}
 }).length,0);
});
