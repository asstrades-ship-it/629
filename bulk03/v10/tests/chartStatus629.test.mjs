import test from 'node:test';
import assert from 'node:assert/strict';
import {chartStatus629,chartMaTrend629,chartCrosses629,exactMarkerIndex629} from '../src/github/chartStatus629.mjs';
const bar={ts:1800000000000,close:100},span=300000,closed=bar.ts+span;
const plan={side:'BUY',frame:'5m',closed,entry:100,stop:95,target:115,entryType:'STRONG_LONG'};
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
 assert.equal(chartMaTrend629(o),'LONG');o.WMA144C.values=[80];assert.equal(chartMaTrend629(o),'MIXED');
 const rows=[{ts:bar.ts,close:99},{ts:bar.ts+span,close:101}];
 const crosses=chartCrosses629(rows,{WMA12C:{values:[100,100]},VWAPC:{values:[100,100]}},span);
 assert.equal(crosses.length,2);assert.ok(crosses.every(e=>e.closedAt===closed+span&&e.fresh));
});
