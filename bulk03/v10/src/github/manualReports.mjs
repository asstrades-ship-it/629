import {MARKETS} from '../core/constants.mjs';
import {loadProduct09} from './product09.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {timeframeStatus,STATUS_TFS} from '../engine/mtfStatus.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {computeIndicatorBundle} from '../engine/indicators.mjs';
import {hlcOverlays} from '../engine/hlc.mjs';
import {loadCompletedCandles} from './combinedPreview.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {createDeliverySenders} from './deliverySenders.mjs';
function reportLevels(rows) {
  const current = rows.at(-1), previous = rows.at(-2);
  const range = window => ({
    support: Math.min(...window.map(c => c.low)),
    resistance: Math.max(...window.map(c => c.high))
  });
  const prior = range(rows.slice(-22,-2));
  const {support, resistance} = range(rows.slice(-21,-1));
  if (previous.close > prior.resistance && current.low <= prior.resistance && current.close > prior.resistance)
    return {...prior, event:'Resistance retested and held'};
  if (previous.close < prior.support && current.high >= prior.support && current.close < prior.support)
    return {...prior, event:'Support retested from below'};
  return {support, resistance, event: current.close > resistance ? 'Breakout above resistance'
    : current.close < support ? 'Breakdown below support' : 'Inside range'};
}

function makeReport(rows, tf, mode, now, market) {
  const state = timeframeStatus(rows, tf, now);
  if (!state || rows.slice(-22).some((c,i,a)=>i && c.ts-a[i-1].ts!==RESOLUTION_MS[tf]))
    throw Error('INVALID_OR_STALE_HISTORY');
  const b = computeIndicatorBundle(rows);
  const {support,resistance,event} = reportLevels(rows);
  const end = rows.at(-1);
  const fmt = n => Number.isFinite(n) ? n.toFixed(['SOLUSD','XRPUSD'].includes(market)?4:2) : 'N/A';
  const average = b.volSma20.at(-2);
  const volume = average > 0 ? fmt(end.volume/average)+'x prior SMA20' : 'no baseline';
  const overlays = Object.fromEntries(Object.entries(hlcOverlays(rows,b))
    .filter(([key])=>mode==='master' ? (key==='VWAP_STANDARD'||(key.endsWith('C')&&key!=='VWAPC')) : key===mode));
  const caption = [
    'ASSTRADES '+market+' · '+tf+' · '+mode+' · research only',
    'Closed '+formatIstTimestamp(end.ts+RESOLUTION_MS[tf]),
    state.status+' · Close '+fmt(end.close),
    'ATR14 '+fmt(b.atr14.at(-1))+' · RSI14 '+fmt(b.rsi14.at(-1))+' · ADX14 '+fmt(state.adx),
    'Volume '+fmt(end.volume)+' · '+volume,
    'S '+fmt(support)+' · R '+fmt(resistance)+' · '+event,
    Object.entries(overlays).filter(([k])=>mode!=='master'||k==='VWAP_STANDARD'||(k.endsWith('C')&&k!=='VWAPC'))
      .map(([k,v])=>k+' '+fmt(v.values.at(-1))).join(' · ')
  ].join('\n');
  return {market,tf,closedAt:end.ts+RESOLUTION_MS[tf],atr:b.atr14.at(-1),volume:true,candles:rows.slice(-60), overlays, caption, levels:[support,resistance]};
}

export async function sendReports(request,env,headers) {
  const reply = (body,status=200)=>Response.json({account:'ASSTRADES',autoOrders:false,...body},{headers,status});
  const q = new URL(request.url).searchParams;
  const market=q.get('market')??'BTCUSD';
  if(!MARKETS.includes(market))return reply({ok:false,reason:'INVALID_SETTINGS'},400);
  const frames = q.getAll('tf'), mode = q.get('mode');
  if (!frames.length || frames.length>STATUS_TFS.length || new Set(frames).size!==frames.length ||
      frames.some(t=>!STATUS_TFS.includes(t)) || !['master','WMA12C','WMA144C','EMA21C','EMA50C','EMA200C','VWAP_STANDARD'].includes(mode))
    return reply({ok:false,reason:'INVALID_SETTINGS'},400);
  const receipts = [];
  try {
    const now = Date.now();
    const charts = await Promise.all(frames.map(async tf =>
      makeReport(await loadCompletedCandles(tf,{market,nowMs:now}),tf,mode,now,market)));
    const transport = await cloudTransport(env,{telegram:true,mobile:false});
    const sender = createDeliverySenders({...transport, charts}).telegram;
    if (!sender) throw Error('NOT_CONFIGURED');
    await sender({channel:'telegram',id:'ASSTRADES-V10:'+market+':report',receipts,
      messages:['RESEARCH TEST — NOT A LIVE SIGNAL\nASSTRADES '+market+' · '+mode+'\n'+
        charts.map((c,i)=>frames[i]+' · '+c.caption.split('\n')[2]).join('\n')]});
    if(receipts.length!==frames.length) throw Error('PHOTO_FAILED');
    return reply({ok:true,receipts});
  } catch(e) {
    return reply({ok:false,receipts,reason:e.message==='INVALID_OR_STALE_HISTORY'?
      'INVALID_OR_STALE_HISTORY':'REPORT_FAILED'},503);
  }
}

export async function sendCurrentStatus(request,env,headers){
 const reply=(body,status=200)=>Response.json({account:'ASSTRADES',autoOrders:false,...body},{headers,status});
 const results=[];
 try{
  const {readMonitor}=await import('./monitorStore.mjs');
  const {combinedPreview}=await import('./combinedPreview.mjs');
  const {telegramClient,confirmed}=await import('./telegramClient.mjs');
  const settings=await readMonitor(env);
  const client=telegramClient(await cloudTransport(env,{telegram:true,mobile:false}));
  await client.verify();
  for(const market of settings.markets??['BTCUSD']){
   const receipts=[];
   try{
    const preview=await combinedPreview({market,product:await loadProduct09(market),tf:'5m',monitorOptions:settings,nowMs:Date.now()});
    const monitor=preview.monitor;
    if(!monitor?.charts?.length)throw Error('NO_CHARTS');
    const message='TEST • ASSTRADES '+market+' CURRENT STATUS — RESEARCH ONLY — NOT A NEW ENTRY\n'+String(monitor.text??preview.text??'WAIT DATA').slice(0,3500);
    const msg=await client.text(message);
    if(!confirmed(msg))throw Error('NO_RECEIPT');
    receipts.push(msg.message_id);
    for(const chart of monitor.charts.slice(0,3)){
     const photo=await client.photo({...chart,caption:'TEST • '+market+' CURRENT STATUS\n'+String(chart.caption??'').slice(0,900)});
     if(!confirmed(photo,true))throw Error('NO_RECEIPT');
     receipts.push(photo.message_id);
    }
    results.push({market,ok:true,receipts});
   }catch{results.push({market,ok:false,receipts});}
  }
  return reply({ok:results.length>0&&results.every(r=>r.ok),results},results.length>0&&results.every(r=>r.ok)?200:503);
 }catch{return reply({ok:false,results,reason:'STATUS_FAILED'},503);}
}
