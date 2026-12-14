import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {workerChartPng} from './workerChartPng.mjs';
test('valid candle PNG',async()=>{
 const p=Buffer.from(await workerChartPng({candles:[{open:10,high:12,low:9,close:11},{open:11,high:12,low:8,close:9}]}));
 assert.equal(p.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(p.readUInt32BE(16),720);assert.equal(p.readUInt32BE(20),420);
 const n=p.readUInt32BE(33);assert.equal(p.toString('ascii',37,41),'IDAT');
 assert.equal(inflateSync(p.subarray(41,41+n)).length,(720*3+1)*420);
});
test('invalid candle rejected',async()=>assert.rejects(workerChartPng({candles:[]}),/INVALID_CHART/));
