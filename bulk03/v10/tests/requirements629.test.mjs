import test from 'node:test';
import assert from 'node:assert/strict';
import {MARKETS,DEFAULT_INDICATOR_TOGGLES} from '../src/core/constants.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {STATUS_TFS} from '../src/engine/mtfStatus.mjs';
import {calcWma,calcEma,computeIndicatorBundle} from '../src/engine/indicators.mjs';
import {hlcOverlays,overlayPreferences} from '../src/engine/hlc.mjs';
import {getDailySessionStartMs} from '../src/core/istTime.mjs';
import {monitorSettings,HD_INDICATORS} from '../src/github/telegramMonitor.mjs';

const expectedFrames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
const expectedIndicators=['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC'];

test('BTCUSD is the only default market; ETHUSD and other markets remain selectable',()=>{
 assert.deepEqual(monitorSettings().markets,['BTCUSD']);
 assert.ok(MARKETS.includes('ETHUSD'));
 assert.ok(MARKETS.includes('SOLUSD'));
 assert.deepEqual(monitorSettings(JSON.stringify({markets:['ETHUSD']})).markets,['ETHUSD']);
});

test('all ten approved chart and alert timeframes remain available',()=>{
 assert.deepEqual(STATUS_TFS,expectedFrames);
 assert.deepEqual(monitorSettings().frames,expectedFrames);
 assert.deepEqual(monitorSettings().alertFrames,expectedFrames);
 for(const tf of expectedFrames)assert.ok(RESOLUTION_MS[tf]>0,tf);
});

test('fourteen HD lines remain available with ten default selections and saved visibility is preserved',()=>{
 assert.deepEqual(HD_INDICATORS,expectedIndicators);
 const enabled=['WMA12H','WMA12C','WMA12L','EMA21C','EMA50C','WMA144H','WMA144C','WMA144L','EMA200C','VWAPC'];
 assert.deepEqual(monitorSettings().indicators,enabled);
 const prefs=overlayPreferences(Object.fromEntries(expectedIndicators.map(k=>[k,{}])));
 assert.deepEqual(expectedIndicators.filter(k=>prefs[k].enabled),enabled);
 assert.equal(Object.keys(DEFAULT_INDICATOR_TOGGLES).length,14);
 assert.deepEqual(monitorSettings(JSON.stringify({indicators:['EMA21C','WMA12H']})).indicators,['EMA21C','WMA12H']);
});

test('WMA HIGH/LOW and EMA21/50/200 CLOSE plus session VWAP CLOSE use exact completed candle inputs',()=>{
 const session=getDailySessionStartMs(Date.UTC(2026,11,22,12));
 const rows=Array.from({length:240},(_,i)=>{
  const close=100+i*.25;
  return {ts:session+i*300000,open:close-.2,high:close+2+(i%3),low:close-2-(i%2),close,volume:10+(i%7)};
 });
 const bundle=computeIndicatorBundle(rows);
 const overlays=hlcOverlays(rows,bundle,{span:300000,sessionRows:rows});
 assert.deepEqual(overlays.WMA12H.values,calcWma(rows.map(c=>c.high),12));
 assert.deepEqual(overlays.WMA12L.values,calcWma(rows.map(c=>c.low),12));
 assert.deepEqual(overlays.EMA21C.values,calcEma(rows.map(c=>c.close),21));
 assert.deepEqual(overlays.EMA50C.values,calcEma(rows.map(c=>c.close),50));
 assert.deepEqual(overlays.EMA200C.values,calcEma(rows.map(c=>c.close),200));
 const pv=rows.reduce((n,c)=>n+c.close*c.volume,0);
 const volume=rows.reduce((n,c)=>n+c.volume,0);
 assert.equal(overlays.VWAPC.values.at(-1),pv/volume);
 const saved=overlayPreferences(overlays,{WMA12H:{enabled:false,width:4},EMA21C:{enabled:true,width:3}});
 assert.equal(saved.WMA12H.enabled,false);
 assert.equal(saved.WMA12H.width,4);
 assert.equal(saved.EMA21C.enabled,true);
 assert.equal(saved.EMA21C.width,3);
});

test('all fourteen configured indicator families calculate on complete native candles',()=>{
 const session=getDailySessionStartMs(Date.UTC(2026,11,22,12));
 const rows=Array.from({length:240},(_,i)=>{
  const close=100+i*.25;
  return {ts:session+i*300000,open:close-.2,high:close+2+(i%3),low:close-2-(i%2),close,volume:10+(i%7)};
 });
 const b=computeIndicatorBundle(rows);
 for(const [name,series] of Object.entries({
  WMA12:b.wma12,WMA144:b.wma144,EMA21:b.ema21,EMA50:b.ema50,EMA200:b.ema200,
  DAILY_VWAP:b.dailyVwap,AVWAP15m:b.avwap15m,AVWAP1H:b.avwap1h,AVWAP4H:b.avwap4h,
  RSI14:b.rsi14,ADX14:b.adx14,ATR14:b.atr14,VOLUME_MA20:b.volSma20,VOLUME_EMA20:b.volEma20
 }))assert.ok(Number.isFinite(series.at(-1)),name+' should have a finite closed-candle value');
 const orb=b.orbByIndex.at(-1);
 assert.ok(orb&&Number.isFinite(orb.high)&&Number.isFinite(orb.low),'ORB should expose completed session range');
});
