import {sizeNetTrade} from '../engine/backtester.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';

// Research scenarios only. A stop wins when both barriers occur in one bar.
export function reportPlan({previous,rows,frame,signal,atr,rr}){
 const bar=rows?.at(-1);
 if(!bar)return {action:'WAIT',reason:'WAIT_DATA',plan:previous??null};
 const closed=bar.ts+RESOLUTION_MS[frame];
 if(previous?.frame===frame){
  const long=previous.side==='BUY';
  for(const c of rows){
   if(c.ts<previous.closed)continue;
   if(long?c.low<=previous.stop:c.high>=previous.stop)return {action:'SL',price:previous.stop,closed:c.ts+RESOLUTION_MS[frame],completedPlan:previous};
   if(long?c.high>=previous.target:c.low<=previous.target)return {action:'TARGET',price:previous.target,closed:c.ts+RESOLUTION_MS[frame],completedPlan:previous};
  }
  if(signal&&signal.action!=='WAIT'&&signal.action!==previous.side)return {action:'EXIT',price:bar.close,closed,completedPlan:previous};
  return {action:'WAIT',reason:'HOLD',plan:previous};
 }
 if(!signal||signal.action==='WAIT'||!(atr>0))return {action:'WAIT',reason:signal?.reason??'NO_SIGNAL'};
 const entry=bar.close,long=signal.action==='BUY',stop=Math.round((entry+(long?-1:1)*1.5*atr)*2)/2;
 if(stop<=0)return {action:'WAIT',reason:'INVALID_STOP'};
 const spec={lotSize:1,tickSize:0.5,contractSizeUsd:0.001,marginRate:0.05,feeRate:0.0005,slippagePct:0.0002,fundingRatePer8h:0.0001};
 const sizing=sizeNetTrade({side:long?'LONG':'SHORT',entry,stop,budget:500,capital:10000,spec,fx:85,rr});
 if(!sizing)return {action:'WAIT',reason:'RISK_LIMIT'};
 return {action:signal.action,plan:{side:signal.action,entry,stop,target:sizing.target,rr,frame,closed}};
}

export function reportParts({decision,charts,events,frame,nowMs,details,delivery}){
 const {action}=decision;
 const plan=decision.completedPlan??decision.plan;
 const actionable=['BUY','SELL','EXIT','SL','TARGET'].includes(action);
 const stamp=formatIstTimestamp(decision.closed??(actionable?plan?.closed:null)??nowMs);
 const side=plan?.side==='BUY'?'🔵 BUY / LONG':plan?.side==='SELL'?'🔴 SELL / SHORT':'';
 const label=action==='BUY'||action==='SELL'?side:action;
 const title='629 BTCUSD • '+frame+' • '+label+' • Research';
 const photos=charts.map(c=>({...c,caption:[title,stamp,String(c.caption??'').split('\n')[0].slice(0,100)].join('\n')}));
 if(!actionable){
  const silent=!photos.length||!!delivery&&!delivery.directionChanged&&!delivery.periodicDue;
  return {messages:[],charts:silent?[]:photos,fallback:'',silent};
 }
 const lines=['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL',title,'Candle close: '+stamp];
 if(decision.completedPlan)lines.push(side+' • '+action+' level: '+decision.price.toFixed(2));
 else lines.push('ENTRY CONFIRMED (RESEARCH)');
 if(plan)lines.push('Entry: '+plan.entry.toFixed(2),'SL: '+plan.stop.toFixed(2),
  'Target: '+plan.target.toFixed(2),'Estimated net RR: 1:'+plan.rr);
 lines.push('Auto orders OFF');
 for(const event of [...events].sort((a,b)=>a.close-b.close)){
  if(/BREAK|BROKE|RETEST|TARGET|EXIT|\bSL\b/.test(event.message))
   lines.push(event.frame+' '+formatIstTimestamp(event.close)+' '+event.message);
 }
 return {messages:[lines.join('\n').slice(0,3900)],charts:charts.map(c=>({...c,
  caption:[title,stamp,c.caption].filter(Boolean).join('\n').slice(0,1000)})),fallback:'',silent:false};
}
