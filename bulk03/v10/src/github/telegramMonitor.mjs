import {freshMaRetests629} from './maRetest629.mjs';
import {volumeStrength} from './volumeStrength.mjs';
import {approved629Events} from './approvedEvents629.mjs';
import {eventReports629,primaryCandle629} from './eventReports629.mjs';
import {chartStatus629,chartMaTrend629,chartCrosses629,drawChartMarkers629} from './chartStatus629.mjs';
import {anchorWait09,historyWait09} from './wait09.mjs';
import {evaluateVolumeFilter} from '../engine/volumeFilter.mjs';
import {commonVwap,applyCommonVwap} from '../engine/commonVwap.mjs';
import {levelImages,studyLines,extraLines,quietTime} from '../engine/studies.mjs';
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

const keys=['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C','VWAPC'];
const allLines=['AVWAP30M','VWAP_STANDARD',...Object.keys(extraLines),...keys,...['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP'].flatMap(k=>[k+'H',k+'L']),'VWAPC'];
export const HD_INDICATORS=Object.freeze(['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC']);
const selectedIndicators=HD_INDICATORS;
const mainFrames=STATUS_TFS;
const marketPrice=(market,x)=>Number.isFinite(x)?x.toFixed(['XRPUSD','SOLUSD'].includes(market)?4:2):'WAIT DATA';
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—';
export function monitorSettings(raw){
 const defaults={...entryDefaults,markets:['BTCUSD'],every5mStatus:false,buyEntry:true,sellEntry:true,retestEntry:true,directionAlerts:true,candleRecovery:true,directionInterval:15,imageMode:'change',rangeMode:'AUTO_ATR',rangeAtr:3,rangePercent:1,rangePoints:1000,masterTheme:'dark',layout:'grid',signalTf:'5m',night:false,nightStart:'22:00',nightEnd:'06:00',rr:3,volumeFilter:false,volumeMA:'SMA20',multiplier:1,images:[],strategies:[],details:true,alertFrames:STATUS_TFS,frames:STATUS_TFS,summary:false,widths:{},colors:{},styles:{},indicators:selectedIndicators,alerts:['status','cross','break','retest'],charts:true,hdChart:false,darkChart:false,telegramText:true,master:true,volume:false,atr:false,levels:false};
 const input=raw===undefined?{}:JSON.parse(raw);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_SETTINGS');
 for(const [key,value] of Object.entries(input)){
  if(!Object.hasOwn(defaults,key))throw Error('INVALID_SETTINGS');
  const enums={directionInterval:[15,30,60],imageMode:['change','periodic','entry'],rangeMode:['AUTO_ATR','PERCENTAGE','MANUAL_POINTS'],rangeAtr:[1,2,3],masterTheme:['light','dark'],layout:['grid','vertical'],signalTf:STATUS_TFS,rr:[3,5],volumeMA:['SMA20','EMA20'],multiplier:[1,1.5,2]};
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
 // Legacy saved preferences used "summary" for the Image 3 switch.
 config.darkChart=input.darkChart??defaults.darkChart;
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
export function telegramMonitor({dataReasons={},market="BTCUSD",product,bundles,overlaysByFrame,vwapReference,histories,changes,nowMs,tf,settings:s,lastCloses={},previousPlan,baseDecision,previousDirection,previousMissed,manualStatus=false}){

 if(previousPlan && STATUS_TFS.includes(previousPlan.frame)){
  s={...s,signalTf:previousPlan.frame};
 }


 vwapReference??=commonVwap(histories['5m']??[],nowMs);
 const panels=[],summaryPanels=[],charts=[],lines=['ASSTRADES '+market+' • completed candles'],events=[];
 let decision={action:'WAIT',reason:'WAIT_DATA',plan:previousPlan??null};
 const fastCloses={...lastCloses};
 let missedEntry=previousMissed??null;
 let latest5mClose;
 const fresh=(frame,ts)=>ts+RESOLUTION_MS[frame]>Math.floor(nowMs/RESOLUTION_MS[tf])*RESOLUTION_MS[tf]-RESOLUTION_MS[tf];
 function change(e){
  if(!e||!s.alertFrames.includes(e.tf)||!s.alerts.includes(e.pair?'cross':'status')||
     e.ts+RESOLUTION_MS[e.tf]<=(lastCloses[e.tf]??0))return;
  const message=e.pair
   ?e.pair.join(' / ')+' crossed '+e.direction+' | close '+fmt(e.price)+' | '+e.pair[0]+' '+fmt(e.values?.[0])+' | '+e.pair[1]+' '+fmt(e.values?.[1])
   :e.previousStatus+' → '+e.status+' | close '+fmt(e.price)+' | WMA12 '+fmt(e.wma12)+' | EMA21 '+fmt(e.ema21);
  events.push({frame:e.tf,close:e.ts+RESOLUTION_MS[e.tf],message});
 }
 // Fast frames are evaluated below, including their newest candle exactly once.
 for(const e of changes)if(!fastFrames.includes(e.tf)&&fresh(e.tf,e.ts))change(e);
 const summarize=s.darkChart||manualStatus;
 for(const frame of new Set([...s.frames,...fastFrames,s.signalTf,...s.alertFrames,...(summarize||s.hdChart||s.charts?STATUS_TFS:[])])){
  const visible=s.frames.includes(frame)||s.hdChart||s.charts,span=RESOLUTION_MS[frame];
  const source=histories[frame];
  const rows=source?.at(-1)?.ts+span<=nowMs?source:source?.filter(c=>c.ts+span<=nowMs);
  const issue=dataReasons[frame]??historyWait09(rows,span,Math.floor(nowMs/span)*span);
  if(issue){
   dataReasons[frame]=issue;
   if(frame===s.signalTf)decision.reason='WAIT DATA — '+issue;
   if(summarize)summaryPanels.push({tf:frame,missing:true,reason:issue});
   if(visible){
    lines.push(frame+' WAIT DATA — '+issue);
    panels.push({tf:frame,missing:true,reason:issue});
   }
   continue;
  }
  const c=rows.at(-1),b=bundles?.get(frame)??applyCommonVwap(computeIndicatorBundle(rows),vwapReference,rows,span,nowMs);
  if(frame==='5m')latest5mClose=c.ts+span;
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
  if(!visible&&frame!==s.signalTf&&!s.alertFrames.includes(frame)&&!summarize)continue;
  const o={...(overlaysByFrame?.get(frame)??hlcOverlays(rows,b,{span})),...studyLines(b)};
  o.AVWAP30M={color:'#2563EB',style:'solid',values:b.avwap30m};
  const emit=(i,message)=>{
   const close=rows[i].ts+span;
   if(close>(lastCloses[frame]??0))events.push({frame,close,message});
  };
  const enabled=s.alertFrames.includes(frame);
  if(enabled&&s.alerts.includes('retest')&&s.retestEntry){
   for(let i=first;i<rows.length;i++){
    if(nowMs-(rows[i].ts+span)>600000)continue;
    for(const r of freshMaRetests629(rows,o,s.indicators.filter(k=>HD_INDICATORS.includes(k)),i,span,nowMs))
     emit(i,r.indicator+' RETEST CONFIRMED '+(r.side==='BUY'?'LONG':'SHORT')+' | CLOSE '+r.side+' | MA '+fmt(r.value)+' | PRICE '+fmt(r.price));
   }
  }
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
  let framePrimary;
  if(frame===s.signalTf){
   const volumeGate=evaluateVolumeFilter({enabled:s.volumeFilter,maType:s.volumeMA,multiplier:s.multiplier,
     volume:c.volume,volSma20:b.volSma20.at(-2),volEma20:b.volEma20.at(-2)});
   const primary=primaryEntry({histories,tf:frame,nowMs,rr:s.rr,settings:s,bundle:b,overlays:o,bundles,
      selected:s.strategies.length?(selected??{action:'WAIT',reason:'NO_SIGNAL'}):null});
   framePrimary=primary;
   const signal=enabled?primary:null;
   const direction=entryDirection(histories['15m']?.filter(c=>c.ts+900000<=nowMs),vwapReference,nowMs);
   if(missedEntry&&missedEntry.side!==direction)missedEntry=null;
   const recovery=pendingEntryCandles(rows,frame,lastCloses[frame]);
   const candidate=first<rows.length&&!recovery.gap&&recovery.pending.length?signal:null;
   const prior=rows.at(-2),wHigh=o.WMA12H.values,wLow=o.WMA12L.values,wClose=o.WMA12C.values,vwap=b.dailyVwap;
   const closedNow=c.ts+span;
   if(enabled&&closedNow>(lastCloses[frame]??0)&&prior){
    const strongLong=prior.close<=wHigh.at(-2)&&c.close>wHigh.at(-1);
    const strongShort=prior.close>=wLow.at(-2)&&c.close<wLow.at(-1);
    const vwapUp=prior.close<=vwap.at(-2)&&c.close>vwap.at(-1);
    const vwapDown=prior.close>=vwap.at(-2)&&c.close<vwap.at(-1);
    if(s.alerts.includes('break')&&strongLong)events.push({frame,close:closedNow,message:'STRONG LONG • close above WMA12 HIGH '+fmt(wHigh.at(-1))});
    if(s.alerts.includes('break')&&strongShort)events.push({frame,close:closedNow,message:'STRONG SHORT • close below WMA12 LOW '+fmt(wLow.at(-1))});
    if(s.alerts.includes('cross')&&vwapUp)events.push({frame,close:closedNow,message:'VWAP CROSSOVER ABOVE • close '+fmt(c.close)+' • VWAP '+fmt(vwap.at(-1))});
    if(s.alerts.includes('cross')&&vwapDown)events.push({frame,close:closedNow,message:'VWAP CROSSOVER BELOW • close '+fmt(c.close)+' • VWAP '+fmt(vwap.at(-1))});
    if(previousPlan&&s.alerts.includes('status')){
     const long=previousPlan.side==='BUY',highCross=prior.close>=wHigh.at(-2)&&c.close<wHigh.at(-1),lowCross=prior.close<=wLow.at(-2)&&c.close>wLow.at(-1),closeCross=long?prior.close>=wClose.at(-2)&&c.close<wClose.at(-1):prior.close<=wClose.at(-2)&&c.close>wClose.at(-1);
     if((long&&highCross)||(!long&&lowCross))events.push({frame,close:closedNow,message:'WAIT FOR EXIT • '+previousPlan.side+' WMA12 channel warning'});
     if((long&&prior.close<=wHigh.at(-2)&&c.close>wHigh.at(-1))||(!long&&prior.close>=wLow.at(-2)&&c.close<wLow.at(-1)))events.push({frame,close:closedNow,message:'RECOVERY / HOLD • '+previousPlan.side});
     if(closeCross)events.push({frame,close:closedNow,message:previousPlan.side+' EXIT • WMA12 CLOSE crossed'});
    }
   }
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
   const filterBlocked=primary.action==='WAIT'&&candidate?.action!=='WAIT';
   const gated=previousPlan?candidate:candidate&&(candidate.action==='WAIT'||allowed(candidate.action)&&!filterBlocked)?candidate:null;
   const retest=!previousPlan&&!recovery.gap&&recovery.pending.length&&first<rows.length?retestCandidate(rows,b,direction):null;
   if(retest)lines.push(frame+' RESEARCH RETEST '+retest.action+' '+fmt(retest.zoneLow)+' / '+fmt(retest.zoneHigh));
   decision=reportPlan({...((product!==undefined||market!=="BTCUSD")?{market,product}:{}),rows,frame,nowMs,signal:gated,previous:previousPlan,atr:b.atr14.at(-1),rr:s.rr,signalOnly:true});
   decision.checks=primary.checks;
   decision.rawCandidate=primary.rawCandidate;
   if(decision.plan||['EXIT','SL','TARGET'].includes(decision.action))missedEntry=null;
   if(missedEntry)lines.push('PENDING MISSED '+missedEntry.side+' WAIT FOR RETEST');
  }
  framePrimary??=primaryEntry({histories,tf:frame,nowMs:c.ts+span,rr:s.rr,settings:s,bundle:b,overlays:o});
  const eligible=enabled&&(framePrimary.action==='BUY'?s.buyEntry:framePrimary.action==='SELL'?s.sellEntry:true);
  const display=chartStatus629({frame,selected:frame===s.signalTf,decision,primary:framePrimary,settings:s,bar:c,span,lastClose:lastCloses[frame]??0,eligible});
  const maTrend=chartMaTrend629(o);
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
  if(summarize)summaryPanels.push({
    tf:frame,
    candle:{
      ts:c.ts,
      open:c.open,
      high:c.high,
      low:c.low,
      close:c.close,
      volume:c.volume
    },
    volumeInfo:volumeStrength(rows,{
      tf:frame,
      nowMs:c.ts+span,
      volumeMA:s.volumeMA
    }),
    rsi:b.rsi14?.at(-1),
    adx:b.adx14?.at(-1),
    crosses:chartCrosses629(
      rows,o,span,latestMaCrosses(rows,b,span)
    ),
    candleColor:c.close>c.open?"BLUE":c.close<c.open?"RED":"DOJI",channel,maSupport,maResistance,closedAt:c.ts+span,close:c.close,above:displayAbove,below:displayBelow,total:displayValues.length,direction:displayDirection,maStates:[...keys,'AVWAP1H','AVWAP4H'].map(k=>{const v=o[k]?.values.at(-1);return !Number.isFinite(v)?'MISSING':c.close>v?'ABOVE':c.close<v?'BELOW':'EQUAL'}),maValues:HD_INDICATORS.map(name=>({name,source:name.endsWith('H')?'high':name.endsWith('L')?'low':'close',price:o[name]?.values.at(-1)})),...display,maTrend,atr:s.atr?b.atr14.at(-1):null,phase:state?.phase??null});
  if(!visible)continue;
  const latestCross=chartCrosses629(rows,o,span,latestMaCrosses(rows,b,span));
  const priceCrossText=latestCross.filter(e=>Number.isFinite(e.price)&&Number.isFinite(e.value)).map(e=>(e.fresh?'NEW ':'OLD ')+e.pair+' '+e.direction+' '+formatIstTimestamp(e.closedAt)+' PRICE '+fmt(e.price)+' LINE '+fmt(e.value)+' DIFF '+fmt(e.difference)).join(' | ');
  const visibleIndicators=s.indicators.filter(k=>o[k]?.enabled!==false);
  const indicatorDetails=visibleIndicators.map(name=>{
   const source=name.endsWith('H')?'high':name.endsWith('L')?'low':name==='VWAPC'?'close':'close';
   const value=price(name);
   return name+' source '+source+' '+fmt(value)+' Δ '+fmt(value-c.close);
  }).join(' · ');
  const levelDetails=visibleIndicators.map(name=>({name,value:price(name)})).filter(x=>Number.isFinite(x.value));
  const nearestSupports=levelDetails.filter(x=>x.value<c.close).sort((a,b)=>b.value-a.value).slice(0,3);
  const nearestResistances=levelDetails.filter(x=>x.value>c.close).sort((a,b)=>a.value-b.value).slice(0,3);
  const indicatorAbove=levelDetails.filter(x=>x.value<c.close).length;
  const indicatorBelow=levelDetails.filter(x=>x.value>c.close).length;
  const indicatorAlignment=!visibleIndicators.length?'WAIT DATA':indicatorAbove===visibleIndicators.length?'LONG':indicatorBelow===visibleIndicators.length?'SHORT':'MIXED';
  const frameEvents=events.filter(e=>e.frame===frame);
  const eventText=(pattern)=>frameEvents.filter(e=>pattern.test(e.message)).map(e=>e.message).join(' | ');
  const breakout=eventText(/\bBREAKOUT\b/);
  const breakdown=eventText(/\bBREAKDOWN\b/);
  const retest=(frame===s.signalTf?(decision.completedPlan??decision.plan):framePrimary.plan)?.reason==='CONFIRMED_RETEST_NO_FRESH_CROSSOVER'?'CONFIRMED':eventText(/\bRETEST\b|RETEST_/);
  const activePhase=state?.phase??'NONE';
  const details=[
   'WMA12 CHANNEL: '+channel,
   'MA TREND: '+maTrend,
   'SIGNAL: '+display.signal+' / '+display.statusText,
   display.levelText,
   priceCrossText,
   frame+' • '+formatIstTimestamp(c.ts+RESOLUTION_MS[frame])+' • '+marketPrice(market,c.close)+' • OHLC '+fmt(c.open)+' / '+fmt(c.high)+' / '+fmt(c.low)+' / '+fmt(c.close),
   'MA ALIGNMENT '+indicatorAlignment+' • price above '+indicatorAbove+' / below '+indicatorBelow+' of '+visibleIndicators.length,
   'INDICATORS: '+indicatorDetails,
   'NEAREST SUPPORTS '+nearestSupports.map(x=>x.name+' '+fmt(x.value)+' Δ '+fmt(x.value-c.close)).join(' / '),
   'NEAREST RESISTANCES '+nearestResistances.map(x=>x.name+' '+fmt(x.value)+' Δ +'+fmt(x.value-c.close)).join(' / '),
   'CROSSOVERS '+(latestCross.slice(0,3).map(x=>(x.fresh?'FRESH ':'HISTORICAL ')+x.pair+' '+x.direction+' '+formatIstTimestamp(x.closedAt)).join(' | ')||'NONE'),
   'BREAKOUT '+(breakout|| (activePhase==='BREAKOUT'?'ACTIVE':'NONE'))+' • BREAKDOWN '+(breakdown|| (activePhase==='BREAKDOWN'?'ACTIVE':'NONE'))+' • RETEST '+(retest|| (/^RETEST_/.test(activePhase)?activePhase:'NONE'))
  ].filter(Boolean).join('\n');
  lines.push(details);
  const reportOverlays=Object.fromEntries(visibleIndicators.map(k=>[k,{enabled:true,color:s.colors?.[k]??o[k].color,style:s.styles?.[k]??o[k].style??'solid',width:Math.min(5,s.widths[k]??2),values:o[k].values.slice(-60)}]));
  panels.push({channel,crosses:latestCross,detail:details,direction:maTrend,...display,tf:frame,closedAt:c.ts+RESOLUTION_MS[frame],close:c.close,above:indicatorAbove,below:indicatorBelow,total:visibleIndicators.length,atr:s.atr?b.atr14.at(-1):null,phase:activePhase,
   candles:rows.slice(-60),volume:false,
   levels:[support,resistance].filter(Number.isFinite),nearestSupports,nearestResistances,
   overlays:reportOverlays,breakout,breakdown,retest,alignment:indicatorAlignment});
 }
 const signalAlert=['BUY','SELL'].includes(decision.action);
 if(s.charts){
  const selected=mainFrames.map(frame=>panels.find(p=>p.tf===frame)??{tf:frame,missing:true,reason:dataReasons[frame]});
  if(selected.some(p=>!p.missing)){
   const stamps=selected.map(p=>p.missing?p.tf+' • WAIT DATA — '+dataReasons[p.tf]:
    p.tf+' • '+formatIstTimestamp(p.closedAt)+' • '+marketPrice(market,p.close));
   charts.push({pageNumber:1,panels:selected,compact:s.layout==='grid',
    caption:'Image 1 • Main Chart'});
  }
 }
 if(s.hdChart){
  const selected=STATUS_TFS.map(t=>panels.find(p=>p.tf===t)??{tf:t,missing:true});
  charts.push({pageNumber:2,panels:selected,compact:true,hd:true,
   caption:'Image 2 • 629 HD MTF • '+market+' • '+STATUS_TFS.join(' / ')});
 }
 const reference=summaryPanels.find(p=>p.tf===s.signalTf);
 const hourly=summaryPanels.find(p=>p.tf==='1h');
 const range=s.rangeMode==='AUTO_ATR'?(Number.isFinite(hourly?.atr)&&hourly.atr>0?hourly.atr*s.rangeAtr:null):s.rangeMode==='PERCENTAGE'?(Number.isFinite(reference?.close)?reference.close*s.rangePercent/100:null):s.rangePoints;
 if(product?.ok===false){
  dataReasons.product=product.detail;
  if (['BUY','SELL','HOLD','EXIT','SL','TARGET'].includes(decision.action)) {
    lines.push(market+' ORDER SIZING UNAVAILABLE | '+String(product.detail).replaceAll('_',' ')+' | SIGNAL ONLY | AUTOMATIC ORDERS OFF');
  } else {
    lines.push(market+' WAIT - INVALID PRODUCT DATA | '+String(product.detail).replaceAll('_',' '));
  }
 }
 for(const grid of charts.filter(x=>x.panels)){
  const notes=grid.panels.filter(x=>dataReasons[x.tf]&&(grid.pageNumber!==1||!x.missing))
   .map(x=>x.tf+' WAIT DATA — '+dataReasons[x.tf]);
  if(decision.reason==='INVALID_PRODUCT_DATA')notes.unshift('WAIT — INVALID PRODUCT DATA');
  if(notes.length)grid.caption=(grid.caption+'\n'+notes.join('\n')).slice(0,1024);
 }
 const scanner={mode:s.rangeMode,range:Number.isFinite(range)&&range>0?range:null,reference:Number.isFinite(reference?.close)?reference.close:null,closedAt:reference?.closedAt??null};
 const signalPanel=panels.find(p=>p.tf===s.signalTf);
 const signalRows=histories[s.signalTf]?.filter(c=>c.ts+RESOLUTION_MS[s.signalTf]<=nowMs)??[];
 const current=signalRows.at(-1);
 const plan=decision.completedPlan??decision.plan;
 const signal=['BUY','SELL'].includes(decision.action)?decision.action:'WAIT';
 const direction=plan?.side==='BUY'?1:plan?.side==='SELL'?-1:0;
 const risk=plan?Math.abs(plan.entry-plan.stop):null;
 const activeRows=plan?signalRows.filter(c=>c.ts+RESOLUTION_MS[s.signalTf]>plan.closed):[];
 const targetStatus=([1,2,3,5]).map(r=>{
  const target=plan&&risk>0?plan.entry+direction*risk*r:null;
  const hit=Number.isFinite(target)&&activeRows.some(c=>direction>0?c.high>=target:c.low<=target);
  return 'T'+r+' '+(Number.isFinite(target)?fmt(target)+' '+(hit?'HIT':'PENDING'):'N/A');
 }).join(' | ');
 const slHit=!!plan&&activeRows.some(c=>direction>0?c.low<=plan.stop:c.high>=plan.stop);
 const crossDetails=(signalPanel?.crosses??[]).slice(0,3).map(x=>(x.fresh?'FRESH ':'HISTORICAL ')+x.pair+' '+x.direction+' '+formatIstTimestamp(x.closedAt)).join(' | ')||'NONE';
 const breakoutDetails=signalPanel?.breakout|| (signalPanel?.phase==='BREAKOUT'?'ACTIVE':'NONE');
 const breakdownDetails=signalPanel?.breakdown|| (signalPanel?.phase==='BREAKDOWN'?'ACTIVE':'NONE');
 const retestDetails=signalPanel?.retest|| (/^RETEST_/.test(signalPanel?.phase??'')?signalPanel.phase:'NONE');
 const sharedDetails=[
  'MARKET '+market+' • '+s.signalTf+' • '+(current?formatIstTimestamp(current.ts+RESOLUTION_MS[s.signalTf]):'WAIT DATA'),
  'SIGNAL '+signal+' • STATUS '+decision.action+' • ENTRY '+(plan?fmt(plan.entry):'WAIT')+' • CURRENT '+fmt(current?.close),
  'ORIGINAL SL '+(plan?fmt(plan.stop):'N/A')+' • SL HIT '+(slHit||decision.action==='SL'?'YES':'NO'),
  targetStatus,
  'TARGET HIT '+([1,2,3,5].some(r=>{const target=plan&&risk>0?plan.entry+direction*risk*r:null;return Number.isFinite(target)&&activeRows.some(c=>direction>0?c.high>=target:c.low<=target);})||decision.action==='TARGET'?'YES':'NO'),
  'CROSSOVER '+crossDetails,
  'BREAKOUT '+breakoutDetails,
  'BREAKDOWN '+breakdownDetails,
  'RETEST '+retestDetails
 ].join('\n');
 const retestEvent=events.some(e=>/\bRETEST\b|RETEST_/.test(e.message));
 const masterEvent=['BUY','SELL','EXIT','SL','TARGET'].includes(decision.action)||events.some(e=>/WMA12 CLOSE CROSSOVER/.test(e.message));
 if(s.darkChart&&summaryPanels.some(p=>!p.missing)){
  charts.push({pageNumber:3,summary:STATUS_TFS.map(tf=>summaryPanels.find(p=>p.tf===tf)??{tf,missing:true}),
   masterDetails:{scanner,theme:s.masterTheme,frame:s.signalTf,action:decision.action,reason:decision.reason,sharedDetails,
    studies:summaryPanels.filter(p=>p.maValues).map(p=>p.tf+' '+p.maValues.map(v=>v.name+'('+v.source+') '+fmt(v.price)).join(' | ')).join('\n'),
    events:events.slice(-5).map(e=>e.frame+' '+formatIstTimestamp(e.close)+' '+e.message)},
   caption:'Image 3 • Master Summary • Research'});
 }
 for(const chart of charts){
  chart.market=market;
  const prefix='629 '+market;
  if(!(chart.caption??'').startsWith(prefix)){
   chart.caption=prefix+'\n'+(chart.caption??'');
  }
 }
 const close=histories[s.signalTf]?.findLast(c=>c.ts+RESOLUTION_MS[s.signalTf]<=nowMs)?.ts+RESOLUTION_MS[s.signalTf];
 const delivery=directionDelivery({vwapReference,rows:histories['15m'],nowMs,settings:s,previous:previousDirection??null})??{};
 const waitMuted=decision.action==='WAIT'&&!s.every5mStatus;
 if(!s.directionAlerts||waitMuted){delivery.directionChanged=false;delivery.periodicDue=false;}
 if(s.every5mStatus&&latest5mClose>(lastCloses['5m']??0)){
  delivery.periodicDue=true;
  delivery.statusClose=latest5mClose;
  fastCloses['5m']=latest5mClose;
 }
 const report=reportParts({market,strategies:s.strategies,delivery,decision,charts,events,frame:s.signalTf,nowMs:Number.isFinite(close)?close:nowMs,details:lines.join('\n'),sharedDetails,textEnabled:s.telegramText});
 const triggers=events.sort((a,b)=>a.close-b.close).map(e=>e.frame+' '+formatIstTimestamp(e.close)+' • '+e.message);
 const fastEvents=events.filter(e=>fastFrames.includes(e.frame));
 const latest=fastEvents.at(-1);
 const fastSummary=latest?fastEvents.length+' fast candle event(s) • '+latest.frame+' '+formatIstTimestamp(latest.close)+' • '+latest.message:null;
 const eventReports=eventReports629({
  market,
  events,
  charts,
  settings:s,
  nowMs,
  primary:report.silent===false?primaryCandle629(decision,s.signalTf):null
 });

 return {eventReports,approvedEvents:approved629Events(events,nowMs),dataReasons,report,decision,missedEntry,nextDirection:delivery?.nextState,muted:quietTime(s,nowMs),charts,fastCloses,fastSummary,details:s.details,triggered:triggers.length>0,text:[...(s.strategies.length?[s.strategies.join(' + ')]:[]),s.signalTf+' • '+decision.action,...triggers,...lines].join('\n\n')};
}
