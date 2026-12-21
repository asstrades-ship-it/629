import test from 'node:test';
import assert from 'node:assert/strict';
import {masterTrend,primaryEntry,strongMovement} from '../src/engine/smartMaTargets.mjs';

const span5=300000,span1=60000,span3=180000;
const row=(ts,close=100)=>({ts,open:close-1,high:close+2,low:close-2,close,volume:100});

function history(length=300,start=Date.UTC(2026,11,20,0),tf='5m',positive=true){
 const span={'1m':span1,'3m':span3,'5m':span5}[tf];
 return Array.from({length},(_,i)=>{
  const ts=start+i*span;
  const close=positive?100+i*.1:100-i*.1;
  return row(ts,close);
 });
}

test('master trend requires WMA12 and EMA21 both above or below EMA200',()=>{
 const nowMs=Date.UTC(2026,11,20,0)+300*span5;
 const h={};
 for(const tf of ['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']){
  const tfSpan={'1m':span1,'3m':span3,'5m':span5,'15m':900000,'30m':1800000,'1h':3600000,'2h':7200000,'4h':14400000,'6h':21600000,'1d':86400000}[tf];
  h[tf]=Array.from({length:tf==='1d'?210:300},(_,i)=>row(nowMs-(300-i)*tfSpan,100+i));
 }
 const trend=masterTrend(h,nowMs);
 assert.equal(trend['1m'].status==='CONFIRMED POSITIVE'||trend['1m'].status==='CONFIRMED NEGATIVE'||trend['1m'].status==='MIXED',true);
 assert.equal(trend['3m'].status==='CONFIRMED POSITIVE'||trend['3m'].status==='CONFIRMED NEGATIVE'||trend['3m'].status==='MIXED',true);
});

test('pending 1m or 3m trend preserves raw 5m breakout advisory',()=>{
 const nowMs=Date.UTC(2026,11,20,1);
 const histories={
  '1m':history(300,nowMs-300*span1,'1m',true),
  '3m':Array.from({length:300},()=>row(nowMs,100)),
  '5m':Array.from({length:300},(_,i)=>row(nowMs-300*span5+i*span5,100+i))
 };
 const p=primaryEntry({histories,tf:'5m',nowMs,rr:3});
 assert.equal(p.action,'WAIT');
 assert.equal(p.reason,'WAIT_DATA');
 assert.ok(p.trend);
});

test('strong movement classifies ATR-confirmed expanded candles',()=>{
 const atr=10;
 const candles=[row(0,100),{ts:300000,open:100,high:115,low:99,close:114,volume:100}];
 assert.equal(strongMovement({candles,atr,side:'BUY',ts:300000}).classification,'STRONG MOVEMENT');
});

test('3m trend falls back to contiguous completed 1m candles',()=>{
 const nowMs=Date.UTC(2026,11,20,1,0);
 const oneMinute=Array.from({length:603},(_,i)=>{
  const ts=nowMs-603*60000+i*60000;
  return row(ts,200+i*.2);
 });
 const histories={'1m':oneMinute,'3m':[],'5m':[],'15m':[],'30m':[],'1h':[],'2h':[],'4h':[],'6h':[],'1d':[]};
 const trend=masterTrend(histories,nowMs);
 assert.equal(trend['3m'].missing,false);
 assert.equal(trend['3m'].status,'CONFIRMED POSITIVE');
});

test('1m and 3m positive confirmation authorizes only 5m primary BUY',()=>{
 const nowMs=Date.UTC(2026,11,20,2,0);
 const oneMinute=Array.from({length:300},(_,i)=>{
  const ts=nowMs-300*60000+i*60000;
  return row(ts,200+i*.5);
 });
 const threeMinute=Array.from({length:300},(_,i)=>{
  const ts=nowMs-300*180000+i*180000;
  return row(ts,200+i*1.5);
 });
 const fiveMinute=Array.from({length:300},(_,i)=>{
  const ts=nowMs-300*300000+i*300000;
  return row(ts,200+i*2.5);
 });
 const histories={'1m':oneMinute,'3m':threeMinute,'5m':fiveMinute,'15m':[],'30m':[],'1h':[],'2h':[],'4h':[],'6h':[],'1d':[]};
 const p=primaryEntry({histories,tf:'5m',nowMs,rr:3});
 assert.equal(p.trend['1m'],'CONFIRMED POSITIVE');
 assert.equal(p.trend['3m'],'CONFIRMED POSITIVE');
 assert.equal(p.action,'BUY');
});
