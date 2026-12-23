import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorSettings} from '../src/github/telegramMonitor.mjs';
import {reportParts} from '../src/github/reportPlan.mjs';
import {MARKETS} from '../src/core/constants.mjs';

test('Telegram image and market defaults are safe and independent',()=>{
 const s=monitorSettings();
 assert.equal(s.charts,true,'Image 1 Main Chart must default ON');
 assert.equal(s.hdChart,false,'Image 2 must default OFF');
 assert.equal(s.darkChart,false,'Image 3 must default OFF');
 assert.equal(s.summary,false,'legacy Image 3 setting must default OFF');
 assert.equal(s.every5mStatus,false,'periodic WAIT/status alerts must default OFF');
 assert.deepEqual(s.markets,['BTCUSD']);
 assert.deepEqual(s.markets,MARKETS.filter(m=>m==='BTCUSD'));
 assert.equal(monitorSettings(JSON.stringify({summary:true})).darkChart,false,'legacy summary defaults must not enable Image 3');
});

test('explicit image selections remain independent',()=>{
 const s=monitorSettings(JSON.stringify({charts:true,hdChart:false,darkChart:true,markets:['BTCUSD','ETHUSD']}));
 assert.equal(s.charts,true);
 assert.equal(s.hdChart,false);
 assert.equal(s.darkChart,true);
 assert.deepEqual(s.markets,['BTCUSD','ETHUSD']);
});

test('WAIT, periodic status and crossover-only events never enter Telegram outbox',()=>{
 const report=reportParts({
  market:'BTCUSD',decision:{action:'WAIT',reason:'NO_SIGNAL'},
  charts:[{pageNumber:1,caption:'Image 1'},{pageNumber:2,caption:'Image 2'},{pageNumber:3,caption:'Image 3'}],
  events:[],
  delivery:{directionChanged:false,periodicDue:false},
  frame:'5m',nowMs:1800000000000,textEnabled:true
 });
 assert.deepEqual(report.messages,[]);
 assert.deepEqual(report.charts,[]);
 assert.equal(report.silent,true);
});

test('fresh BUY/SELL report keeps approved text and only supplied image selections',()=>{
 for(const action of ['BUY','SELL']){
  const report=reportParts({
   market:'BTCUSD',decision:{action,reason:'CLOSE_CONFIRMED',closed:1800000000000,
    plan:{side:action,entry:90000,stop:89500,target:91500,closed:1800000000000}},
   charts:[{pageNumber:1,caption:'Image 1 • Main Chart'}],
   frame:'5m',nowMs:1800000000000,textEnabled:false
  });
  assert.equal(report.messages.length,1,'BUY/SELL text remains mandatory');
  assert.match(report.messages[0],new RegExp('FRESH '+action));
  assert.match(report.messages[0],/Auto orders OFF/);
  assert.deepEqual(report.charts.map(x=>x.pageNumber),[1]);
  assert.equal(report.silent,false);
 }
});


import {actionableAlert,queuedAlertAction,enabledAlertPhoto} from '../src/github/alertOutputPolicy.mjs';
test('automatic gate rejects all informational and periodic decisions, including old queued reports',()=>{
 for(const action of ['WAIT','STATUS','INFO','PERIODIC','WATCH',undefined])assert.equal(actionableAlert(action),false);
 for(const action of ['BUY','SELL','EXIT','SL','TARGET'])assert.equal(actionableAlert(action),true);
 assert.equal(queuedAlertAction({eventKey:'5m:123:INFO',messages:['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL']}),null);
 assert.equal(queuedAlertAction({eventKey:'5m:123:PAGE1',charts:[{caption:'WAIT'}]}),null);
 assert.equal(queuedAlertAction({action:'WAIT',messages:['SIGNAL ALERT — FRESH BUY — AUTO ORDERS OFF']}),null);
 assert.equal(queuedAlertAction({messages:['SIGNAL ALERT — FRESH BUY — AUTO ORDERS OFF']}),'BUY');
 for(const n of [1,2,3])assert.equal(enabledAlertPhoto({pageNumber:n},monitorSettings()),n===1);
});
