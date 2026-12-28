import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {workerChartPng} from './workerChartPng.mjs';
test('valid candle PNG',async()=>{
 const p=Buffer.from(await workerChartPng({candles:[{open:10,high:12,low:9,close:11},{open:11,high:12,low:8,close:9}]}));
 assert.equal(p.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(p.readUInt32BE(16),720);assert.equal(p.readUInt32BE(20),540);
 const n=p.readUInt32BE(33);assert.equal(p.toString('ascii',37,41),'IDAT');
 assert.equal(inflateSync(p.subarray(41,41+n)).length,(720*3+1)*540);
});
test('invalid candle rejected',async()=>assert.rejects(workerChartPng({candles:[]}),/INVALID_CHART/));

test('compact four-panel PNG dimensions and pixels',async()=>{
 const panel={tf:'5m',direction:'LONG',signal:'WAIT',candles:[{open:10,high:12,low:9,close:11},{open:11,high:12,low:8,close:9}],overlays:{EMA50C:{values:[10,10],color:'#008000'},EMA200C:{values:[8,8],color:'#FF00FF'}}};
 const p=Buffer.from(await workerChartPng({compact:true,panels:['1m','3m','5m','15m'].map(tf=>({...panel,tf}))}));
 assert.equal(p.readUInt32BE(16),1440);assert.equal(p.readUInt32BE(20),1080);
 const raw=inflateSync(p.subarray(41,41+p.readUInt32BE(33)));
 assert.equal(raw.length,(1440*3+1)*1080);
 for(const [x,y] of [[66,5],[786,5],[66,545],[786,545]])assert.deepEqual([...raw.subarray(y*(1440*3+1)+1+x*3,y*(1440*3+1)+4+x*3)],[0,0,255]);
});

test('compact MTF event image supports all ten timeframe panels',async()=>{
 const panel={tf:'5m',candles:[{open:10,high:12,low:9,close:11},{open:11,high:12,low:8,close:9}],overlays:{}};
 const png=Buffer.from(await workerChartPng({compact:true,mtfEvent:true,panels:['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'].map(tf=>({...panel,tf}))}));
 assert.equal(png.readUInt32BE(16),1440);
 assert.equal(png.readUInt32BE(20),2700);
});

test('HD report requires all ten ordered panels and renders at Telegram-safe 2160px width',async()=>{
 const names=['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC'];
 const panel={candles:[{open:10,high:12,low:9,close:11,ts:1},{open:11,high:12,low:8,close:9,ts:2}],overlays:Object.fromEntries(names.map(name=>[name,{enabled:true,style:'solid',color:'#008000',values:[10,9]}]))};
 const timeframes=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
 const png=Buffer.from(await workerChartPng({compact:true,hd:true,panels:timeframes.map(tf=>({...panel,tf}))}));
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2160,4050]);
 assert.ok(png.length<10_000_000);
 const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
 const blankRow=75*(2160*3+1);
 assert.deepEqual([...raw.subarray(blankRow+1,blankRow+4)],[255,255,255]);
 await assert.rejects(workerChartPng({compact:true,hd:true,panels:timeframes.slice(1).map(tf=>({...panel,tf}))}),/INVALID_HD_LAYOUT/);
});

test('Image 1 uses ten price-ladder panels at HD dimensions without switching to Image 2',async()=>{
 const panels=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'].map(tf=>({tf,candles:[{open:10,high:12,low:9,close:11}],overlays:{WMA12H:{enabled:true,color:'#008000',values:[12]}}}));
 const png=Buffer.from(await workerChartPng({pageNumber:1,compact:true,panels}));
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2160,4050]);
 assert.ok(png.length<10000000);
});

test('approved status palette identical for compact Image 1 and HD Image 2',async()=>{
 const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
 const states=[['BUY','LONG',[0,0,255]],['SELL','SHORT',[255,0,0]],['HOLD','MIXED',[0,128,0]],['WAIT','MIXED',[255,215,0]],['MIXED','MIXED',[126,34,206]]];
 const panels=frames.map((tf,i)=>{const [signal,direction]=states[i%states.length];return {tf,signal,direction,holdSide:'SELL',candles:[{open:10,high:12,low:9,close:11}],overlays:{}};});
 for(const pageNumber of [1,2]){
  const png=Buffer.from(await workerChartPng({pageNumber,compact:true,hd:pageNumber===2,panels}));
  const width=png.readUInt32BE(16),raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  for(let i=0;i<10;i++){
   const x=Math.round((i%2*720+171)*1.5),y=Math.round((Math.floor(i/2)*540+5)*1.5);
   const offset=y*(width*3+1)+1+x*3;
   assert.deepEqual([...raw.subarray(offset,offset+3)],states[i%states.length][2],pageNumber+':'+frames[i]);
   if(panels[i].direction==='MIXED'){
    const mix=y*(width*3+1)+1+Math.round((i%2*720+66)*1.5)*3;
    assert.deepEqual([...raw.subarray(mix,mix+3)],[126,34,206]);
   }
  }
 }
});
