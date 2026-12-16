import {STRATEGIES_26} from '../core/constants.mjs';
import {evaluateStrategySignal} from '../engine/strategies26.mjs';
import {STATUS_TFS} from '../engine/mtfStatus.mjs';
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
 const defaults={strategies:[],details:true,alertFrames:STATUS_TFS,frames:groups.slice(0,2).flat(),summary:false,widths:{},indicators:keys,alerts:['status','cross','break','retest'],charts:true,master:true,volume:true,atr:true,levels:true};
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
 const panels=[],charts=[],lines=['ASSTRADES BTCUSD • completed candles'];
 const fresh=(frame,ts)=>ts+RESOLUTION_MS[frame]>Math.floor(nowMs/RESOLUTION_MS[tf])*RESOLUTION_MS[tf]-RESOLUTION_MS[tf];
 const triggers=changes.filter(e=>s.alertFrames.includes(e.tf)&&fresh(e.tf,e.ts)&&s.alerts.includes(e.pair?'cross':'status'))
  .map(e=>e.tf+' '+(e.pair?e.pair.join(' / ')+' '+e.direction:e.previousStatus+' → '+e.status));
 for(const frame of s.frames){
  const rows=histories[frame];
  if(!rows){lines.push(frame+' WAIT DATA');panels.push({tf:frame,missing:true});continue;}
  const c=rows.at(-1),b=computeIndicatorBundle(rows),o=hlcOverlays(rows,b);
  const {state,event}=replayRange(rows,frame,b,o);
  if(event&&s.alertFrames.includes(frame)&&fresh(frame,c.ts)&&s.alerts.includes(event.phase.startsWith('RETEST')?'retest':'break'))
   triggers.push(frame+' '+event.phase+' '+fmt(event.low)+' – '+fmt(event.high));
  if(s.alertFrames.includes(frame)&&fresh(frame,c.ts)){
   const retests={};
   for(const id of s.strategies){
    // S24 checks the MA zone retest against both of its component lines.
    const lines=id==='S05'?['wma12']:id==='S06'?['ema21']:id==='S24'?['wma12','ema21']:[];
    for(const line of lines){
     if(line in retests)continue;
     let state=null;
     for(const [i,bar] of rows.entries()){
      const level=b[line][i];
      if(Number.isFinite(level))state=stepRetestState(state,bar,level,state?.direction||(bar.close>level?'LONG':'SHORT'));
     }
     retests[line]=state;
    }
    const retestState=lines.map(k=>retests[k]).find(r=>r?.confirmed);
    const signal=evaluateStrategySignal(id,{...b,candles:rows,i:rows.length-1,orb:b.orbByIndex.at(-1),retestState});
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
  if(selected.some(p=>!p.missing))charts.push({panels:selected,caption:'ASSTRADES BTCUSD • Research • '+selected.map(p=>p.tf).join(' / ')+' • Closed candles UTC'});
 }
 if(s.summary)charts.push({summary:panels,caption:'ASSTRADES BTCUSD • Master Summary • Research'});
 return {charts,details:s.details,triggered:triggers.length>0,text:[...triggers,...lines].join('\n\n')};
}
