import test from 'node:test';
import assert from 'node:assert/strict';
import {smartMaPlan,collectMaLevels,independentEntries} from '../src/engine/smartMaTargets.mjs';
const levels=[{tf:'30m',indicator:'EMA21C',price:48150},{tf:'4h',indicator:'WMA144C',price:48450},{tf:'1h',indicator:'VWAPC',price:47700}];
test('BUY target order keeps obstacles advisory',()=>{
 const p=smartMaPlan({entry:48000,side:'BUY',atr:100,levels});
 assert.equal(p.sl,47850);assert.equal(p.nearestObstacle.price,48150);assert.equal(p.status,'RESEARCH_CANDIDATE'); assert.equal(p.tradeEligibility,'SIGNAL_NOTIFICATION_ONLY');assert.deepEqual(p.fixed.map(x=>x.price),[48150,48300,48450,48750]);assert.equal(p.targets[1].rr,3);
});
test('SELL target order and risk',()=>{
 const p=smartMaPlan({entry:48000,side:'SELL',atr:100,levels,minRR:2});
 assert.equal(p.sl,48150);assert.equal(p.nearestObstacle.price,47700);assert.equal(p.status,'RESEARCH_CANDIDATE');assert.equal(p.fixed.at(-1).price,47250);
});
test('missing data never authorizes plan',()=>{
 assert.equal(smartMaPlan({entry:48000,side:'BUY',atr:100,levels,missing:['4h']}).status,'WAIT_DATA');
 assert.equal(collectMaLevels({}).missing.length,10);
 assert.deepEqual(independentEntries([],'15m'),[]);
});
