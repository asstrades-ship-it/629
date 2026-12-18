import test from 'node:test';
import assert from 'node:assert/strict';
import {savePreset,archivePreset,setPrimary} from './savedPresets.mjs';
import {normalizeModes,validateModes,INDICATORS} from './indicatorModes.mjs';
import {sizeNetTrade} from './backtester.mjs';
test('preset deduplication is independent of object key order',()=>{
 const a=savePreset([],{id:'a',name:'Original',settings:{x:1,y:2}});
 const b=savePreset(a.records,{id:'b',name:'Copy',settings:{y:2,x:1}});
 assert.equal(b.duplicate,true);assert.equal(b.records.length,1);assert.equal(b.id,'a');
});
test('different configurations preserve source and disable alerts',()=>{
 const a=savePreset([],{id:'a',name:'MA',settings:{x:1}});
 const b=savePreset(a.records,{id:'b',name:'MA',source:'V6',settings:{x:2}});
 assert.equal(b.preset.name,'MA (V6)');assert.equal(b.preset.liveAlerts,false);
});
test('primary limit and archive release',()=>{
 let rows=[];for(const id of ['a','b','c'])rows=savePreset(rows,{id,name:id,settings:{id}}).records;
 rows=setPrimary(setPrimary(rows,'a'),'b');assert.throws(()=>setPrimary(rows,'c'),/PRIMARY_LIMIT/);
 rows=archivePreset(rows,'a');assert.equal(setPrimary(rows,'c').filter(r=>r.primary).length,2);
});
test('indicator defaults and required guards',()=>{
 assert.equal(Object.keys(normalizeModes()).length,INDICATORS.length);
 assert.ok(Object.values(normalizeModes()).every(x=>x==='DISPLAY'));
 assert.equal(validateModes({ATR:'OFF'},{required:['ATR']}).ok,false);
 assert.equal(validateModes({RSI:'FILTER'}).ok,false);
 assert.equal(validateModes({VOLUME:'FILTER'},{supportedFilters:['VOLUME']}).ok,true);
 assert.throws(()=>normalizeModes({RSI:'UNKNOWN'}),/INVALID_INDICATOR_MODE/);
});
const spec={feeRate:.0005,slippagePct:.0002,tickSize:.5,contractSizeUsd:.001,marginRate:.05,lotSize:1};
const params={entry:44000,budget:500,capital:10000,spec,fx:85,rr:3};
test('invalid stops rejected even when fees create positive nominal loss',()=>{
 for(const [side,stop] of [['LONG',44000],['LONG',44000.5],['SHORT',43999.5],['SHORT',44000],['LONG',0],['OTHER',43000]])assert.equal(sizeNetTrade({...params,side,stop}),null);
});
test('valid directional stops retain net target direction',()=>{
 assert.ok(sizeNetTrade({...params,side:'LONG',stop:43500}).target>44000);
 assert.ok(sizeNetTrade({...params,side:'SHORT',stop:44500}).target<44000);
});
