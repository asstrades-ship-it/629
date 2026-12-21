import test from 'node:test';
import assert from 'node:assert/strict';
import {latestMaCrosses,crossoversAt,MA_PAIRS} from '../src/engine/mtfCrossovers.mjs';
import {computeIndicatorBundle} from '../src/engine/indicators.mjs';
import {masterTrend} from '../src/engine/smartMaTargets.mjs';
const span=60000,end=Date.UTC(2026,0,2,1);
const rows=Array.from({length:500},(_,i)=>{
 const close=90000+Math.sin(i/12)*500;
 return {ts:end-(500-i)*span,open:close,high:close+5,low:close-5,close,volume:100};
});
test('compact crossover lookup equals full history including ties, session resets and missing data',()=>{
 for(const n of [199,201,441,500]){
  const data=rows.slice(0,n),b=computeIndicatorBundle(data);
  b.dailyVwap[438]=null;
  const events=new Map();
  for(let i=n-1;i>=200;i--)for(const e of crossoversAt('BTCUSD','1m',data,b,i)){
   const pair=e.pair.join('/');
   if(!events.has(pair))events.set(pair,{pair,direction:e.direction,closedAt:e.ts+span,fresh:i===n-1});
  }
  assert.deepEqual(latestMaCrosses(data,b,span),[...events.values()]);
  assert.ok(events.size<=MA_PAIRS.length);
 }
});
test('request-local trends reject later prefixes and never depend on other frames',()=>{
 const cached=new Map([['1m',computeIndicatorBundle(rows)]]);
 for(const time of [end,end-span,end-2*span]){
  const input=[{'1m':rows},time,['1m'],false];
  assert.deepEqual(masterTrend(...input,cached),masterTrend(...input));
 }
});
