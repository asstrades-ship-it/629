import {anchorWait09,historyWait09} from './wait09.mjs';
import {evaluateVolumeFilter} from '../engine/volumeFilter.mjs';
import {commonVwap,applyCommonVwap} from '../engine/commonVwap.mjs';
import {levelImages,levelStudy,studyLines,extraLines,quietTime,sessionStudies,studyText} from '../engine/studies.mjs';
import {strategyEvents} from '../engine/selection.mjs';
import {reportPlan,reportParts} from './reportPlan.mjs';
import {MARKETS,STRATEGIES_26} from '../core/constants.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {crossoversAt,latestMaCrosses} from '../engine/mtfCrossovers.mjs';
import {STATUS_TFS,statusAt,statusTransition} from '../engine/mtfStatus.mjs';
import {hlcOverlays} from '../engine/hlc.mjs';
import {computeIndicatorBundle,evaluateMaZone} from '../engine/indicators.mjs';
import {waitRange,stepWaitRange} from '../engine/waitRange.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {collectMaLevels,independentEntries,smartMaPlan,primaryEntry,entryDefaults} from '../engine/smartMaTargets.mjs';
import {strategyDecision} from './strategyDecision.mjs';
import {timeframeStatus} from '../engine/mtfStatus.mjs';
import {volumeStrength} from './volumeStrength.mjs';

const keys=['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C','VWAPC'];
const groups=[['5m','15m','1h']];
const allLines=['AVWAP30M','VWAP_STANDARD',...Object.keys(extraLines),...keys,...['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP'].flatMap(k=>[k+'H',k+'L']),'VWAPC'];
const selectedIndicators=['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC'];
const marketPrice=(market,x)=>Number.isFinite(x)?x.toFixed(['XRPUSD','SOLUSD'].includes(market)?4:2):'WAIT DATA';
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—';
export function monitorSettings(raw){
 const defaults={...entryDefaults,markets:['BTCUSD','ETHUSD'],every5mStatus:true,buyEntry:true,sellEntry:true,retestEntry:true,directionAlerts:true,candleRecovery:true,directionInterval:15,imageMode:'change',rangeMode:'AUTO_ATR',rangeAtr:3,rangePercent:1,rangePoints:1000,masterTheme:'dark',layout:'grid',signalTf:'5m',night:false,nightStart:'22:00',nightEnd:'06:00',rr:3,volumeFilter:false,volumeMA:'SMA20',multiplier:1,images:[],strategies:[],details:true,alertFrames:STATUS_TFS,frames:STATUS_TFS,summary:true,widths:{},colors:{},styles:{},indicators:selectedIndicators,alerts:['status','cross','break','retest'],charts:true,master:true,volume:false,atr:false,levels:false};
 const input=raw===undefined?{}:JSON.parse(raw);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_SETTINGS');
 for(const [key,value] of Object.entries(input)){
  if(!Object.hasOwn(defaults,key))throw Error('INVALID_SETTINGS');
  const enums={directionInterval:[15,30,60],imageMode:['change','periodic','entry'],rangeMode:['AUTO_ATR','PERCENTAGE','MANUAL_POINTS'],rangeAtr:[1,2,3],masterTheme:['light','dark'],layout:['grid','vertical'],signalTf:['5m','15m'],rr:[3,5],volumeMA:['SMA20','EMA20'],multiplier:[1,1.5,2]};
  if(Object.hasOwn(enums,key)){
   if(!enums[key].includes(value))throw Error('INVALID_SETTINGS');
   continue;
  }
  if(key==='nightStart'||key==='nightEnd'){
   if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('INVALID_SETTINGS');
   continue;
  }
  if(key==='rangePercent'||key==='rangePoints'){
   if(!Number.isFinite(value)||value<=0||(key==='rangePercent'&&value>100))throw Error('INVALID_SETTINGS');
   continue;
  }
  if(key==='colors'||key==='styles'){
   const valid=x=>typeof x==='string'&&(key==='colors'?/^#[0-9a-f]{6}$/i.test(x):['solid','dashed','dotted'].includes(x));
   if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([name,x])=>!allLines.includes(name)||!valid(x)))
    throw Error('INVALID_SETTINGS');
   continue;
  }
  if(key==='widths'){
   if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([name,n])=>!allLines.includes(name)||!Number.isInteger(n)||n<1||n>6))throw Error('INVALID_SETTINGS');
   continue;
  }
  const choices=key==='markets'?MARKETS:key==='images'?[...allLines,...levelImages,'RSI14','ADX14','ATR14','VOLUME']:key==='indicators'?allLines:key==='strategies'?STRATEGIES_26.map(s=>s.id):key==='frames'?STATUS_TFS:defaults[key];
  if(Array.isArray(choices)){
   if(!Array.isArray(value)||new Set(value).size!==value.length||value.some(v=>!choices.includes(v))||
      (key==='frames'&&(!value.length||value.length>10)))throw Error('INVALID_SETTINGS');
  }else if(typeof value!=='boolean')throw Error('INVALID_SETTINGS');
 }
 const config={...defaults,...input};
 if(config.night&&config.nightStart===config.nightEnd)throw Error('INVALID_SETTINGS');
 return config;
}

// Reconstruct frozen ranges from completed history without a second durable ledger.
export function replayRange(candles,tf,b,overlays,onEvent){
 let state,event;
 for(let i=199;i<candles.length;i++){
  const c=candles[i];
  event=null;
  if(state&&['WAIT','BREAKOUT','BREAKDOWN'].includes(state.phase)){
   ({state,event}=stepWaitRange(state,c));
   if(event)onEvent?.(i,event);
   continue;
  }
  const zone=evaluateMaZone(c.close,b.wma12[i],b.ema21[i]);
  const status=b.adx14[i]<20?'CHOPPY':zone.allowedSide==='WAIT'?'MIXED':null;
  if(!status){state=null;continue}
  const ma=Object.fromEntries(keys.map(k=>[k,overlays[k].values[i]]));
  state=waitRange({status,candles:candles.slice(i-11,i+1),ma,tf});
 }
 return {state,event};
}

export function channelDirection(close,low,mid,high,ema,trend,position){
 if(![close,low,mid,high,ema].every(Number.isFinite)||low>mid||mid>high)return 'WAIT DATA';
 if(position==='BUY'&&close<mid)return 'EXIT WATCH';
 if(position==='SELL'&&close>mid)return 'EXIT WATCH';
 if(position==='BUY'&&close<high)return 'READY FOR EXIT';
 if(position==='SELL'&&close>low)return 'READY FOR EXIT';
 if(trend==='BUY'){
  if(close<=low)return 'WAIT';
  if(close<=mid)return 'WAIT FOR BUY';
  if(close<=ema)return 'MIXED';
  return close>high?'LONG BREAKOUT ZONE':'STRONG LONG';
 }
 if(trend==='SELL'){
  if(close>=high)return 'WAIT';
  if(close>=mid)return 'WAIT FOR SELL';
  if(close>=ema)return 'MIXED';
  return close<low?'SHORT BREAKDOWN ZONE':'STRONG SHORT';
 }
 return 'MIXED';
}
// Pure research candidate: frozen prior-bar MA/VWAP zone, no repeated touch alerts.
export function retestCandidate(rows,b,trend){
 if(!rows||rows.length<202||!['BUY','SELL'].includes(trend))return null;
 const i=rows.length-1,prev=rows[i-1],bar=rows[i],before=rows[i-2];
 const levels=[b.wma12[i-2],b.ema21[i-2],b.dailyVwap[i-2]];
 if(!levels.every(Number.isFinite))return null;
 const lo=Math.min(...levels),hi=Math.max(...levels);
 const long=trend==='BUY';
 const approached=long?before.close>hi:before.close<lo;
 const touched=prev.low<=hi&&prev.high>=lo;
 const held=long?prev.close>=lo:prev.close<=hi;
 const confirmed=long?bar.close>hi&&bar.close>prev.high:bar.close<lo&&bar.close<prev.low;
 if(!approached||!touched||!held||!confirmed)return null;
 return {action:trend,reason:'RETEST_'+trend,zoneLow:lo,zoneHigh:hi,ts:bar.ts};
}
// Caller must persist nextState only after successful delivery or a silent scan.
export function directionDelivery({rows,nowMs,settings,previous,vwapReference}){
 const span=RESOLUTION_MS['15m'];
 const closed=(rows??[]).filter(c=>Number.isFinite(c.ts)&&c.ts+span<=nowMs);
 const direction=entryDirection(closed,vwapReference,nowMs);
 const stamp=closed.at(-1)?.ts+span;
 if(!Number.isFinite(stamp)||direction==='WAIT')return {directionChanged:false,periodicDue:false,nextState:previous??null};
 const bucket=Math.floor(stamp/(settings.directionInterval*60000));
 if(previous&&stamp<=previous.stamp)return {directionChanged:false,periodicDue:false,nextState:previous};
 const changed=!!previous&&previous.direction!==direction;
 return {directionChanged:settings.imageMode!=='entry'&&changed,periodicDue:settings.imageMode==='periodic'&&(!previous||bucket>previous.bucket),nextState:{direction,stamp,bucket}};
}
export function pendingEntryCandles(rows,frame,checkpoint){
 const span=RESOLUTION_MS[frame];
 if(!span||!rows?.length)return {pending:[],gap:true};
 const last=rows.at(-1).ts+span;
 const after=Number.isFinite(checkpoint)?checkpoint:last-span;
 const pending=rows.filter(c=>c.ts+span>after);
 const gap=pending.some((c,i)=>c.ts!==(i?pending[i-1].ts+span:after));
 return {pending,gap,last,missed:pending.length>1};
}
export function replayMissedEntries(histories,frame,pending){
 const span=RESOLUTION_MS[frame],events=[];
 for(const candle of pending.slice(0,-1)){
  const at=candle.ts+span;
  const historical=Object.fromEntries(STATUS_TFS.map(t=>[t,(histories[t]??[]).filter(c=>c.ts+RESOLUTION_MS[t]<=at)]));
  const rows=historical[frame];
  if(rows.length<201)continue;
  const direction=entryDirection(historical['15m'],commonVwap(historical['5m'],at),at);
  const {levels,missing}=collectMaLevels(historical,at);
  const atr=computeIndicatorBundle(rows).atr14.at(-1);
  if(!(atr>0))continue;
  const plans=independentEntries(rows,frame,at).map(e=>({...e,...smartMaPlan({...e,atr,levels,missing})}));
  const d=strategyDecision(plans,timeframeStatus(rows,frame,at)?.status);
  if(d.decision!=='WAIT'&&d.decision===direction)events.push({side:d.decision,closedAt:at,price:candle.close,status:'MISSED_ENTRY'});
 }
 return events;
}
const fastFrames=['1m','3m'];
// Advisory direction uses only completed MA/VWAP candles; missing data fails closed.
export function entryDirection(rows,reference,nowMs){
 if(!rows||rows.length<21)return 'WAIT';
 const b=computeIndicatorBundle(rows),p=rows.at(-1).close;
 if(reference)applyCommonVwap(b,reference,rows,900000,nowMs);
 const v=[b.wma12.at(-1),b.ema21.at(-1),b.dailyVwap.at(-1)];
 if(!Number.isFinite(p)||!v.every(Number.isFinite))return 'WAIT';
 return v.every(x=>p>x)?'BUY':v.every(x=>p<x)?'SELL':'MIXED';
}
export function telegramMonitor({dataReasons={},market="BTCUSD",product,bundles,overlaysByFrame,vwapReference,histories,changes,nowMs,tf,settings:s,lastCloses={},previousPlan,baseDecision,previousDirection,previousMissed}){
 vwapReference??=commonVwap(histories['5m']??[],nowMs);
 const panels=[],summaryPanels=[],charts=[],lines=['ASSTRADES '+market+' • completed candles'],events=[];
 const session=sessionStudies({...histories,'1d':histories.annual??histories['1d']},nowMs);
 let decision={action:'WAIT',reason:'WAIT_DATA',plan:previousPlan??null};
 const fastCloses={...lastCloses};
 let missedEntry=previousMissed??null;
 const fresh=(frame,ts)=>ts+RESOLUTION_MS[frame]>Math.floor(nowMs/RESOLUTION_MS[tf])*RESOLUTION_MS[tf]-RESOLUTION_MS[tf];
 function change(e){
  if(!e||!s.alertFrames.includes(e.tf)||!s.alerts.includes(e.pair?'cross':'status')||
     e.ts+RESOLUTION_MS[e.tf]<=(lastCloses[e.tf]??0))return;
  const message=e.pair
   ?e.pair.join(' / ')+' crossed '+e.direction+' | close '+fmt(e.price)+' | '+e.pair[0]+' '+fmt(e.values?.[0])+' | '+e.pair[1]+' '+fmt(e.values?.[1])
   :e.previousStatus+' → '+e.status+' | close '+fmt(e.price)+' | WMA12 '+fmt(e.wma12)+' | EMA21 '+fmt(e.ema21)+' | ADX14 '+fmt(e.adx);
  events.push({frame:e.tf,close:e.ts+RESOLUTION_MS[e.tf],message});
 }
 // Fast frames are evaluated below, including their newest candle exactly once.
 for(const e of changes)if(!fastFrames.includes(e.tf)&&fresh(e.tf,e.ts))change(e);
 for(const frame of new Set([...s.frames,...fastFrames,s.signalTf,...s.alertFrames,...(s.summary?STATUS_TFS:[])])){
  const visible=s.frames.includes(frame),span=RESOLUTION_MS[frame];
  const source=histories[frame];
  const rows=source?.at(-1)?.ts+span<=nowMs?source:source?.filter(c=>c.ts+span<=nowMs);
  const issue=dataReasons[frame]??historyWait09(rows,span,Math.floor(nowMs/span)*span);
  if(issue){
   dataReasons[frame]=issue;
   if(frame===s.signalTf)decision.reason='WAIT DATA — '+issue;
   if(s.summary)summaryPanels.push({tf:frame,missing:true,reason:issue});
   if(visible){
    lines.push(frame+' WAIT DATA — '+issue);
    panels.push({tf:frame,missing:true});
   }
   continue;
  }
  const c=rows.at(-1),b=bundles?.get(frame)??applyCommonVwap(computeIndicatorBundle(rows),vwapReference,rows,span,nowMs);
  let first=fresh(frame,c.ts)&&c.ts+span>(lastCloses[frame]??0)?rows.length-1:rows.length;
  if(fastFrames.includes(frame)){
   const after=lastCloses[frame]??c.ts;
   const start=rows.findIndex(row=>row.ts+span>after);
   first=start<0?rows.length:Math.max(200,start);
   if(start>=0&&start<200){
    console.warn('ASSTRADES_REPLAY_HISTORY_LIMIT',frame);
    lines.push(frame+' • Incomplete history before indicator warmup');
   }
   for(let i=first;i<rows.length;i++){
    change(statusTransition(market,statusAt(rows,frame,b,i-1),statusAt(rows,frame,b,i)));
    for(const e of crossoversAt(market,frame,rows,b,i))change(e);
   }
   fastCloses[frame]=Math.max(after,c.ts+span);
  }
  if(!visible&&frame!==s.signalTf&&!s.alertFrames.includes(frame)&&!s.summary)continue;
  const o={...(overlaysByFrame?.get(frame)??hlcOverlays(rows,b)),...studyLines(b)};
  o.AVWAP30M={color:'#2563EB',style:'solid',values:b.avwap30m};
  const emit=(i,message)=>{
   const close=rows[i].ts+span;
   if(close>(lastCloses[frame]??0))events.push({frame,close,message});
  };
  const enabled=s.alertFrames.includes(frame);
  const {state}=replayRange(rows,frame,b,o,(i,event)=>{
   if(enabled&&i>=first&&s.alerts.includes(event.phase.startsWith('RETEST')?'retest':'break'))
    emit(i,event.phase+' '+fmt(event.low)+' – '+fmt(event.high));
  });
  const selected=enabled&&s.strategies.length?strategyEvents(rows,b,s,first,emit):null;
  const price=k=>o[k].values.at(-1);
  const values=s.indicators.map(price).filter(Number.isFinite);
  const above=values.filter(v=>c.close>v).length,below=values.filter(v=>c.close<v).length;
  const support=state?.low??Math.max(...values.filter(v=>v<c.close));
  const resistance=state?.high??Math.min(...values.filter(v=>v>c.close));
  if(frame===s.signalTf){
   const volumeGate=evaluateVolumeFilter({enabled:s.volumeFilter,maType:s.volumeMA,multiplier:s.multiplier,
     volume:c.volume,volSma20:b.volSma20.at(-2),volEma20:b.volEma20.at(-2)});
   const primary=primaryEntry({histories,tf:frame,nowMs,rr:s.rr,settings:s,bundle:b,overlays:o,bundles,
      selected:s.strategies.length?(selected??{action:'WAIT',reason:'NO_SIGNAL'}):null});
   const signal=enabled?primary:null;
   const direction=entryDirection(histories['15m']?.filter(c=>c.ts+900000<=nowMs),vwapReference,nowMs);
   if(missedEntry&&missedEntry.side!==direction)missedEntry=null;
   const recovery=pendingEntryCandles(rows,frame,lastCloses[frame]);
   const candidate=first<rows.length&&!recovery.gap&&recovery.pending.length?signal:null;
   if(candidate&&primary.warning)events.push({frame,close:c.ts+span,message:primary.warning});
   if(candidate&&primary.closeCrossover&&s.alertFrames.includes(frame)&&s.alerts.includes('cross'))
    events.push({frame,close:c.ts+span,message:'WMA12 CLOSE CROSSOVER '+primary.closeCrossover+' • information only • close '+fmt(c.close)+' • WMA12C '+fmt(o.WMA12C.values.at(-1))});
   if(recovery.gap||recovery.missed)lines.push(frame+' RECOVERY: '+(recovery.gap?'HISTORY GAP':'MISSED CANDLES - HISTORICAL ENTRY NOT AUTHORIZED'));
   if(!recovery.gap){
    if(s.candleRecovery&&recovery.missed&&!previousPlan&&!s.strategies.length&&!s.volumeFilter){
     for(const missed of replayMissedEntries(histories,frame,recovery.pending)){
      if(missed.side===direction)missedEntry={...missed,frame};
      lines.push(frame+' MISSED '+missed.side+' '+formatIstTimestamp(missed.closedAt)+' '+fmt(missed.price)+' WAIT FOR RETEST');
     }
    }
    fastCloses[frame]=recovery.last;
   }
   // Existing active scenario retains its original exit and barrier monitoring.
   const allowed=side=>side==='BUY'?s.buyEntry:side==='SELL'?s.sellEntry:false;
   const gated=previousPlan?candidate:candidate&&(candidate.action==='WAIT'||allowed(candidate.action))?candidate:null;
   const retest=!previousPlan&&!recovery.gap&&recovery.pending.length&&first<rows.length?retestCandidate(rows,b,direction):null;
   if(retest)lines.push(frame+' RESEARCH RETEST '+retest.action+' '+fmt(retest.zoneLow)+' / '+fmt(retest.zoneHigh));
   decision=reportPlan({...((product!==undefined||market!=="BTCUSD")?{market,product}:{}),rows,frame,nowMs,signal:gated,previous:previousPlan,atr:b.atr14.at(-1),rr:s.rr,signalOnly:true});
   decision.checks=primary.checks;
   if(decision.plan||['EXIT','SL','TARGET'].includes(decision.action))missedEntry=null;
   if(missedEntry)lines.push('PENDING MISSED '+missedEntry.side+' WAIT FOR RETEST');
   for(const name of s.images){
    if(levelImages.includes(name)){
     const values=levelStudy(name,session,{support,resistance});
     const entries=Object.entries(values??{}).filter(([,v])=>Number.isFinite(v));
     const description=entries.map(([key,v])=>key+' '+fmt(v)).join(' · ')||'WAIT DATA';
     charts.push({tf:frame,study:name,candles:rows.slice(-60),closedAt:c.ts+span,
      levels:entries.map(([,v])=>v),missing:!entries.length,
      caption:name+' • '+frame+' • '+formatIstTimestamp(c.ts+span)+'\n'+description});
     continue;
    }
    const series={RSI14:b.rsi14,ADX14:b.adx14,ATR14:b.atr14,VOLUME:s.volumeMA==='SMA20'?b.volSma20:b.volEma20}[name];
    const overlay=o[name];
    charts.push({tf:frame,candles:rows.slice(-60),closedAt:c.ts+span,volume:name==='VOLUME',
     study:name,plot:series?.slice(-60),caption:name+' • '+frame+' • '+formatIstTimestamp(c.ts+span),
     overlays:overlay?{[name]:{...overlay,values:overlay.values.slice(-60),color:s.colors?.[name]??overlay.color,style:s.styles?.[name]??'solid',width:Math.min(5,s.widths[name]??2)}}:{}});
   }
  }
  const channel=channelDirection(c.close,o.WMA12L?.values.at(-1),o.WMA12C?.values.at(-1),o.WMA12H?.values.at(-1),b.ema21.at(-1),entryDirection(histories['15m']?.filter(c=>c.ts+900000<=nowMs),vwapReference,nowMs),previousPlan?.side);
  const displayValues=[...keys,'AVWAP1H','AVWAP4H'].map(k=>o[k]?.values.at(-1)).filter(Number.isFinite);
  const displayAbove=displayValues.filter(v=>c.close>v).length,displayBelow=displayValues.filter(v=>c.close<v).length;
  const displayDirection=displayValues.length!==8?'WAIT DATA':displayAbove===8?'LONG':displayBelow===8?'SHORT':'MIXED';
    if(displayDirection==='WAIT DATA'){
     const missing=[['dailyVwap',1440],['avwap1h',60],['avwap4h',240]].find(([k])=>!Number.isFinite(b[k]?.at(-1)));
     dataReasons[frame]=missing?anchorWait09(histories['5m'],c.ts+span,missing[1])??'INSUFFICIENT ANCHOR HISTORY':'INSUFFICIENT INDICATOR WARM-UP';
     lines.push(frame+' WAIT DATA — '+dataReasons[frame]);
    }
  const maLevels=[...keys,'AVWAP1H','AVWAP4H'].map(name=>({name,value:o[name]?.values.at(-1)})).filter(x=>Number.isFinite(x.value));
  const maSupport=maLevels.filter(x=>x.value<c.close).sort((a,b)=>b.value-a.value)[0]??null;
  const maResistance=maLevels.filter(x=>x.value>c.close).sort((a,b)=>a.value-b.value)[0]??null;
  if(s.summary)summaryPanels.push({tf:frame,channel,maSupport,maResistance,closedAt:c.ts+span,close:c.close,above:displayAbove,below:displayBelow,total:displayValues.length,direction:displayDirection,maStates:[...keys,'AVWAP1H','AVWAP4H'].map(k=>{const v=o[k]?.values.at(-1);return !Number.isFinite(v)?'MISSING':c.close>v?'ABOVE':c.close<v?'BELOW':'EQUAL'}),maValues:s.indicators.map(name=>({name,source:name.endsWith('H')?'high':name.endsWith('L')?'low':'close',price:o[name]?.values.at(-1)})),rsi:b.rsi14.at(-1),adx:b.adx14.at(-1),volumeInfo:s.volume?volumeStrength(rows,{tf:frame,nowMs,volumeMA:s.volumeMA}):null,signal:frame===s.signalTf?decision.action:'WATCH',atr:s.atr?b.atr14.at(-1):null,phase:s.levels?state?.phase:null});
  if(!visible)continue;
  const volume=volumeStrength(rows,{tf:frame,nowMs,volumeMA:s.volumeMA});
  const baseline=(s.volumeMA==='SMA20'?b.volSma20:b.volEma20).at(-2);
  const indicatorDetails=s.indicators.map(name=>{
   const source=name.endsWith('H')?'high':name.endsWith('L')?'low':name==='VWAPC'?'close':'close';
   return name+' source '+source+' '+fmt(price(name));
  }).join(' · ');
  const levelDetails=s.indicators.map(name=>({name,value:price(name)})).filter(x=>Number.isFinite(x.value));
  const nearestSupports=levelDetails.filter(x=>x.value<c.close).sort((a,b)=>b.value-a.value).slice(0,3);
  const nearestResistances=levelDetails.filter(x=>x.value>c.close).sort((a,b)=>a.value-b.value).slice(0,3);
  const details=[
   'WMA12 CHANNEL: '+channel,
   frame+' • '+formatIstTimestamp(c.ts+RESOLUTION_MS[frame])+' • '+marketPrice(market,c.close),
   s.master&&'Master MA • price above '+above+' / below '+below+' of '+values.length,
  'INDICATORS: '+indicatorDetails,
   s.volume&&'Volume '+fmt(c.volume)+' '+(volume.status==='OK'?fmt(volume.ratio)+'× '+volume.strength:''),
   'RSI14 '+fmt(b.rsi14.at(-1))+' · ADX14 '+fmt(b.adx14.at(-1))+' · '+s.volumeMA+' '+fmt(baseline)+' × '+s.multiplier,
   s.atr&&'ATR14 '+fmt(b.atr14.at(-1)),
  s.levels&&'Nearest supports '+nearestSupports.map(x=>x.name+' '+fmt(x.value)).join(' / ')+' | nearest resistances '+nearestResistances.map(x=>x.name+' '+fmt(x.value)).join(' / '),
  s.levels&&'Support '+fmt(support)+' / Resistance '+fmt(resistance)+' • '+(state?.phase??'MA levels')
  ].filter(Boolean).join('\n');
  lines.push(details);
  const latestCross=latestMaCrosses(rows,b,span);
  panels.push({channel,crosses:latestCross,detail:details,direction:displayDirection,signal:frame===s.signalTf?decision.action:'WATCH',tf:frame,closedAt:c.ts+RESOLUTION_MS[frame],close:c.close,above:displayAbove,below:displayBelow,total:displayValues.length,atr:s.atr?b.atr14.at(-1):null,phase:s.levels?state?.phase:null,
   candles:rows.slice(-60),volume:s.volume,volumeLine:s.volume?(s.volumeMA==='SMA20'?b.volSma20:b.volEma20).slice(-60):undefined,volumeMA:s.volumeMA,volumeStrength:volume.status==='OK'?volume.strength:null,volumeRatio:volume.status==='OK'?volume.ratio:null,
   levels:s.levels?[support,resistance].filter(Number.isFinite):[],
   overlays:Object.fromEntries(s.indicators.map(k=>[k,{enabled:true,color:s.colors?.[k]??o[k].color,style:s.styles?.[k]??'solid',width:Math.min(5,s.widths[k]??2),values:o[k].values.slice(-60)}])),
   breakout:events.filter(e=>e.frame===frame&&/BREAK|BREAKOUT|BREAKDOWN/.test(e.message)).map(e=>e.message).join(' | '),
   retest:events.filter(e=>e.frame===frame&&/RETEST/.test(e.message)).map(e=>e.message).join(' | ')});
 }
 const reportGroups=[...groups];
 if(s.frames.length<STATUS_TFS.length){
  const extra=s.frames.filter(frame=>!groups[0].includes(frame));
  for(let i=0;i<extra.length;i+=4)reportGroups.push(extra.slice(i,i+4));
 }
 if(s.charts)for(const group of reportGroups){
  const selected=group.map(t=>panels.find(p=>p.tf===t)).filter(Boolean);
  if(selected.length)charts.push({panels:selected,compact:s.layout==='grid',caption:selected.map(p=>p.tf).join(' / ')+' • Closed candles IST\n'+selected.map(p=>p.missing?p.tf+' WAIT DATA — '+dataReasons[p.tf]:p.tf+' • '+formatIstTimestamp(p.closedAt)+' • '+marketPrice(market,p.close)+' • MA '+p.above+'/'+p.below+' • ATR '+fmt(p.atr)+' • '+(p.phase??'MA levels')).join('\n')});
 }
 const studies=studyText(session);
 const reference=summaryPanels.find(p=>p.tf===s.signalTf);
 const hourly=summaryPanels.find(p=>p.tf==='1h');
 const range=s.rangeMode==='AUTO_ATR'?(Number.isFinite(hourly?.atr)&&hourly.atr>0?hourly.atr*s.rangeAtr:null):s.rangeMode==='PERCENTAGE'?(Number.isFinite(reference?.close)?reference.close*s.rangePercent/100:null):s.rangePoints;
 if(product?.ok===false){
  dataReasons.product=product.detail;
  lines.push(market+' WAIT — INVALID PRODUCT DATA • '+product.detail.replaceAll('_',' '));
 }
 for(const grid of charts.filter(x=>x.panels)){
  const notes=grid.panels.filter(x=>!x.missing&&dataReasons[x.tf]).map(x=>x.tf+' WAIT DATA — '+dataReasons[x.tf]);
  if(decision.reason==='INVALID_PRODUCT_DATA')notes.unshift('WAIT — INVALID PRODUCT DATA');
  if(notes.length)grid.caption=(grid.caption+'\n'+notes.join('\n')).slice(0,1024);
 }
 const scanner={mode:s.rangeMode,range:Number.isFinite(range)&&range>0?range:null,reference:Number.isFinite(reference?.close)?reference.close:null,closedAt:reference?.closedAt??null};
 const retestEvent=events.some(e=>/\bRETEST\b|RETEST_/.test(e.message));
 const masterEvent=['BUY','SELL','EXIT','SL','TARGET'].includes(decision.action)||events.some(e=>/WMA12 CLOSE CROSSOVER/.test(e.message));
 if(s.summary&&(masterEvent||retestEvent))charts.push({summary:STATUS_TFS.map(tf=>summaryPanels.find(p=>p.tf===tf)??{tf,missing:true}),masterDetails:{scanner,theme:s.masterTheme,frame:s.signalTf,action:decision.action,reason:decision.reason,studies:[s.levels?studies:'',...summaryPanels.filter(p=>p.maValues).map(p=>p.tf+' '+p.maValues.map(v=>v.name+'('+v.source+') '+fmt(v.price)).join(' | '))].filter(Boolean).join('\n'),events:events.slice(-5).map(e=>e.frame+' '+formatIstTimestamp(e.close)+' '+e.message)},caption:'Master Summary • Research'});
 if(s.charts&&masterEvent)charts.push({panels:STATUS_TFS.map(tf=>panels.find(p=>p.tf===tf)??{tf,missing:true}),compact:true,mtfEvent:true,caption:'629 MTF Event • '+market+' • '+STATUS_TFS.join(' / ')});
 for(const chart of charts)chart.market=market;
 const close=histories[s.signalTf]?.findLast(c=>c.ts+RESOLUTION_MS[s.signalTf]<=nowMs)?.ts+RESOLUTION_MS[s.signalTf];
 const delivery=directionDelivery({vwapReference,rows:histories['15m'],nowMs,settings:s,previous:previousDirection??null});
 if(delivery){
  if(!s.directionAlerts){delivery.directionChanged=false;delivery.periodicDue=false;}
  const latest5=histories['5m']?.at(-1)?.ts+RESOLUTION_MS['5m'];
  if(s.every5mStatus&&Number.isFinite(latest5)&&latest5<=nowMs&&latest5>(lastCloses['5m']??0)){
   delivery.periodicDue=true;
   fastCloses['5m']=latest5;
  }
 }
 const report=reportParts({market,strategies:s.strategies,delivery,decision,charts,events,frame:s.signalTf,nowMs:Number.isFinite(close)?close:nowMs,details:lines.join('\n')});
 const triggers=events.sort((a,b)=>a.close-b.close).map(e=>e.frame+' '+formatIstTimestamp(e.close)+' • '+e.message);
 const fastEvents=events.filter(e=>fastFrames.includes(e.frame));
 const latest=fastEvents.at(-1);
 const fastSummary=latest?fastEvents.length+' fast candle event(s) • '+latest.frame+' '+formatIstTimestamp(latest.close)+' • '+latest.message:null;
 return {dataReasons,report,decision,missedEntry,nextDirection:delivery?.nextState,muted:quietTime(s,nowMs),charts,fastCloses,fastSummary,details:s.details,triggered:triggers.length>0,text:[...(s.strategies.length?[s.strategies.join(' + ')]:[]),s.signalTf+' • '+decision.action+' • '+(decision.reason??decision.price??''),...triggers,...lines].join('\n\n')};
}
