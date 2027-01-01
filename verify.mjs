import {imageOne629,prepare629} from './source/bulk03/v10/src/github/imageOne629.mjs';
import {runHybrid} from './source/bulk03/v10/src/github/hybridScheduler.mjs';
import assert from 'node:assert/strict';
import {gunzipSync,inflateSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
assert.equal(typeof runHybrid,'function');
for(const name of ['1_BUY','2_SELL','3_SELL']){
 const {monitor:m}=JSON.parse(gunzipSync(readFileSync('fixtures/'+name+'.json.gz')));
 const before=JSON.stringify(m), chart=m.report.charts[0],d=m.decision;
 const prepared=prepare629(chart,d,'BTCUSD');
 assert.equal(prepared.panels[3].zoneLane,'WAIT');
 assert.equal(prepared.panels[2].signal,d.action);
 const render=async on=>Buffer.from(await imageOne629(chart,d,'BTCUSD',on,()=>assert.fail('fallback')));
 const png=await render(true);
 assert.equal(png.readUInt32BE(16),2160);assert.equal(png.readUInt32BE(20),5310);
 assert.equal(before,JSON.stringify(m));
 if(name==='1_BUY'){
  const off=await render(false);assert(!off.equals(png));
  assert.equal(await imageOne629({...chart,pageNumber:2},d,'BTCUSD',true,()=>42),42);
  const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  for(let i=0;i<11;i++){
   let hits=0;
   const x0=i?((i-1)%2)*1080:0,y0=i?1260+Math.floor((i-1)/2)*810:0;
   for(let y=y0+(i?90:160);y<y0+(i?750:1010);y++)for(let x=x0;x<x0+(i?720:1800);x++){
    const n=raw.readUIntBE(y*6481+1+x*3,3);
    if([0x84e5a9,0xff9696,0xffe091].includes(n))hits++;
   }
   assert(hits>0,'panel '+i);
  }
 }
}
console.log('11 panels PASS, BUY/SELL WAIT, OFF, original signal and page 2 preserved');
