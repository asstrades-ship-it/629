import test from 'node:test';
import assert from 'node:assert/strict';
import {eventReports629} from '../src/github/eventReports629.mjs';
const close=1800000;
function report(signalTf,frame='30m',sides=['LONG']){
 return eventReports629({market:'BTCUSD',events:sides.map((side,i)=>({frame,close,message:`EMA${i?200:50}C RETEST CONFIRMED ${side}`})),settings:{signalTf,telegramText:true},nowMs:close})[0];
}
test('higher retest uses selected trade frame without changing event action',()=>{
 for(const tf of ['5m','15m']){const r=report(tf);assert.equal(r.action,'RETEST');assert.match(r.messages[0],new RegExp(`WAIT FOR ${tf} BULLISH BREAKOUT`));}
});
test('short and mixed higher retests give distinct guidance',()=>{
 assert.match(report('5m','30m',['SHORT']).messages[0],/BEARISH BREAKOUT/);
 assert.match(report('5m','30m',['LONG','SHORT']).messages[0],/HIGHER TF MIXED/);
});
test('same or lower timeframe has no higher timeframe guidance',()=>{
 for(const frame of ['5m','15m'])assert.doesNotMatch(report('15m',frame).messages[0],/HIGHER TF/);
 assert.equal(report('5m','1m'),undefined);
 assert.equal(report('5m','3m'),undefined);
});

test('higher crossover and crossunder give direction only, not entry',()=>{
 for(const [message,action,direction] of [['VWAP CROSSOVER ABOVE','MA_CROSSOVER','BULLISH'],['VWAP CROSSOVER BELOW','MA_CROSSUNDER','BEARISH'],['RETEST_BUY','RETEST','BULLISH'],['RETEST_SELL','RETEST','BEARISH']]){
  for(const signalTf of ['5m','15m']){
   const [r]=eventReports629({market:'BTCUSD',events:[{frame:'30m',close,message}],settings:{signalTf,telegramText:true},nowMs:close});
   assert.equal(r.action,action);assert.match(r.messages[0],new RegExp(`WAIT FOR ${signalTf} ${direction} BREAKOUT`));assert.match(r.messages[0],/not a trade entry/);
  }
 }
});
