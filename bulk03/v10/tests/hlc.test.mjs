import test from 'node:test';
import assert from 'node:assert/strict';
import {hlcOverlays,overlayPreferences} from '../src/engine/hlc.mjs';
const candles=Array.from({length:260},(_,i)=>({ts:Date.UTC(2026,11,13)+i*900000,open:100+i,high:104+i,low:98+i,close:102+i,volume:100}));
test('19 overlays with ordered HLC values',()=>{const o=hlcOverlays(candles);assert.equal(Object.keys(o).length,19);for(const n of ['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP']){assert.ok(o[n+'H'].values.at(-1)>o[n+'C'].values.at(-1));assert.ok(o[n+'C'].values.at(-1)>o[n+'L'].values.at(-1));}});
test('independent visibility width and style',()=>{const p=overlayPreferences(hlcOverlays(candles),{EMA50H:{enabled:true,width:5,style:'solid'},EMA50L:{enabled:false,width:99}});assert.equal(p.EMA50H.enabled,true);assert.equal(p.EMA50H.width,5);assert.equal(p.EMA50H.style,'solid');assert.equal(p.EMA50L.enabled,false);assert.equal(p.EMA50L.width,3);assert.equal(p.WMA12H.enabled,false);});
test('EMA50 preserves the requested original green',()=>assert.equal(hlcOverlays(candles).EMA50C.color,'#008000'));
