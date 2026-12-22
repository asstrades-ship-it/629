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
 for(const [x,y] of [[66,5],[786,5],[66,545],[786,545]])assert.deepEqual([...raw.subarray(y*(1440*3+1)+1+x*3,y*(1440*3+1)+4+x*3)],[20,120,65]);
});

test('compact MTF event image supports all ten timeframe panels',async()=>{
 const panel={tf:'5m',candles:[{open:10,high:12,low:9,close:11},{open:11,high:12,low:8,close:9}],overlays:{}};
 const png=Buffer.from(await workerChartPng({compact:true,mtfEvent:true,panels:['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'].map(tf=>({...panel,tf}))}));
 assert.equal(png.readUInt32BE(16),1440);
 assert.equal(png.readUInt32BE(20),2700);
});
