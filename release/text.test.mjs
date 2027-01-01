import test from 'node:test';
import assert from 'node:assert/strict';
import {cycleLines629,briefEvents629} from './dualText629.mjs';
const at=Date.parse('2027-01-01T16:30:00Z');
for(const side of ['BUY','SELL']){
 const sign=side==='BUY'?1:-1;
 const plan={side,entry:49075,closed:at-1800000,stop:49075-sign*161.46,risk:161.46,target:49075+sign*484.38};
 for(const action of [side,'HOLD','EXIT','SL','TARGET'])test(side+' '+action,()=>{
  const before=JSON.stringify(plan),price=action==='SL'?plan.stop:action==='TARGET'?plan.target:plan.entry+sign*81;
  const body=cycleLines629('BTCUSD','① WMA',{plan,action,price,closed:at}).join('\n');
  assert.ok(body.includes('49075.00')&&body.includes('21:30')&&body.includes('T3')&&body.includes('FINAL'));
  if(action==='HOLD')assert.match(body,/\+81.00 pts/);
  if(action==='SL')assert.match(body,/-161.46 pts/);
  assert.equal(JSON.stringify(plan),before);
 });
}
test('retests do not imply an entry',()=>{
 const events=['LONG','SHORT','SHORT'].map(side=>({frame:'15m',action:'RETEST',message:'WMA12C RETEST CONFIRMED '+side}));
 assert.deepEqual(briefEvents629(events),['15M RETEST · MIXED']);
});
test('active WMA with inactive Zone',()=>{
 assert.match(cycleLines629('BTCUSD','② MA ZONE',{}).join(''),/WAIT/);
});
for(const side of ['BUY','SELL'])test('Zone '+side+' signed exit with verified target time',()=>{
 const sign=side==='BUY'?1:-1,plan={side,entry:500,stop:500-sign*10,target:500+sign*30,risk:10,closed:at-900000};
 const body=cycleLines629('BTCUSD','Zone',{action:'EXIT',price:500+sign*8,closed:at,plan,hits:{1:at-300000}}).join('\n');
 assert.match(body,/Final \+8.00 pts/);assert.match(body,/T1 .*✅/);assert.match(body,/T2 .*Not Reached/);assert.match(body,/T3 .*Not Reached/);
});
