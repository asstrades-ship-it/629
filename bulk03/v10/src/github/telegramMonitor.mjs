import {evaluateStrategySignal} from '../engine/strategies26.mjs';
import {STATUS_TFS} from '../engine/mtfStatus.mjs';
import {hlcOverlays} from '../engine/hlc.mjs';
import {computeIndicatorBundle,evaluateMaZone} from '../engine/indicators.mjs';
import {waitRange,stepWaitRange} from '../engine/waitRange.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {volumeStrength} from './volumeStrength.mjs';

const keys=['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C','VWAP_STANDARD'];
const colors=['gold','cyan','pink','green','orange','violet'];
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—';
export function monitorSettings(raw){
 const defaults={strategies:[],details:true,alertFrames:STATUS_TFS,frames:['5m','15m','1h'],indicators:keys,alerts:['status','cross','break','retest'],charts:true,master:true,volume:true,atr:true,levels:true};
 const input=raw===undefined?{}:JSON.parse(raw);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_SETTINGS');
 for(const [key,value] of Object.entries(input)){
  if(!Object.hasOwn(defaults,key))throw Error('INVALID_SETTINGS');
  const choices=key==='strategies'?['S01','S02','S03','S04','S08','S09','S10','S11']:key==='frames'?STATUS_TFS:defaults[key];
  if(Array.isArray(choices)){
   if(!Array.isArray(value)||new Set(value).size!==value.length||value.some(v=>!choices.includes(v))||
      (key==='frames'&&(!value.length||value.length>4)))throw Error('INVALID_SETTINGS');
  }else if(typeof value!=='boolean')throw Error('INVALID_SETTINGS');
 }
 return {...defaults,...input};
}

// Reconstruct frozen ranges from completed history without a second durable ledger.
export function replayRange(candles,tf,b,overlays){
 let state,event;
 for(let i=199;i<candles.length;i++){
  const c=candles[i];
  event=null;
  if(state&&['WAIT','BREAKOUT','BREAKDOWN'].includes(state.phase)){
   ({state,event}=stepWaitRange(state,c));
   continue;
  }
  const zone=evaluateMaZone(c.close,b.wma12[i],b.ema21[i]);
  const status=b.adx14[i]<20?'CHOPPY':zone.allowedSide==='WAIT'?'MIXED':null;
  const ma=Object.fromEntries(keys.map(k=>[k,overlays[k].values[i]]));
  state=waitRange({status,candles:candles.slice(i-11,i+1),ma,tf});
 }
 return {state,event};
}

export function telegramMonitor({histories,changes,nowMs,tf,settings:s}){
 const charts=[],lines=['ASSTRADES BTCUSD • completed candles'];
 const fresh=(frame,ts)=>ts+RESOLUTION_MS[frame]>Math.floor(nowMs/RESOLUTION_MS[tf])*RESOLUTION_MS[tf]-RESOLUTION_MS[tf];
 const triggers=changes.filter(e=>s.alertFrames.includes(e.tf)&&fresh(e.tf,e.ts)&&s.alerts.includes(e.pair?'cross':'status'))
  .map(e=>e.tf+' '+(e.pair?e.pair.join(' / ')+' '+e.direction:e.previousStatus+' → '+e.status));
 for(const frame of s.frames){
  const rows=histories[frame];
  if(!rows){lines.push(frame+' WAIT DATA');continue;}
  const c=rows.at(-1),b=computeIndicatorBundle(rows),o=hlcOverlays(rows);
  const {state,event}=replayRange(rows,frame,b,o);
  if(event&&s.alertFrames.includes(frame)&&fresh(frame,c.ts)&&s.alerts.includes(event.phase.startsWith('RETEST')?'retest':'break'))
   triggers.push(frame+' '+event.phase+' '+fmt(event.low)+' – '+fmt(event.high));
  if(s.alertFrames.includes(frame)&&fresh(frame,c.ts)){
   for(const id of s.strategies){
    const signal=evaluateStrategySignal(id,{...b,candles:rows,i:rows.length-1});
    if(signal.action!=='WAIT')triggers.push(frame+' '+id+' '+signal.reason);
   }
  }
  const price=k=>o[k].values.at(-1);
  const values=keys.map(price).filter(Number.isFinite);
  const above=values.filter(v=>c.close>v).length,below=values.filter(v=>c.close<v).length;
  const support=state?.low??Math.max(...values.filter(v=>v<c.close));
  const resistance=state?.high??Math.min(...values.filter(v=>v>c.close));
  const volume=volumeStrength(rows,{tf:frame,nowMs});
  const details=[
   frame+' • '+new Date(c.ts+RESOLUTION_MS[frame]).toISOString().slice(0,16)+' UTC • '+fmt(c.close),
   s.master&&'Master MA • price above '+above+' / below '+below+' of '+values.length,
   s.indicators.map((k,i)=>k+' '+fmt(price(k))+(Number.isFinite(price(k))?c.close>price(k)?' ↑':c.close<price(k)?' ↓':' =':'')+(s.charts?' ('+colors[i]+')':'')).join(' · '),
   s.volume&&'Volume '+fmt(c.volume)+' '+(volume.status==='OK'?fmt(volume.ratio)+'× '+volume.strength:''),
   s.atr&&'ATR14 '+fmt(b.atr14.at(-1)),
   s.levels&&'Support '+fmt(support)+' / Resistance '+fmt(resistance)+' • '+(state?.phase??'MA levels')
  ].filter(Boolean).join('\n');
  lines.push(details);
  if(s.charts)charts.push({caption:'ASSTRADES BTCUSD • Research\n'+details,candles:rows.slice(-60),volume:s.volume,
   levels:s.levels?[support,resistance].filter(Number.isFinite):[],
   overlays:Object.fromEntries(s.indicators.map(k=>[k,{enabled:true,values:o[k].values.slice(-60)}]))});
 }
 return {charts,details:s.details,triggered:triggers.length>0,text:[...triggers,...lines].join('\n\n')};
}
