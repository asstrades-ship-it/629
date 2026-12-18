import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const {scheduledReport629}=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {scheduledReport629};').toString('base64'));
test('retest caption uses actual WAIT reasons and signal close, without repeated retest',()=>{
 const nowMs=Date.parse('2026-12-18T14:06:00+05:30');
 for(const active of [false,true]){
 const page={frame:'5m',strategy:'WMA12 CLOSE',active,current:44635,reasons:['No fresh crossover','Choppy market','1m EMA21C Support 44865.39']};
 const r=scheduledReport629({page,decision:{action:'WAIT'},charts:[{page,summary:[]}],events:[{frame:'5m',close:nowMs-60000,message:'RETEST_SELL'}],settings:{alerts:['retest'],alertFrames:['5m']},tf:'5m',nowMs});
 const c=r.charts[0].caption;
 assert.match(c,/Signal 5m close: 44635.00/);
 assert.equal(c.includes('WAIT REASON: No fresh crossover / Choppy market'),!active);
 assert.ok(!c.includes('CONFIRMED RETEST IST'));
 assert.ok(!c.includes('44865.39'));
 assert.match(c,/INFORMATION ONLY — NOT ENTRY/);
 assert.deepEqual(r.messages,[]);
 }
});
