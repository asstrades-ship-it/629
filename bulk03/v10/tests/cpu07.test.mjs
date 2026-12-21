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

import {applyCommonVwap,commonVwap} from '../src/engine/commonVwap.mjs';
test('projected frames retain all indicator values across session boundaries and missing reference data',()=>{
 const five=Array.from({length:500},(_,i)=>({...rows[i],ts:end-(500-i)*300000}));
 for(const input of [five,[],five.filter((_,i)=>i!==490)]){
  const reference=commonVwap(input,end);
  for(const minutes of [1,3,5,15,30,60,120,240,360,1440]){
   const interval=minutes*60000,boundary=Math.floor(end/interval)*interval;
   const history=rows.map((c,i)=>({...c,ts:boundary-(500-i)*interval}));
   const project=b=>applyCommonVwap(b,reference,history,interval,end);
   const normal=computeIndicatorBundle(history);
   const optimized=computeIndicatorBundle(history,{projectAnchors:true});
   assert.ok(Array.isArray(normal.dailyVwap));
   assert.equal(optimized.dailyVwap,null);
   assert.deepEqual(project(optimized),project(normal));
  }
 }
});
