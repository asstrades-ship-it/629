import {STRATEGIES_26} from '../core/constants.mjs';
import {evaluateStrategySignal} from '../engine/strategies26.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {crossoversAt} from '../engine/mtfCrossovers.mjs';
import {STATUS_TFS,statusAt,statusTransition} from '../engine/mtfStatus.mjs';
import {hlcOverlays} from '../engine/hlc.mjs';
import {computeIndicatorBundle,evaluateMaZone,stepRetestState} from '../engine/indicators.mjs';
import {waitRange,stepWaitRange} from '../engine/waitRange.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {volumeStrength} from './volumeStrength.mjs';

const keys=['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C','VWAP_STANDARD'];
const groups=[['1m','3m','5m'],['15m','30m','1h'],['2h','4h'],['6h','1d']];
const allLines=[...keys,...['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP'].flatMap(k=>[k+'H',k+'L']),'VWAPC'];
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—';
export function monitorSettings(raw){
 const defaults={strategies:[],details:true,alertFrames:STATUS_TFS,frames:groups.slice(0,3).flat(),summary:true,widths:{},indicators:keys,alerts:['status','cross','break','retest'],charts:true,master:true,volume:true,atr:true,levels:true};
 const input=raw===undefined?{}:JSON.parse(raw);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_SETTINGS');
 for(const [key,value] of Object.entries(input)){
  if(!Object.hasOwn(defaults,key))throw Error('INVALID_SETTINGS');
  if(key==='widths'){
   if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([name,n])=>!allLines.includes(name)||!Number.isInteger(n)||n<1||n>6))throw Error('INVALID_SETTINGS');
   continue;
  }
  const choices=key==='indicators'?allLines:key==='strategies'?STRATEGIES_26.map(s=>s.id):key==='frames'?STATUS_TFS:defaults[key];
  if(Array.isArray(choices)){
   if(!Array.isArray(value)||new Set(value).size!==value.length||value.some(v=>!choices.includes(v))||
      (key==='frames'&&(!value.length||value.length>10)))throw Error('INVALID_SETTINGS');
  }else if(typeof value!=='boolean')throw Error('INVALID_SETTINGS');
 }
 return {...defaults,...input};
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
  const ma=Object.fromEntries(keys.map(k=>[k,overlays[k].values[i]]));
  state=waitRange({status,candles:candles.slice(i-11,i+1),ma,tf});
 }
 return {state,event};
}

const fastFrames=['1m','3m'];
function strategyEvents(rows,b,strategies,first,emit){
 if(!strategies.length)return;
 const retests={};
 for(let i=0;i<rows.length;i++){
  const bar=rows[i];
  for(const line of ['wma12','ema21']){
   const level=b[line][i];
   if(Number.isFinite(level))retests[line]=stepRetestState(retests[line],bar,level,retests[line]?.direction||(bar.close>level?'LONG':'SHORT'));
  }
  if(i<first)continue;
  for(const id of strategies){
   const lines=id==='S05'?['wma12']:id==='S06'?['ema21']:id==='S24'?['wma12','ema21']:[];
   const retestState=lines.map(k=>retests[k]).find(r=>r?.confirmed);
   const signal=evaluateStrategySignal(id,{...b,candles:rows,i,orb:b.orbByIndex[i],retestState});
   if(signal.action!=='WAIT')emit(i,id+' '+signal.reason);
  }
 }
}

export function telegramMonitor({histories,changes,nowMs,tf,settings:s,lastCloses={}}){
 const panels=[],charts=[],lines=['ASSTRADES BTCUSD • completed candles'],events=[];
 const fastCloses={...lastCloses};
 const fresh=(frame,ts)=>ts+RESOLUTION_MS[frame]>Math.floor(nowMs/RESOLUTION_MS[tf])*RESOLUTION_MS[tf]-RESOLUTION_MS[tf];
 function change(e){
  if(!e||!s.alertFrames.includes(e.tf)||!s.alerts.includes(e.pair?'cross':'status'))return;
  const message=e.pair?e.pair.join(' / ')+' '+e.direction:e.previousStatus+' → '+e.status;
  events.push({frame:e.tf,close:e.ts+RESOLUTION_MS[e.tf],message});
 }
 // Fast frames are evaluated below, including their newest candle exactly once.
 for(const e of changes)if(!fastFrames.includes(e.tf)&&fresh(e.tf,e.ts))change(e);
 for(const frame of new Set([...s.frames,...fastFrames])){
  const rows=histories[frame],visible=s.frames.includes(frame),span=RESOLUTION_MS[frame];
  if(!rows){
   if(visible){lines.push(frame+' WAIT DATA');panels.push({tf:frame,missing:true});}
   continue;
  }
  const c=rows.at(-1),b=computeIndicatorBundle(rows);
  let first=fresh(frame,c.ts)?rows.length-1:rows.length;
  if(fastFrames.includes(frame)){
   const after=lastCloses[frame]??c.ts;
   const start=rows.findIndex(row=>row.ts+span>after);
   first=start<0?rows.length:Math.max(200,start);
   if(start>=0&&start<200){
    console.warn('ASSTRADES_REPLAY_HISTORY_LIMIT',frame);
    lines.push(frame+' • Incomplete history before indicator warmup');
   }
   for(let i=first;i<rows.length;i++){
    change(statusTransition('BTCUSD',statusAt(rows,frame,b,i-1),statusAt(rows,frame,b,i)));
    for(const e of crossoversAt('BTCUSD',frame,rows,b,i))change(e);
   }
   fastCloses[frame]=Math.max(after,c.ts+span);
  }
  if(!visible)continue;
  const o=hlcOverlays(rows,b);
  const emit=(i,message)=>events.push({frame,close:rows[i].ts+span,message});
  const enabled=s.alertFrames.includes(frame);
  const {state}=replayRange(rows,frame,b,o,(i,event)=>{
   if(enabled&&i>=first&&s.alerts.includes(event.phase.startsWith('RETEST')?'retest':'break'))
    emit(i,event.phase+' '+fmt(event.low)+' – '+fmt(event.high));
  });
  if(enabled&&first<rows.length)strategyEvents(rows,b,s.strategies,first,emit);
  const price=k=>o[k].values.at(-1);
  const values=keys.map(price).filter(Number.isFinite);
  const above=values.filter(v=>c.close>v).length,below=values.filter(v=>c.close<v).length;
  const support=state?.low??Math.max(...values.filter(v=>v<c.close));
  const resistance=state?.high??Math.min(...values.filter(v=>v>c.close));
  const volume=volumeStrength(rows,{tf:frame,nowMs});
  const details=[
   frame+' • '+formatIstTimestamp(c.ts+RESOLUTION_MS[frame])+' • '+fmt(c.close),
   s.master&&'Master MA • price above '+above+' / below '+below+' of '+values.length,
   s.indicators.map(k=>k+' '+fmt(price(k))+(Number.isFinite(price(k))?c.close>price(k)?' ↑':c.close<price(k)?' ↓':' =':'')).join(' · '),
   s.volume&&'Volume '+fmt(c.volume)+' '+(volume.status==='OK'?fmt(volume.ratio)+'× '+volume.strength:''),
   s.atr&&'ATR14 '+fmt(b.atr14.at(-1)),
   s.levels&&'Support '+fmt(support)+' / Resistance '+fmt(resistance)+' • '+(state?.phase??'MA levels')
  ].filter(Boolean).join('\n');
  lines.push(details);
  panels.push({tf:frame,closedAt:c.ts+RESOLUTION_MS[frame],close:c.close,above,below,total:values.length,atr:s.atr?b.atr14.at(-1):null,phase:s.levels?state?.phase:null,
   candles:rows.slice(-60),volume:s.volume,
   levels:s.levels?[support,resistance].filter(Number.isFinite):[],
   overlays:Object.fromEntries(s.indicators.map(k=>[k,{enabled:true,color:o[k].color,style:o[k].style,width:s.widths[k]??3,values:o[k].values.slice(-60)}]))});
 }
 if(s.charts)for(const group of groups){
  const selected=group.map(t=>panels.find(p=>p.tf===t)).filter(Boolean);
  if(selected.some(p=>!p.missing))charts.push({panels:selected,caption:'ASSTRADES BTCUSD • Research • '+selected.map(p=>p.tf).join(' / ')+' • Closed candles IST'});
 }
 if(s.summary)charts.push({summary:panels,caption:'ASSTRADES BTCUSD • Master Summary • Research'});
 const triggers=events.sort((a,b)=>a.close-b.close).map(e=>e.frame+' '+formatIstTimestamp(e.close)+' • '+e.message);
 const fastEvents=events.filter(e=>fastFrames.includes(e.frame));
 const latest=fastEvents.at(-1);
 const fastSummary=latest?fastEvents.length+' fast candle event(s) • '+latest.frame+' '+formatIstTimestamp(latest.close)+' • '+latest.message:null;
 return {charts,fastCloses,fastSummary,details:s.details,triggered:triggers.length>0,text:[...triggers,...lines].join('\n\n')};
}
