import test from 'node:test';
import assert from 'node:assert/strict';
import {singleTelegramReport629} from '../src/github/telegramText629.mjs';
import {reportParts} from '../src/github/reportPlan.mjs';
const now=Date.UTC(2026,11,25,13,55);
for(const action of ['BUY','SELL'])test(action+' one approved text with essential fields, even with long context',()=>{
 const plan={side:action,entry:49747.5,stop:49500,target:50500,closed:now,frame:'5m',reason:'WMA12_CLOSE_BREAKOUT'};
 const out=reportParts({market:'BTCUSD',decision:{action,plan},charts:[{pageNumber:1,caption:'Image 1 • Main Chart'}],events:Array.from({length:150},(_,i)=>({frame:'5m',close:now,message:'DETAIL '+i+' '+('x'.repeat(50))})),frame:'5m',nowMs:now});
 assert.equal(out.messages.length,1);assert.ok(out.messages[0].length<=3900);
 for(const label of ['FRESH '+action,'Entry: 49747.50','SL: 49500.00','Target: 50500.00','Candle close:','Auto orders OFF'])assert.ok(out.messages[0].includes(label),label);
 assert.equal(out.charts.length,1);assert.equal(out.charts[0].pageNumber,1);
 assert.ok(!out.messages[0].includes('| PART'));
});
test('WAIT remains silent and text OFF remains silent',()=>{
 const out=reportParts({decision:{action:'WAIT'},charts:[{pageNumber:1}],frame:'5m',nowMs:now});assert.equal(out.silent,true);assert.equal(out.messages.length,0);
 const off=reportParts({decision:{action:'BUY',plan:{side:'BUY',entry:10,stop:9,target:13,closed:now,frame:'5m'}},charts:[{pageNumber:1,caption:'Image 1'}],frame:'5m',nowMs:now,textEnabled:false});assert.equal(off.messages.length,0);assert.equal(off.charts.length,1);
});
test('single report bounds and preserves test heading, no broken Unicode',()=>{
 const [m]=singleTelegramReport629('RESEARCH TEST — NOT A LIVE SIGNAL','BTCUSD','x'.repeat(3780)+'🙂'.repeat(300));
 assert.ok(m.length<=3900);assert.ok(m.startsWith('RESEARCH TEST — NOT A LIVE SIGNAL'));assert.ok(!m.includes('| PART'));assert.ok(!/\uD800(?![\uDC00-\uDFFF])/.test(m));
});
