import {commonVwap} from '../engine/commonVwap.mjs';
import {getDailySessionStartMs} from '../core/istTime.mjs';
import {annualHistory} from '../engine/studies.mjs';
import {telegramMonitor} from './telegramMonitor.mjs';
import {strategyDecision} from './strategyDecision.mjs';
import {waitRange,formatWaitRange} from '../engine/waitRange.mjs';
import {collectMaLevels,independentEntries,smartMaPlan} from '../engine/smartMaTargets.mjs';
import {STATUS_TFS,timeframeStatus,statusTransition} from '../engine/mtfStatus.mjs';
import {maCrossovers} from '../engine/mtfCrossovers.mjs';
import {formatMtfEvent} from './mtfAlertScanner.mjs';
import {hlcOverlays,overlayPreferences} from '../engine/hlc.mjs';
import {dashboardSnapshot,heikinAshi} from '../engine/dashboardSnapshot.mjs';
import {dashboardText} from './dashboardText.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
import {calcAtr} from '../engine/indicators.mjs';
export async function combinedPreview({market='BTCUSD',tf='15m',chartType='candle',preferences={},monitorOptions,lastCloses,previousPlan,previousDirection,previousMissed,fetchFn=fetch,nowMs=Date.now()}={}){
 if(!['BTCUSD','ETHUSD','SOLUSD','XRPUSD','XAUTUSD','SLVONUSD','OILUSD'].includes(market)||!['5m','15m','30m','1h'].includes(tf)||!['candle','ha'].includes(chartType))throw Error('INVALID_SETTINGS');
 const load=t=>loadCompletedCandles(t,{market,fetchFn,nowMs});
 const candles=await load(tf),mtf={},histories={[tf]:candles};
 for(const t of STATUS_TFS){try{const c=t===tf?candles:await load(t);histories[t]=c;const atr=calcAtr(c).at(-1),price=c.at(-1).close;mtf[t]={atr,low:price-atr,high:price+atr};}catch{mtf[t]=null;}}
 const snapshot=dashboardSnapshot(candles,{market,tf,mtf});
 const {levels,missing}=collectMaLevels(histories,nowMs);
 const plans=independentEntries(candles,tf,nowMs).map(e=>({...e,...smartMaPlan({...e,atr:snapshot.atr,levels,missing})}));
 const statusLines=STATUS_TFS.map(t=>{const s=timeframeStatus(histories[t],t,nowMs);return t+': '+(s?s.status+' | '+s.price.toFixed(2):'WAIT DATA');});
 const changes=STATUS_TFS.flatMap(t=>{const h=histories[t];if(!h)return [];const s=timeframeStatus(h,t,nowMs),p=timeframeStatus(h.slice(0,-1),t,nowMs-RESOLUTION_MS[t]);return [statusTransition(market,p,s),...maCrossovers(market,t,h,nowMs)].filter(Boolean);});
 const entryMarket=timeframeStatus(candles,tf,nowMs)?.status??'WAIT DATA';
 const ranges=STATUS_TFS.flatMap(t=>{const h=histories[t],s=timeframeStatus(h,t,nowMs);if(!s||!h)return [];const ma=Object.fromEntries(Object.entries(hlcOverlays(h)).filter(([k])=>['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C','VWAP_STANDARD'].includes(k)).map(([k,v])=>[k,v.values.at(-1)]));const r=waitRange({status:s.status,candles:h,ma,tf:t});return r?[r]:[];});
 const planLines=['WMA12C','EMA21C'].map(k=>{const p=plans.find(x=>x.strategy===k);return p?k+' '+p.side+' | Market '+entryMarket+' | Decision '+(['CHOPPY','MIXED','WAIT DATA'].includes(entryMarket)||p.status!=='RESEARCH_CANDIDATE'?'WAIT':'RESEARCH CANDIDATE')+' | Candidate plan '+p.status+' | Entry '+p.entry.toFixed(2)+' | SL '+p.sl.toFixed(2)+' | '+p.fixed.map(x=>x.rr+'R '+x.price.toFixed(2)).join(' | ')+' | Next MA '+(p.nearestObstacle? p.nearestObstacle.tf+' '+p.nearestObstacle.indicator+' '+p.nearestObstacle.price.toFixed(2):'Unavailable'):k+': WAIT — no fresh crossover | Market '+entryMarket;});
 const overlays=overlayPreferences(hlcOverlays(candles),preferences);
 const hlcText=Object.entries(overlays).filter(([,v])=>v.enabled).map(([k,v])=>{const n=v.values.at(-1);return k+' '+(Number.isFinite(n)?n.toFixed(2)+' | '+(snapshot.candle.close>n?'ABOVE':snapshot.candle.close<n?'BELOW':'AT'):'Unavailable');}).join('\n');
 if(monitorOptions&&histories['1d']){
  try{histories.annual=await annualHistory(histories['1d'],market,nowMs,fetchFn);}catch{histories.annual=histories['1d'];}
 }
 const baseDecision=strategyDecision(plans,entryMarket);
 let vwapReference;if(monitorOptions){try{vwapReference=commonVwap(await loadVwapFiveMinutes({market,fetchFn,nowMs}),nowMs);}catch{vwapReference=new Map();}}
 return {...(monitorOptions?{monitor:telegramMonitor({vwapReference,histories,changes,nowMs,tf,lastCloses,previousPlan,previousDirection,previousMissed,baseDecision,settings:monitorOptions})}:{}),snapshot,plans,changes,ranges,finalDecision:baseDecision,mtfText:['MTF STATUS',...statusLines,'WAIT RANGE DETAILS',...ranges.map(formatWaitRange),'INDEPENDENT ENTRY PLANS',...planLines,'LATEST CANDLE CHANGES',...changes.map(formatMtfEvent)].join('\n'),text:dashboardText(snapshot)+'\nENABLED HLC OVERLAYS\n'+hlcText,chart:{overlays:Object.fromEntries(Object.entries(overlays).map(([k,v])=>[k,{...v,values:v.values.slice(-60)}])),type:chartType,candles:(chartType==='ha'?heikinAshi(candles):candles).slice(-60),series:Object.fromEntries(Object.entries(snapshot.series).map(([k,v])=>[k,v.slice(-60)]))},liveDelivery:false};
}

// Delta may repeat a page boundary. Only identical closed observations can coalesce.
function addCompletedBar(history, candle, end, span) {
  const numeric = v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v));
  const ts = Number(candle?.time) * 1000;
  if (!numeric(candle?.time) || !Number.isSafeInteger(ts) || ts <= 0 || ts % span || ts > end)
    throw Error('INVALID_OR_STALE_HISTORY');
  if (ts === end) return; // current, unfinished bar
  const fields = ['open','high','low','close','volume'];
  const prior = history.get(ts);
  if (candle.synthetic || candle.mock || candle.random || ['mock','synthetic'].includes(candle.source) ||
      fields.some(k=>!numeric(candle[k]) || (prior && prior[k] !== Number(candle[k]))))
    throw Error('INVALID_OR_STALE_HISTORY');
  const row = {ts};
  for (const key of fields) row[key] = Number(candle[key]);
  if (row.low <= 0 || row.low > Math.min(row.open,row.close) ||
      row.high < Math.max(row.open,row.close) || row.volume < 0)
    throw Error('INVALID_OR_STALE_HISTORY');
  history.set(ts,row);
}

export async function loadCompletedCandles(t, { market = "BTCUSD", fetchFn = fetch, nowMs = Date.now() } = {}) {
  const span = RESOLUTION_MS[t];
  if (!span) throw Error("UNSUPPORTED_TF");
  const end = Math.floor(nowMs / span) * span;
  const u = new URL("https://api.india.delta.exchange/v2/history/candles");
  for (const [k, v] of Object.entries({ symbol: market, resolution: t, start: (end - 500 * span) / 1e3, end: end / 1e3 })) u.searchParams.set(k, v);
  const r = await fetchFn(u.toString(), { headers: { Accept: "application/json", "User-Agent": "ASSTRADES-Delta-Monitor/14.0" }, signal: AbortSignal.timeout(12e3) });
  if (!r.ok) throw Error("UPSTREAM_HTTP_" + r.status);
  const body = await r.json();
  if (body.success !== true || !Array.isArray(body.result)) throw Error("INVALID_OR_STALE_HISTORY");
  const history = new Map();
  for (const candle of body.result) addCompletedBar(history, candle, end, span);
  const rows = [...history.values()].sort((a,b)=>a.ts-b.ts);
  const d = validateCandles(rows, { timeframe: t, nowMs });
  if (!d.ok || d.candles.length < 200 || d.candles.at(-1).ts !== end - span) throw Error("INVALID_OR_STALE_HISTORY");
  return d.candles;
}

export async function loadVwapFiveMinutes({market='BTCUSD',fetchFn=fetch,nowMs=Date.now()}={}){
 const end=Math.floor(nowMs/300000)*300000,start=getDailySessionStartMs(end-1)-86400000;
 const rows=new Map();
 for(let from=start;from<end;from+=500*300000){
  const until=Math.min(end,from+500*300000);
  const u=new URL('https://api.india.delta.exchange/v2/history/candles');
  for(const [k,v] of Object.entries({symbol:market,resolution:'5m',start:from/1000,end:until/1000}))u.searchParams.set(k,v);
  const r=await fetchFn(u.toString(),{signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('VWAP_HISTORY_FAILED');
  const j=await r.json();if(j.success!==true||!Array.isArray(j.result))throw Error('VWAP_HISTORY_FAILED');
  for(const c of j.result){const ts=Number(c.time)*1000;if(ts>=from&&ts<until)addCompletedBar(rows,c,until,300000);}
 }
 return [...rows.values()].sort((a,b)=>a.ts-b.ts);
}
