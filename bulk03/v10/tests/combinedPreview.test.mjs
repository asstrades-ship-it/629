import test from 'node:test';
import assert from 'node:assert/strict';
import {combinedPreview} from '../src/github/combinedPreview.mjs';
const nowMs=Date.UTC(2026,11,13,12,0);
const spans={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000};
const fetchFn=async url=>{const u=new URL(url),span=spans[u.searchParams.get('resolution')],end=Math.floor(nowMs/span)*span;return {ok:true,json:async()=>({success:true,result:Array.from({length:260},(_,i)=>({time:(end-(260-i)*span)/1000,open:100+i,high:103+i,low:99+i,close:102+i,volume:100}))})}};
test('combined preview shares real close and indicator values across chart types',async()=>{const a=await combinedPreview({fetchFn,nowMs}),b=await combinedPreview({fetchFn,nowMs,chartType:'ha'});assert.equal(a.snapshot.tf,'15m');assert.equal(a.text,b.text);assert.equal(a.chart.candles.length,60);assert.equal(a.chart.series.ema200.at(-1),a.snapshot.ma.EMA200);assert.equal(a.chart.candles.at(-1).close,a.snapshot.candle.close);assert.notEqual(b.chart.candles.at(-1).close,b.snapshot.candle.close);assert.equal(a.liveDelivery,false);assert.match(a.text,/Live delivery OFF/);});
test('failed upstream cannot produce alert',async()=>assert.rejects(combinedPreview({nowMs,fetchFn:async()=>({ok:false,status:403})}),/UPSTREAM_HTTP_403/));
test('reject invalid chart type',async()=>assert.rejects(combinedPreview({chartType:'invalid',fetchFn,nowMs}),/INVALID_SETTINGS/));

test('explicit unsuccessful Delta response rejected',async()=>assert.rejects(combinedPreview({nowMs,fetchFn:async()=>({ok:true,json:async()=>({success:false,result:[]})})}),/INVALID_OR_STALE_HISTORY/));
test('malformed Delta result rejected',async()=>assert.rejects(combinedPreview({nowMs,fetchFn:async()=>({ok:true,json:async()=>({success:true,result:null})})}),/INVALID_OR_STALE_HISTORY/));
