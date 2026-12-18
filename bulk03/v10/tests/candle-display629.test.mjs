import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const {candleDisplay629,volumeStrength}=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {candleDisplay629,volumeStrength};').toString('base64'));
test('vertical candle wick proportions and direction',()=>{
 for(const [open,close,direction] of [[20,80,'POSITIVE'],[80,20,'NEGATIVE']]){
 const c=candleDisplay629({open,close,high:100,low:0},{status:'OK',ratio:1.5});
 assert.deepEqual([c.upper,c.body,c.lower,c.range,c.direction,c.strength],[.2,.6,.2,100,direction,'V. STRONG']);
 }
 assert.equal(candleDisplay629({open:10,close:10,high:10,low:10}).direction,'WAIT');
 assert.equal(candleDisplay629({open:10,close:20,high:15,low:0}),null);
});
test('volume uses preceding 20 completed bars, excludes forming bar',()=>{
 const rows=Array.from({length:22},(_,i)=>({ts:i*60000,volume:i===20?200:i===21?99999:100}));
 const v=volumeStrength(rows,{tf:'1m',nowMs:21*60000});
 assert.equal(v.ratio,2);assert.equal(candleDisplay629({open:1,close:2,high:3,low:0},v).strength,'EXTREME');
 assert.equal(volumeStrength(rows.slice(10),{tf:'1m',nowMs:21*60000}).status,'WAIT_DATA');
});
