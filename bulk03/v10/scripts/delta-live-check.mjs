import assert from 'node:assert/strict';
import {RESOLUTION_MS,validateCandles} from '../src/core/dataValidator.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
import {formatIstTimestamp} from '../src/core/istTime.mjs';

const markets=['BTCUSD','ETHUSD'];
const frames=STATUS_TFS;
const base='https://api.india.delta.exchange/v2/history/candles';
const rows=[];
async function request(url){
 let last;
 for(let attempt=0;attempt<3;attempt++){
  try{
   const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)});
   if(response.status===429||response.status>=500){last=new Error('DELTA_HTTP_'+response.status);await new Promise(r=>setTimeout(r,400*(attempt+1)));continue;}
   assert.equal(response.status,200,'Delta candle endpoint HTTP status');
   const body=await response.json();
   assert.equal(body.success,true,'Delta candle response success');
   assert.ok(Array.isArray(body.result),'Delta result array');
   return body.result;
  }catch(error){last=error;if(attempt<2)await new Promise(r=>setTimeout(r,400*(attempt+1)));}
 }
 throw last??new Error('DELTA_REQUEST_FAILED');
}
for(const market of markets){
 for(const tf of frames){
  const span=RESOLUTION_MS[tf],nowMs=Date.now();
  const end=Math.floor(nowMs/span)*span;
  const start=end-4*span;
  const url=new URL(base);
  url.searchParams.set('resolution',tf);
  url.searchParams.set('symbol',market);
  url.searchParams.set('start',String(Math.floor(start/1000)));
  url.searchParams.set('end',String(Math.floor(end/1000)));
  const raw=await request(url);
  const completed=raw.map(c=>({
   ts:Number(c.time)*1000,open:Number(c.open),high:Number(c.high),
   low:Number(c.low),close:Number(c.close),volume:Number(c.volume)
  })).filter(c=>Number.isFinite(c.ts)&&c.ts+span<=nowMs)
    .sort((a,b)=>a.ts-b.ts);
  const checked=validateCandles(completed,{timeframe:tf,nowMs,maxStaleMs:span*3,requireClosed:true});
  assert.equal(checked.ok,true,market+' '+tf+' candles: '+checked.reason);
  const candle=checked.candles.at(-1);
  const closedAt=candle.ts+span;
  assert.ok(closedAt<=nowMs,market+' '+tf+' must be closed');
  assert.equal(candle.ts%span,0,market+' '+tf+' open timestamp alignment');
  const openedAtIST=formatIstTimestamp(candle.ts);
  const closedAtIST=formatIstTimestamp(closedAt);
  assert.ok(openedAtIST.endsWith('IST')&&closedAtIST.endsWith('IST'));
  rows.push({market,tf,open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:candle.volume,
   candleOpenUnix:Math.floor(candle.ts/1000),candleOpenIST:openedAtIST,
   candleClosedUnix:Math.floor(closedAt/1000),candleClosedIST:closedAtIST});
 }
}
assert.equal(rows.length,20);
for(const row of rows)console.log(JSON.stringify(row));
console.log('DELTA_LIVE_CANDLES_PASS '+rows.length+' read-only BTCUSD/ETHUSD timeframe checks; no orders or notifications.');
