import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardSnapshot,heikinAshi} from '../src/engine/dashboardSnapshot.mjs';
const candles=Array.from({length:260},(_,i)=>({ts:Date.UTC(2026,11,10)+i*900000,open:100+i,high:103+i,low:99+i,close:102+i,volume:100}));
test('dashboard shared MA HCL, volume and safety',()=>{const d=dashboardSnapshot(candles);assert.equal(d.tf,'15m');assert.equal(d.account,'ASSTRADES');assert.equal(d.telegramLive,false);assert.equal(d.autoOrders,false);assert.ok(d.ma.WMA12H>d.ma.WMA12);assert.ok(d.ma.WMA12>d.ma.WMA12L);assert.equal(d.volumeRatio,1);assert.equal(d.plan.status,'WAIT');assert.equal(d.plan.entry,null);assert.equal(d.previousHigh,candles.at(-2).high);assert.equal(d.series.ema200.at(-1),d.ma.EMA200);});
test('Heikin Ashi is display-only and preserves input',()=>{const before=JSON.stringify(candles);const h=heikinAshi(candles);assert.equal(h.length,candles.length);assert.equal(h[0].close,101);assert.equal(h[0].ts,candles[0].ts);assert.equal(JSON.stringify(candles),before);});
test('insufficient history fails closed',()=>assert.throws(()=>dashboardSnapshot(candles.slice(0,199)),/INSUFFICIENT_WARMUP/));
