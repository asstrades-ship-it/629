import {historyWait09} from './wait09.mjs';
import {commonVwap,applyCommonVwap} from '../engine/commonVwap.mjs';
import {getDailySessionStartMs,formatIstTimestamp} from '../core/istTime.mjs';
import {telegramMonitor} from './telegramMonitor.mjs';
import {strategyDecision} from './strategyDecision.mjs';
import {waitRange,formatWaitRange} from '../engine/waitRange.mjs';
import {collectMaLevels,independentEntries,smartMaPlan} from '../engine/smartMaTargets.mjs';
import {STATUS_TFS,timeframeStatus,statusTransition} from '../engine/mtfStatus.mjs';
import {crossoversAt} from '../engine/mtfCrossovers.mjs';
import {formatMtfEvent} from './mtfAlertScanner.mjs';
import {historyBarsForVwap,hlcOverlays,overlayPreferences} from '../engine/hlc.mjs';
import {dashboardSnapshot,heikinAshi} from '../engine/dashboardSnapshot.mjs';
import {dashboardText} from './dashboardText.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
import {calcAtr,computeIndicatorBundle} from '../engine/indicators.mjs';
export async function combinedPreview({market='BTCUSD',tf='15m',chartType='candle',preferences={},monitorOptions,lastCloses,previousPlan,previousDirection,previousMissed,manualStatus=false,eventTimeCharts=false,fetchFn=fetch,nowMs=Date.now()}={}){
 if(!['BTCUSD','ETHUSD','SOLUSD','XRPUSD','XAUTUSD','SLVONUSD','OILUSD'].includes(market)||!['5m','15m','30m','1h'].includes(tf)||!['candle','ha'].includes(chartType))throw Error('INVALID_SETTINGS');
 const referenceRows=[],dataReasons={},vwapHistory=new Map();
 const load=t=>loadCompletedCandles(t,{market,fetchFn,nowMs,referenceRows,vwapHistory});
 const candles=await load(tf),mtf={},histories={[tf]:candles};
 for(const t of STATUS_TFS){
  try{histories[t]=t===tf?candles:await load(t);}
  catch(e){dataReasons[t]=e.waitReason??'CANDLE SOURCE UNAVAILABLE';mtf[t]=null;}
 }
 const vwapReference=commonVwap(referenceRows,nowMs);
  // Only share calculations within this request and exact closed timeframe.
  const bundles=new Map(), overlaysByFrame=new Map();
  function frameOverlays(t){
    if(!overlaysByFrame.has(t))overlaysByFrame.set(t,hlcOverlays(histories[t],projected(t),{span:RESOLUTION_MS[t],sessionRows:vwapHistory.get(t)}));
    return overlaysByFrame.get(t);
  }
  function projected(t){
    // The validated 5m reference replaces every anchor before this bundle is read.
    if(!bundles.has(t))bundles.set(t,applyCommonVwap(computeIndicatorBundle(histories[t],{projectAnchors:true}),vwapReference,histories[t],RESOLUTION_MS[t],nowMs));
    return bundles.get(t);
  }
  // The selected snapshot creates its own series. Other frames reuse the exact
  // same validated bundle for MTF ranges, scanner status and chart overlays.
  for(const t of STATUS_TFS){
    const c=histories[t];
    if(!c)continue;
    const atr=(t===tf?calcAtr(c):projected(t).atr14).at(-1),price=c.at(-1).close;
    mtf[t]={atr,low:price-atr,high:price+atr};
  }
  const snapshot=dashboardSnapshot(candles,{market,tf,mtf});
  applyCommonVwap(snapshot.series,vwapReference,candles,RESOLUTION_MS[tf],nowMs);
  bundles.set(tf,snapshot.series);
  snapshot.ma.VWAP=snapshot.series.dailyVwap.at(-1);
  const level=snapshot.ma.VWAP;
  snapshot.direction.VWAP=!Number.isFinite(level)?'UNAVAILABLE':snapshot.candle.close>level?'ABOVE':snapshot.candle.close<level?'BELOW':'AT';
 const {levels:rawLevels,missing}=collectMaLevels(histories,nowMs,frameOverlays);
  const levels=rawLevels.flatMap(level=>{
    if(level.indicator!=='VWAP_STANDARD')return [level];
    const price=projected(level.tf).dailyVwap.at(-1);
    return Number.isFinite(price)?[{...level,price}]:[];
  });
 const plans=independentEntries(candles,tf,nowMs,frameOverlays(tf)).map(e=>({...e,...smartMaPlan({...e,atr:snapshot.atr,levels,missing})}));
 const statusLines=STATUS_TFS.map(t=>{const s=timeframeStatus(histories[t],t,nowMs);return t+': '+(s?s.status+' | '+s.price.toFixed(2):'WAIT DATA');});
 const changes=STATUS_TFS.flatMap(t=>{const h=histories[t];if(!h)return [];const s=timeframeStatus(h,t,nowMs),p=timeframeStatus(h.slice(0,-1),t,nowMs-RESOLUTION_MS[t]);return [statusTransition(market,p,s),...crossoversAt(market,t,h,projected(t),h.length-1)].filter(Boolean);});
 const entryMarket=timeframeStatus(candles,tf,nowMs)?.status??'WAIT DATA';
 const ranges=STATUS_TFS.flatMap(t=>{const h=histories[t],s=timeframeStatus(h,t,nowMs);if(!s||!h)return [];const ma=Object.fromEntries(Object.entries(frameOverlays(t)).filter(([k])=>['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C','VWAP_STANDARD'].includes(k)).map(([k,v])=>[k,v.values.at(-1)]));const r=waitRange({status:s.status,candles:h,ma,tf:t});return r?[r]:[];});
 const planLines=['WMA12C','EMA21C'].map(k=>{const p=plans.find(x=>x.strategy===k);return p?k+' '+p.side+' | Market '+entryMarket+' | Decision '+(['CHOPPY','MIXED','WAIT DATA'].includes(entryMarket)||p.status!=='RESEARCH_CANDIDATE'?'WAIT':'RESEARCH CANDIDATE')+' | Candidate plan '+p.status+' | Entry '+p.entry.toFixed(2)+' | SL '+p.sl.toFixed(2)+' | '+p.fixed.map(x=>x.rr+'R '+x.price.toFixed(2)).join(' | ')+' | Next MA '+(p.nearestObstacle? p.nearestObstacle.tf+' '+p.nearestObstacle.indicator+' '+p.nearestObstacle.price.toFixed(2):'Unavailable'):k+': WAIT — no fresh crossover | Market '+entryMarket;});
 const overlays=overlayPreferences(frameOverlays(tf),preferences);
 const hlcText=Object.entries(overlays).filter(([,v])=>v.enabled).map(([k,v])=>{const n=v.values.at(-1);return k+' '+(Number.isFinite(n)?n.toFixed(2)+' | '+(snapshot.candle.close>n?'ABOVE':snapshot.candle.close<n?'BELOW':'AT'):'Unavailable');}).join('\n');
 const baseDecision=strategyDecision(plans,entryMarket);
  // The reporting interval and the saved decision timeframe are independent.
  let monitorDecision=baseDecision;
  const frame=monitorOptions?.signalTf;
  if(frame&&frame!==tf&&!monitorOptions.strategies?.length&&histories[frame]){
    const rows=histories[frame],atr=mtf[frame]?.atr;
    const entries=independentEntries(rows,frame,nowMs,frameOverlays(frame)).map(e=>({...e,...smartMaPlan({...e,atr,levels,missing})}));
    monitorDecision={...strategyDecision(entries,timeframeStatus(rows,frame,nowMs)?.status??'WAIT DATA'),frame};
  }
 const monitor=monitorOptions?telegramMonitor({dataReasons,market,bundles,overlaysByFrame,vwapReference,histories,changes,nowMs,tf,lastCloses,previousPlan,previousDirection,previousMissed,manualStatus,baseDecision:monitorDecision,settings:monitorOptions}):null;
 if(eventTimeCharts&&monitor){
  const cache=new Map();
  const chartAt=(close,decision=null)=>{
   if(!Number.isSafeInteger(close)||close>nowMs)return [];
   const key=close+':'+(decision?.action??'research');
   if(cache.has(key))return cache.get(key);
   const sliced=Object.fromEntries(Object.entries(histories).filter(([frame,rows])=>Array.isArray(rows)).map(([frame,rows])=>[frame,rows.filter(r=>r.ts+RESOLUTION_MS[frame]<=close)]));
   const ref=commonVwap(referenceRows,close),eventBundles=new Map(),eventOverlays=new Map();
   for(const [frame,rows] of Object.entries(sliced)){
    if(rows.length<200)continue;
    const span=RESOLUTION_MS[frame],bundle=applyCommonVwap(computeIndicatorBundle(rows,{projectAnchors:true}),ref,rows,span,close);
    eventBundles.set(frame,bundle);
    eventOverlays.set(frame,hlcOverlays(rows,bundle,{span,sessionRows:vwapHistory.get(frame)?.filter(r=>r.ts+span<=close)}));
   }
   const prior=previousPlan?.closed<=close?previousPlan:null;
   const checkpoints=Object.fromEntries(Object.entries(lastCloses??{}).map(([f,t])=>[f,Math.min(t,close-(RESOLUTION_MS[f]??0))]));
   const result=telegramMonitor({market,nowMs:close,tf,settings:monitorOptions,histories:sliced,changes:[],lastCloses:checkpoints,previousPlan:prior,bundles:eventBundles,overlaysByFrame:eventOverlays,vwapReference:ref,chartOnly:true,chartDecision:decision});
   const pages=result.charts.filter(p=>[...(p.panels??[]),...(p.summary??[])].every(panel=>panel.missing===true||(Number.isSafeInteger(panel.closedAt)&&panel.closedAt<=close&&(panel.candles??[]).every(c=>c.ts+RESOLUTION_MS[panel.tf]<=close))));
   cache.set(key,pages);return pages;
  };
  const reframe=(report,close,decision=null)=>{
   if(!report?.charts?.length)return;
   let pages;
   try{pages=chartAt(close,decision);}catch{console.warn("629_EVENT_TIME_CHART_UNAVAILABLE");pages=[];}
   report.charts=report.charts.flatMap(old=>{
    const page=pages.find(p=>p.pageNumber===old.pageNumber);
    if(!page)return [];
    // Retain event heading and image-only notes, but replace the scan-time chart description.
    const lines=String(old.caption??'').split('\n');
    const heading=lines.slice(0,2);
    const eventNotes=lines.slice(2).filter(x=>!x.startsWith('Chart:')&&!x.startsWith('629 '+market)&&!x.startsWith('Image ')&&!x.includes('WAIT DATA'));
    return [{...page,eventSnapshotClose:close,caption:[...heading,'Chart snapshot: '+formatIstTimestamp(close)+' (event-time)',...eventNotes,page.caption].filter(Boolean).join('\n').slice(0,1000)}];
   });
   if(!report.charts.length&&!report.messages?.length)report.silent=true;
  };
  const d=monitor.decision;
  reframe(monitor.report,d.closed??d.completedPlan?.closed??d.plan?.closed,d);
  for(const report of monitor.eventReports??[])reframe(report,report.eventClose);
 }
 return {...(monitor?{monitor}:{}),snapshot,plans,changes,ranges,finalDecision:baseDecision,mtfText:['MTF STATUS',...statusLines,'WAIT RANGE DETAILS',...ranges.map(formatWaitRange),'INDEPENDENT ENTRY PLANS',...planLines,'LATEST CANDLE CHANGES',...changes.map(formatMtfEvent)].join('\n'),text:dashboardText(snapshot)+'\nENABLED HLC OVERLAYS\n'+hlcText,chart:{overlays:Object.fromEntries(Object.entries(overlays).map(([k,v])=>[k,{...v,values:v.values.slice(-60)}])),type:chartType,candles:(chartType==='ha'?heikinAshi(candles):candles).slice(-60),series:Object.fromEntries(Object.entries(snapshot.series).map(([k,v])=>[k,v.slice(-60)]))},liveDelivery:false};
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

export async function loadCompletedCandles(t, { market = "BTCUSD", fetchFn = fetch, nowMs = Date.now(), referenceRows,vwapHistory } = {}) {
  const span = RESOLUTION_MS[t];
  if (!span) throw Error("UNSUPPORTED_TF");
  const end = Math.floor(nowMs / span) * span;
  // Two UTC days cover the previous completed daily session even at 23:55 UTC.
  const minimum=t==="5m"&&referenceRows?576:500;
  const count=vwapHistory?historyBarsForVwap(span,end,minimum):minimum;
  const u = new URL("https://api.india.delta.exchange/v2/history/candles");
  for (const [k, v] of Object.entries({ symbol: market, resolution: t, start: (end - count * span) / 1e3, end: end / 1e3 })) u.searchParams.set(k, v);
  const r = await fetchFn(u.toString(), { headers: { Accept: "application/json", "User-Agent": "ASSTRADES-Delta-Monitor/14.0" }, signal: AbortSignal.timeout(12e3) });
  if (!r.ok) throw Error("UPSTREAM_HTTP_" + r.status);
  let body;
  try {
    body = await r.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("INVALID_OR_STALE_HISTORY", { cause: error });
  }
  if (body?.success !== true || !Array.isArray(body.result)) throw Error("INVALID_OR_STALE_HISTORY");
  const history = new Map();
  if(body.symbol!=null&&body.symbol!==market)throw Error('MARKET_MISMATCH');
  for (const candle of body.result){
    if(candle?.symbol!=null&&candle.symbol!==market)throw Error('MARKET_MISMATCH');
    addCompletedBar(history,candle,end,span);
  }
  const rows = [...history.values()].sort((a,b)=>a.ts-b.ts);
  const d = validateCandles(rows.slice(-minimum), { timeframe: t, nowMs });
  if (!d.ok || d.candles.length < 200 || d.candles.at(-1).ts !== end - span)
    throw Object.assign(Error("INVALID_OR_STALE_HISTORY"),{waitReason:historyWait09(rows,span,end)??'INVALID OHLCV'});
  if(t==="5m" && referenceRows)referenceRows.push(...d.candles);
  if(vwapHistory&&count>minimum)vwapHistory.set(t,rows);
  return d.candles.slice(-500);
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
