
import test from 'node:test';
import assert from 'node:assert/strict';
import {freshMaRetests629,maRetests629} from '../src/github/maRetest629.mjs';

for(const side of ['BUY','SELL'])
test('Continuous retest and fresh rearm '+side,()=>{
 const rows=[0,1,2,3,4].map(i=>({
  ts:i*60000,
  open:side==='BUY'?105:95,
  close:side==='BUY'?104+i:96-i,
  low:side==='BUY'?([0,3].includes(i)?102:99):90,
  high:side==='SELL'?([0,3].includes(i)?98:101):115
 }));

 const o={WMA12C:{values:rows.map(()=>100)}};
 const f=i=>freshMaRetests629(rows,o,['WMA12C'],i,60000,300000).length;

 assert.equal(f(1),1);
 assert.equal(f(2),0);
 assert.equal(f(3),0);
 assert.equal(f(4),1);
 assert.equal(maRetests629(rows,o,['WMA12C'],2,60000,300000).length,1);
});
