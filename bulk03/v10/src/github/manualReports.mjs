import {splitTelegramReport629} from './telegramText629.mjs';
import {MARKETS} from '../core/constants.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {timeframeStatus,STATUS_TFS} from '../engine/mtfStatus.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {computeIndicatorBundle} from '../engine/indicators.mjs';
import {hlcOverlays} from '../engine/hlc.mjs';
import {combinedPreview,loadCompletedCandles} from './combinedPreview.mjs';
import {cloudTransport} from './cloudTransport.mjs';
import {createDeliverySenders} from './deliverySenders.mjs';
import {readMonitor} from './monitorStore.mjs';
import {enabledAlertPhoto} from './alertOutputPolicy.mjs';
import {telegramClient,confirmed} from './telegramClient.mjs';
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
  const overlays = Object.fromEntries(Object.entries(hlcOverlays(rows,b))
    .filter(([key])=>mode==='master' ? (key==='VWAP_STANDARD'||(key.endsWith('C')&&key!=='VWAPC')) : key===mode));
  const caption = [
    'ASSTRADES '+market+' · '+tf+' · '+mode+' · research only',
    'Closed '+formatIstTimestamp(end.ts+RESOLUTION_MS[tf]),
    state.status+' · Close '+fmt(end.close),
    'S '+fmt(support)+' · R '+fmt(resistance)+' · '+event,
    Object.entries(overlays).filter(([k])=>mode!=='master'||k==='VWAP_STANDARD'||(k.endsWith('C')&&k!=='VWAPC'))
      .map(([k,v])=>k+' '+fmt(v.values.at(-1))).join(' · ')
  ].join('\n');
  return {market,tf,closedAt:end.ts+RESOLUTION_MS[tf],atr:b.atr14.at(-1),volume:false,candles:rows.slice(-60), overlays, caption, levels:[support,resistance]};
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
  const settings=await readMonitor(env);
  const client=telegramClient(await cloudTransport(env,{telegram:true,mobile:false}));
  await client.verify();
  const nowMs=Date.now();
  for(const market of settings.markets){
   const receipts=[];
   try{
    let monitor;
    try{
     ({monitor}=await combinedPreview({market,tf:settings.signalTf,nowMs,manualStatus:true,monitorOptions:settings}));
    }catch(e){
     if(!(e instanceof TypeError||['TimeoutError','AbortError'].includes(e.name)||
      /^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY|MARKET_MISMATCH)$/.test(e.message)))throw e;
    }
    const charts=(monitor?.charts??[]).filter(c=>enabledAlertPhoto(c,settings));
    const requested=[settings.charts&&1,settings.hdChart&&2,settings.darkChart&&3].filter(Boolean);
    const unavailable=requested.filter(p=>!charts.some(c=>c.pageNumber===p));
    const caption='TEST • '+market+' CURRENT STATUS';
    const message=['TEST • AUTOMATIC RESEARCH — NOT A LIVE SIGNAL','Auto orders OFF',
     ...(unavailable.length?[market+' • WAIT DATA • Image '+unavailable.join(', ')+' unavailable for '+settings.signalTf+' closed candles.']:[]),
     monitor?.text??(market+' • WAIT DATA • Chart data unavailable for '+settings.signalTf+' closed candles.')].join('\n');
    if(settings.telegramText===true){
      const newline=message.indexOf('\n');
      const parts=splitTelegramReport629(
       message.slice(0,newline),
       market,
       message.slice(newline+1)
      );
      for(const part of parts){
       const msg=await client.text(part);
      if(!confirmed(msg))throw Error('NO_RECEIPT');
      receipts.push(msg.message_id);
      }
    }
    for(const chart of charts){
     const photo=await client.photo({...chart,caption:[caption,chart.caption,
      chart.masterDetails?.sharedDetails??''].join('\n').slice(0,1024)});
     if(!confirmed(photo,true))throw Error('NO_RECEIPT');
     receipts.push(photo.message_id);
    }
    results.push({market,ok:true,receipts,...(unavailable.length?{reason:unavailable.length===1&&unavailable[0]===3?'SUMMARY_UNAVAILABLE':'SELECTED_IMAGE_UNAVAILABLE'}:{})});
   }catch{results.push({market,ok:false,receipts,reason:'DELIVERY_FAILED'});}
  }
  return reply({ok:results.length>0&&results.every(r=>r.ok),results},results.length>0&&results.every(r=>r.ok)?200:503);
 }catch{return reply({ok:false,results,reason:'STATUS_FAILED'},503);}
}
