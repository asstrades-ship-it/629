import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateStrategySignal} from '../src/engine/strategies26.mjs';
import {STRATEGIES_26} from '../src/core/constants.mjs';
import {reportPlan} from '../src/github/reportPlan.mjs';
import {readFileSync} from 'node:fs';
for(const {id,name} of STRATEGIES_26)test(id+' '+name+' direction and neutral',()=>{
 for(const d of [1,-1,0]){
  const line=n=>[100,100+n*d];
  const ctx={i:1,candles:[{ts:300000,close:100,high:101,low:99},{ts:600000,close:100+10*d,high:112,low:88}],
   wma12:line(5),wma144:line(0),ema21:line(4),ema50:line(3),ema200:line(0),
   dailyVwap:line(2),avwap15m:line(6),avwap1h:line(4),avwap4h:line(2),
   orb:{high:102,low:98},retestState:{confirmed:!!d,direction:d>0?'LONG':'SHORT'}};
  assert.equal(evaluateStrategySignal(id,ctx).action,['SELL','WAIT','BUY'][d+1]);
 }
});
test('monitor barriers and reversal, stop first',()=>{
 const previous={side:'BUY',frame:'5m',closed:300000,stop:95,target:115};
 for(const [low,high,action] of [[90,116,'SL'],[96,116,'TARGET'],[96,110,'EXIT']]){
  assert.equal(reportPlan({previous,frame:'5m',rows:[{ts:300000,low,high,close:99}],signal:{action:'SELL'}}).action,action);
 }
});
test('browser and worker sources match',()=>{
 for(const path of ['engine/backtester','engine/indicators','engine/strategies26','engine/studies','engine/selection','engine/volumeFilter','core/dataValidator']){
  const read=prefix=>readFileSync(new URL(prefix+path+'.mjs',import.meta.url),'utf8');
  assert.equal(read('../src/'),read('../../../v10-assets/'));
 }
});
import {chartKey,completedIndicators} from '../../../v10-assets/dashboard.mjs';
import {hlcOverlays} from '../src/engine/hlc.mjs';
import {computeIndicatorBundle} from '../src/engine/indicators.mjs';
import {studyLines,sessionStudies,quietTime,consensus} from '../src/engine/studies.mjs';
import {volumeStrength} from '../src/github/volumeStrength.mjs';
test('all 22 price lines and 5 studies match with an unfinished spike',()=>{
 const rows=Array.from({length:500},(_,i)=>({ts:i*300000,open:101,low:98,high:104,close:100+i%4,volume:100+i%8}));
 const b=computeIndicatorBundle(rows);
 const ui=completedIndicators([...rows.map(({ts,open,low,high,close,volume})=>({t:ts,o:open,h:high,l:low,c:close,v:volume})),{t:150000000,c:99999}],300000,150000001);
 const o={...hlcOverlays(rows,b),...studyLines(b)};
 assert.equal(Object.keys(o).length,22);
 for(const [key,line] of Object.entries(o))assert.deepEqual(ui[chartKey(key)],[...line.values,null]);
 for(const key of ['rsi14','atr14','adx14','volSma20','volEma20'])assert.deepEqual(ui[key],[...b[key],null]);
});
test('session levels, volume thresholds, night and conflict guards',()=>{
 const now=Date.UTC(2026,0,1),day=86400000;
 const days=Array.from({length:365},(_,i)=>({ts:now+(i-365)*day,open:100,high:120,low:90,close:105}));
 const data=sessionStudies({'1d':days},now);
 for(const period of ['D','W','M','Y'])assert.equal(data.cpr[period].pivot,105);
 assert.equal(data.fib[.5],105);
 assert.equal(sessionStudies({'1d':days.slice(1)},now).cpr.Y,null);
 for(const [volume,want] of [[79,'WEAK'],[80,'NORMAL'],[120,'STRONG'],[150,'VERY_STRONG']]){
  const rows=Array.from({length:21},(_,i)=>({ts:i*60000,volume:i===20?volume:100}));
  assert.equal(volumeStrength(rows,{tf:'1m',nowMs:21*60000}).strength,want);
 }
 const night={night:true,nightStart:'22:00',nightEnd:'06:00'};
 assert.equal(quietTime(night,now),true);
 assert.equal(quietTime(night,now+1800000),false);
 assert.equal(consensus([{action:'SELL'},{action:'BUY'}]).action,'WAIT');
});
