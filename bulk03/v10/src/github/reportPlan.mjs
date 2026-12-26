import {splitTelegramReport629} from './telegramText629.mjs';
import {sizeNetTrade} from '../engine/backtester.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {classify629Event} from './approvedEvents629.mjs';

// Research scenarios only. A stop wins when both barriers occur in one bar.
// Live estimates only. Delta India GST applies to both commissions, not notional or funding.
function sizeAlertTrade(input){
 const {entry,stop,side,rr,spec}=input;
 const d=side==='LONG'?1:-1, tick=spec.tickSize, feeRate=spec.feeRate*1.18;
 if(!(d*(entry-stop)>0&&stop>0&&entry>0&&rr>0))return null;
 const result=sizeNetTrade({...input,spec:{...spec,feeRate}});
 if(!result)return null;
 const net=trigger=>{
  const fill=Math.round(trigger*(1-d*spec.slippagePct)/tick)*tick;
  return d*(fill-entry)-feeRate*(entry+fill)-entry*spec.fundingRatePer8h*3;
 };
 // Rounding a slipped fill to a tick can undershoot the requested net multiple.
 const loss=-net(stop);
 if(!(loss>0))return null;
 let target=result.target;
 if(net(target)<rr*loss)target=Math.round(target/tick+d)*tick;
 if(!(target>0&&net(target)>=rr*loss))return null;
 const cap=Math.min(spec.positionLimit??Infinity,(spec.notionalLimit??Infinity)/(entry*spec.contractSizeUsd));
 const qty=Math.min(result.qty,Math.floor(cap/spec.lotSize)*spec.lotSize);
 if(!Number.isSafeInteger(qty)||qty<(spec.minimum??spec.lotSize))return null;
 return {qty,target,plannedRiskInr:loss*qty*spec.contractSizeUsd*input.fx,estimatedNetRR:net(target)/loss};
}
// Compatibility for legacy BTC-only offline callers. Scheduled calls supply validated metadata.
const legacyBtc09={lotSize:1,tickSize:0.5,contractSizeUsd:0.001,marginRate:0.05,feeRate:0.0005,slippagePct:0.0002,fundingRatePer8h:0.0001};
function alertSizing(side,entry,stop,rr,spec=legacyBtc09){
 const long=side==='BUY';
 return sizeAlertTrade({side:long?'LONG':'SHORT',entry,stop,budget:500,capital:10000,spec,fx:85,rr});
}
export function reportPlan({market,product,previous,rows,frame,signal,atr,rr,signalOnly=false,nowMs=Date.now()}){
 const bar=rows?.at(-1);
 if(!bar)return {action:'WAIT',reason:'WAIT_DATA',plan:previous??null};
 const span=RESOLUTION_MS[frame],closed=bar.ts+span;
 if(!Number.isFinite(nowMs)||!span||closed>nowMs||
    rows.some((c,i)=>!Number.isSafeInteger(c.ts)||c.ts%span!==0||(i>0&&c.ts!==rows[i-1].ts+span)))
  return {action:'WAIT',reason:'WAIT_DATA',plan:previous??null};
 if(previous&&previous.frame!==frame)
  return {action:'WAIT',reason:'ACTIVE_TRADE_ORIGINAL_TIMEFRAME',plan:previous};
 if(previous?.frame===frame){
  if(closed<=previous.closed)return {action:'WAIT',reason:'HOLD',plan:previous};
  const long=previous.side==='BUY';
  const wma12At=i=>{
   const window=rows.slice(i-11,i+1);
   if(window.length!==12||!window.every(c=>Number.isFinite(c.close)))return NaN;
   return window.reduce((sum,c,j)=>sum+c.close*(j+1),0)/78;
  };
  const terminalDecision=()=>{
  for(let i=0;i<rows.length;i++){
   const c=rows[i];
   if(c.ts<previous.closed)continue;
   const at=c.ts+span;
   if(long?c.low<=previous.stop:c.high>=previous.stop)
    return {action:'SL',price:previous.stop,closed:at,completedPlan:previous};
   if(long?c.high>=previous.target:c.low<=previous.target)
    return {action:'TARGET',price:previous.target,closed:at,completedPlan:previous};
   if(i<12)continue;
   const a=wma12At(i-1),b=wma12At(i);
   const p=rows[i-1];
   const crossed=long
    ?p.close>=a&&c.close<b
    :p.close<=a&&c.close>b;
   if(Number.isFinite(a)&&Number.isFinite(b)&&crossed)
    return {action:'EXIT',reason:'WMA12_CLOSE_EXIT',price:c.close,closed:at,completedPlan:previous};
  }
  if(signal&&signal.action!=='WAIT'&&signal.action!==previous.side)return {action:'EXIT',price:bar.close,closed,completedPlan:previous};
  return null;
  };
  const terminal=terminalDecision();
  const managementEvents=[];
  let state=previous.managementState??'NORMAL';
  let cursor=previous.managementClosed??previous.closed;
  const wmaAt=(i,key)=>{
   const w=rows.slice(i-11,i+1);
   if(w.length!==12||!w.every(c=>Number.isFinite(c[key])))return NaN;
   return w.reduce((sum,c,j)=>sum+c[key]*(j+1),0)/78;
  };
  const key=long?'high':'low';
  for(let i=12;i<rows.length;i++){
   const c=rows[i],at=c.ts+span;
   if(terminal&&at>=terminal.closed)break;
   if(at<=cursor||c.ts<previous.closed)continue;
   const a=wmaAt(i-1,key),b=wmaAt(i,key);
   if(!Number.isFinite(a)||!Number.isFinite(b))break;
   const wasStrong=long?rows[i-1].close>a:rows[i-1].close<a;
   const isStrong=long?c.close>b:c.close<b;
   let event=null;
   if(isStrong&&state==='EXIT_WARNING'){
    state='STRONG';
    event='RECOVERY';
   }else if(isStrong&&!wasStrong&&state!=='STRONG'){
    state='STRONG';
    event=long?'STRONG_LONG':'STRONG_SHORT';
   }else if(!isStrong&&wasStrong&&state==='STRONG'){
    state='EXIT_WARNING';
    event='WAIT_FOR_EXIT';
   }else if(isStrong&&state==='NORMAL'){
    state='STRONG';
   }
   cursor=at;
   if(event)managementEvents.push({
    type:event,frame,closed:at,price:c.close,
    managementState:state
   });
  }
  if(terminal){
   return managementEvents.length
    ?{...terminal,managementEvents}
    :terminal;
  }
  if(cursor>(previous.managementClosed??previous.closed)){
   const event=managementEvents.at(-1)?.type??null;
   return {
    action:'WAIT',
    reason:state==='EXIT_WARNING'?'WAIT_FOR_EXIT':event??'HOLD',
    managementEvent:event,
    managementEvents,
    plan:{...previous,managementState:state,managementClosed:cursor}
   };
  }
  return {action:'WAIT',reason:'HOLD',plan:previous};
 }
 if(closed!==Math.floor(nowMs/span)*span)return {action:'WAIT',reason:'WAIT_DATA'};
 if(!signal||signal.action==='WAIT')return {action:'WAIT',reason:signal?.reason??'NO_SIGNAL'};
 if(signalOnly){
  if(!['BUY','SELL'].includes(signal.action))return {action:'WAIT',reason:'NO_SIGNAL'};
  const entry=bar.close,long=signal.action==='BUY',risk=1.5*atr,sign=long?1:-1;
  const stop=entry-sign*risk,target=entry+sign*risk*rr;
  if(!Number.isFinite(risk)||risk<=0||!Number.isFinite(entry)||entry<=0||stop<=0||target<=0)
   return {action:'WAIT',reason:'INVALID_STOP'};
  const strong=long
   ?signal.reason==='WMA12_HIGH_BREAKOUT'
   :signal.reason==='WMA12_LOW_BREAKDOWN';
  const entryType=strong
   ?(long?'STRONG_LONG':'STRONG_SHORT')
   :(long?'LONG':'SHORT');
  return {
   action:signal.action,
   entryType,
   plan:{
    side:signal.action,
    entry,stop,target,risk,
    signalOnly:true,rr,frame,closed,market,
    reason:signal.reason,
    entryType,
    managementState:strong?'STRONG':'NORMAL',
    managementClosed:closed
   }
  };
 }
 const spec=market===undefined?legacyBtc09:product;
 if(market!==undefined&&(!spec?.ok||spec.market!==market))return {action:'WAIT',reason:'INVALID_PRODUCT_DATA'};
 if(!['BUY','SELL'].includes(signal.action))return {action:'WAIT',reason:'NO_SIGNAL'};
 const entry=bar.close,long=signal.action==='BUY',tick=spec.tickSize;
 const stop=Number((Math.round((entry+(long?-1:1)*1.5*atr)/tick)*tick).toPrecision(14));
 const distance=long?entry-stop:stop-entry;
 if(!Number.isFinite(atr)||atr<=0||!Number.isFinite(entry)||entry<=0||
    !Number.isFinite(stop)||stop<=0||!Number.isFinite(distance)||distance<=0)return {action:'WAIT',reason:'INVALID_STOP'};
 const sizing=alertSizing(signal.action,entry,stop,rr,spec);
 if(!sizing)return {action:'WAIT',reason:'RISK_LIMIT'};
 return {action:signal.action,plan:{side:signal.action,entry,stop,target:sizing.target,rr,frame,closed,...(market?{market,spec,qty:sizing.qty,plannedRiskInr:sizing.plannedRiskInr,estimatedNetRR:sizing.estimatedNetRR}:{})}};
}

export function reportParts({market="BTCUSD",strategies,decision,charts,events=[],frame,nowMs,details,delivery,page,sharedDetails='',textEnabled=true}){
 const {action}=decision;
 const plan=decision.completedPlan??decision.plan;
 const actionable=['BUY','SELL','EXIT','SL','TARGET'].includes(action);
 const stamp=formatIstTimestamp(decision.closed??(actionable?plan?.closed:delivery?.statusClose)??nowMs);
 const side=plan?.side==='BUY'?'🔵 BUY / LONG':plan?.side==='SELL'?'🔴 SELL / SHORT':'';
 const label=action==='BUY'||action==='SELL'?'FRESH '+action+' • '+side:action;
 const ids=strategies?.join('+')||'WMA12 HIGH/LOW';
 const names=page?.strategy??'';
 const title='629 '+market+' • '+frame+' • '+label+' • '+ids+(names&&names!==ids&&names.length<=160?' / '+names:'');
 const photos=charts.map(c=>{
  const fullCaption=String(c.caption??'').replace(' • Research','');
  const heading=c.pageNumber?fullCaption.slice(0,880):fullCaption.split('\n')[0].slice(0,100);
  let caption=[title,stamp,heading].filter(Boolean).join('\n');
  const reasons=page?.reasons??(actionable?[decision.reason]:[]);
  const unique=[...new Set(reasons.filter(Boolean))];
  for(const [i,reason] of unique.entries()){
   const line=(i?'\n• ':'\nWAIT — ')+reason;
   if(caption.length+line.length>970){caption+='\n+'+(unique.length-i)+' more';break;}
   caption+=line;
  }
  return {...c,caption};
 });
 if(!actionable){
  const infoEvents=[...events].filter(e=>e.message.startsWith('WMA12 CLOSE CROSSOVER')||e.message.startsWith('STRONG LONG')||e.message.startsWith('STRONG SHORT')||e.message.startsWith('VWAP CROSSOVER')||e.message.startsWith('VWAP RETEST')||
   /crossed (?:ABOVE|BELOW)\b| → |^BREAKOUT\b|^BREAKDOWN\b|^FAILED_|^RETEST_(?:BUY|SELL)\b|^S\d+ .*RETEST/.test(e.message))
   .sort((a,b)=>a.close-b.close);
  const wmaCross=infoEvents.some(e=>/WMA12 CLOSE CROSSOVER|STRONG (?:LONG|SHORT)/.test(e.message));
  const periodic=!!delivery&&(delivery.directionChanged||delivery.periodicDue);
  const retest=infoEvents.some(e=>/\bRETEST\b|RETEST_/.test(e.message));
  const main=photos.find(c=>c.pageNumber===1);
  let selectedPhotos=[];
  if(wmaCross||retest)selectedPhotos=photos;
  else if(main&&(periodic||infoEvents.length))selectedPhotos=[main];
  else if(periodic)selectedPhotos=photos;
  const messages=textEnabled&&infoEvents.length
   ?[['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL',sharedDetails||('629 '+market+' • '+frame+' • INFORMATION ONLY'),
     ...infoEvents.map(e=>e.frame+' '+formatIstTimestamp(e.close)+' • '+e.message)].join('\n').slice(0,3900)]
   :[];
  const eventClose=infoEvents.at(-1)?.close;
  const eventKey=Number.isSafeInteger(eventClose)?[frame,eventClose-RESOLUTION_MS[frame],'INFO'].join(':'):
   Number.isSafeInteger(delivery?.statusClose)?['5m',delivery.statusClose-RESOLUTION_MS['5m'],'PAGE1'].join(':'):undefined;
  const silent=!messages.length&&!selectedPhotos.length;
  return {messages,charts:selectedPhotos,fallback:'',silent,eventKey,eventClose};
 }
 const alertHeading=['BUY','SELL'].includes(action)?'SIGNAL ALERT — FRESH '+action+' — AUTO ORDERS OFF':'TRADE MANAGEMENT ALERT — '+action+' — NOT A NEW ENTRY — AUTO ORDERS OFF';
 const lines=[alertHeading,title,'Candle close: '+stamp].filter(Boolean);
 if(decision.completedPlan){
  lines.push(side+' • '+action+' level: '+decision.price.toFixed(2));
  lines.push('Entry candle close: '+formatIstTimestamp(plan.closed));
 }
 else lines.push('ENTRY CONFIRMED');
 if(plan)lines.push('Entry: '+plan.entry.toFixed(2),'SL: '+plan.stop.toFixed(2),
  'Target: '+plan.target.toFixed(2));
 lines.push('Auto orders OFF');
 const updates=[];
 const sameCandle=[...new Map(events.filter(e=>e.frame===(plan?.frame??frame)&&e.close===(decision.closed??plan?.closed)).map(e=>[e.message,e])).values()];
 const eventNotes=sameCandle.filter(e=>classify629Event(e.message)).map(e=>e.message);
 for(const event of sameCandle.sort((a,b)=>a.close-b.close)){
  const target=classify629Event(event.message)||/BREAK|BROKE|RETEST|TARGET|EXIT|\bSL\b/.test(event.message)?lines:updates;
  target.push(event.frame+' '+formatIstTimestamp(event.close)+' '+event.message);
 }
 // A recovered event belongs to the hit candle, even when this scan ran later.
 const context=updates.join('\n');
 const fullBody=[
  ...lines.slice(1),
  ...(plan?.reason||decision.reason
   ?['Signal reason: '+(plan?.reason??decision.reason)]:[]),
  context,
  ...(sharedDetails
   ?['SCAN CONTEXT - NOT NECESSARILY EVENT CANDLE',sharedDetails]:[])
 ].filter(Boolean).join('\n');
 const eventClose=decision.closed??plan?.closed;
 const eventKey=Number.isSafeInteger(eventClose)
  ? [frame,eventClose-RESOLUTION_MS[frame],...(decision.completedPlan?[action]:[])].join(':')
  : undefined;
 return {eventKey,messages:textEnabled?splitTelegramReport629(alertHeading,market,fullBody):[],charts:charts.map((c,i)=>({...c,
  caption:[title,'Event close: '+stamp,...(!textEnabled?eventNotes:[]),c.caption].filter(Boolean).join('\n').slice(0,1000)})),fallback:'',silent:!textEnabled&&!charts.length};
}
