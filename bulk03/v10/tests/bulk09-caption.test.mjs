import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const {scheduledReport629}=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {scheduledReport629};').toString('base64'));
test('3m retest caption distinguishes WAIT and HOLD without entry message',()=>{
 const nowMs=Date.parse('2026-12-18T13:28:00+05:30');
 for(const active of [false,true]){
 const page={frame:'5m',strategy:'WMA12 CLOSE',active};
 const r=scheduledReport629({page,decision:{action:'WAIT'},charts:[{page,summary:[]}],events:[{frame:'3m',close:nowMs-60000,message:'RETEST_SELL'}],settings:{alerts:['retest'],alertFrames:['3m']},tf:'5m',nowMs});
 assert.match(r.charts[0].caption,/629 BTCUSD \| WMA12 CLOSE\n🔴 3m — SELL RETEST CONFIRMED\n🕒 Candle close: 13:27 IST/);
 assert.ok(r.charts[0].caption.includes(active?'HOLD / NO NEW ENTRY':'WAIT / NO ENTRY'));
 assert.match(r.charts[0].caption,/INFORMATION ONLY — NOT ENTRY/);
 assert.deepEqual(r.messages,[]);
 }
});
