import test from 'node:test';
import assert from 'node:assert/strict';
import {chartStatus629,chartMaTrend629,chartCrosses629,exactMarkerIndex629,chartNoteLines629,drawChartMarkers629} from '../src/github/chartStatus629.mjs';
const bar={ts:1800000000000,close:100},span=300000,closed=bar.ts+span;
const plan={side:'BUY',frame:'5m',closed,entry:100,stop:95,target:115,risk:5,rr:3,entryType:'STRONG_LONG'};
const status=(x={})=>chartStatus629({frame:'5m',selected:true,bar,span,settings:{},...x});
test('629 real fresh entry, active HOLD and original marker',()=>{
 const fresh=status({decision:{action:'BUY',plan},primary:{action:'BUY'}});
 assert.equal(fresh.entryAuthorized,true);assert.equal(fresh.entryType,'STRONG LONG');
 const hold=status({decision:{action:'WAIT',reason:'HOLD',plan},lastClose:closed});
 assert.equal(hold.signal,'HOLD');assert.equal(hold.signalMarker.side,'BUY');assert.equal(hold.signalMarker.fresh,false);
 const warning=status({decision:{action:'WAIT',reason:'WAIT_FOR_EXIT',plan:{...plan,managementState:'EXIT_WARNING'}}});
 assert.equal(warning.waitReason,'WAIT FOR EXIT');
});
test('629 chart-only candidate never authorizes an entry',()=>{
 const candidate=status({selected:false,primary:{action:'BUY',plan}});
 assert.equal(candidate.signal,'BUY');assert.equal(candidate.entryAuthorized,false);assert.equal(candidate.signalMarker.authorized,false);
 assert.equal(status({selected:false,primary:{action:'WAIT',reason:'NO_PRIMARY_ENTRY'},settings:{trend1m:true}}).signal,'WAIT');
 assert.equal(status({selected:false,eligible:false,primary:{action:'BUY',plan}}).signal,'WAIT');
});
test('629 selected WAIT reason and missed/duplicate entry',()=>{
 assert.equal(status({decision:{action:'WAIT',reason:'NO_SIGNAL'},primary:{action:'WAIT',reason:'NO_PRIMARY_ENTRY'}}).waitReason,'NO FRESH ENTRY SIGNAL');
 assert.equal(status({decision:{action:'WAIT',reason:'NO_SIGNAL'},primary:{action:'BUY',plan}}).waitReason,'NO NEW AUTHORIZED ENTRY');
 assert.equal(status({decision:{action:'WAIT',reason:'LOW_VOLUME',checks:{volumeFilter:'FAIL'}},settings:{volumeFilter:true}}).waitReason,'VOLUME');
 assert.equal(status({decision:{action:'WAIT',reason:'WAIT_DATA',plan},primary:{action:'WAIT'}}).signal,'WAIT');
});
test('629 terminal event on exact candle, not latest candle',()=>{
 const terminal=status({decision:{action:'SL',completedPlan:plan,closed:closed+span,price:95}});
 assert.equal(terminal.terminalMarker.closedAt,closed+span);
 const rows=[bar,{ts:bar.ts+span},{ts:bar.ts+2*span}];
 assert.equal(exactMarkerIndex629(rows,span,terminal.terminalMarker.closedAt),1);
 assert.equal(exactMarkerIndex629(rows,span,closed+1),-1);
});
test('629 all four MA trend versus EMA200 and exact price cross',()=>{
 const o=Object.fromEntries(['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C'].map((k,i)=>[k,{values:[i===4?90:100]}]));
 assert.equal(chartMaTrend629(o,Object.keys(o)),'LONG');o.WMA144C.values=[80];assert.equal(chartMaTrend629(o,Object.keys(o)),'MIXED');
 const rows=[{ts:bar.ts,close:99},{ts:bar.ts+span,close:101}];
 const crosses=chartCrosses629(rows,{WMA12C:{values:[100,100]},VWAPC:{values:[100,100]}},span);
 assert.equal(crosses.length,2);assert.ok(crosses.every(e=>e.closedAt===closed+span&&e.fresh));
});
test('selected trade points and levels use original plan, not chart-only candidate',()=>{
 const active=status({bar:{...bar,close:110},decision:{action:'HOLD',plan}});
 assert.equal(active.points,10);assert.deepEqual(active.tradeLevels,[['ENTRY',100],['T1',105],['T2',110],['TARGET',115],['SL',95]]);
 const short=status({bar:{...bar,close:90},decision:{action:'HOLD',plan:{...plan,side:'SELL'}}});assert.equal(short.points,10);
 const terminal=status({decision:{action:'SL',completedPlan:plan,closed,price:95}});assert.equal(terminal.points,-5);assert.deepEqual(terminal.tradeLevels,[]);
 const candidate=status({selected:false,primary:{action:'BUY',plan}});assert.equal(candidate.points,null);assert.deepEqual(candidate.tradeLevels,[]);
});

test('PATCH28 BUY and SELL distinguish 1R from final target and preserve recorded risk',()=>{
 const buy=status({decision:{action:'HOLD',plan:{...plan,stop:98}}});
 assert.deepEqual(buy.tradeLevels,[['ENTRY',100],['T1',105],['T2',110],['TARGET',115],['SL',98]]);
 const sell=status({decision:{action:'SELL',plan:{...plan,side:'SELL',entryType:'SHORT',stop:105,target:85}}});
 assert.deepEqual(sell.tradeLevels,[['ENTRY',100],['T1',95],['T2',90],['TARGET',85],['SL',105]]);
 assert.match(sell.levelText,/T1 95\.00  T2 90\.00  TARGET 85\.00/);
 const missing=status({decision:{action:'HOLD',plan:{...plan,risk:undefined}}});
 assert.deepEqual(missing.tradeLevels,[['ENTRY',100],['TARGET',115],['SL',95]]);
});
test('PATCH28 compact notes stay within two bounded rows and prioritize retest',()=>{
 const rows=chartNoteLines629('EMA50 HIGH RETEST CONFIRMED '+('PRICE 100 ').repeat(20),'BREAKOUT');
 assert.equal(rows.length,2);
 assert.ok(rows.every(x=>x.length<=74));
 assert.match(rows[0],/^EMA50 HIGH RETEST CONFIRMED/);
 assert.ok(rows[1].endsWith('...'));
 assert.deepEqual(chartNoteLines629('RETEST','BREAK'),['RETEST | BREAK']);
 assert.deepEqual(chartNoteLines629(null,null),[]);
});
test('PATCH28 final target event marker has TG, not T1',()=>{
 const labels=[];
 drawChartMarkers629({p:{terminalMarker:{side:'TARGET',closedAt:closed}},rows:[bar],span,X:()=>40,Y:()=>30,rect:()=>{},label:(x,y,tag)=>labels.push(tag),top:0,plotHeight:100,plotWidth:200});
 assert.deepEqual(labels,['TG']);
});
