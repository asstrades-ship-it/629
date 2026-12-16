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
   if(long?c.low<=previous.stop:c.high>=previous.stop)return {action:'SL',price:previous.stop};
   if(long?c.high>=previous.target:c.low<=previous.target)return {action:'TARGET',price:previous.target};
  }
  if(signal&&signal.action!=='WAIT'&&signal.action!==previous.side)return {action:'EXIT',price:bar.close};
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
 const {action,plan}=decision;
 const title='ASSTRADES BTCUSD • '+frame+' • '+action+' • Research';
 const context=plan?'Entry '+plan.entry+' · SL '+plan.stop+' · Target '+plan.target+' · net 1:'+plan.rr:
  decision.price?'Level '+decision.price:decision.reason;
 events.sort((a,b)=>a.close-b.close);
 const important=events.filter(e=>/BREAK|BROKE|RETEST|TARGET|EXIT|\bSL\b/.test(e.message));
 const text=[title,formatIstTimestamp(nowMs),context,...important.map(e=>e.frame+' '+formatIstTimestamp(e.close)+' '+e.message)].filter(Boolean).join('\n');
 const messages=[];
 if(delivery){
  const actionable=['BUY','SELL','EXIT','SL','TARGET'].includes(action);
  if(!actionable&&!delivery.directionChanged&&!delivery.periodicDue)return {messages:[],charts:[],fallback:'',silent:true};
  if(!actionable)return {messages:[],charts:charts.map(c=>({...c,caption:c.caption?.slice(0,1000)})),fallback:'',silent:false};
 }
 if(action!=='WAIT'||(!delivery&&(important.length||!charts.length))){
  for(const line of text.split('\n')){
   if(!messages.length||messages.at(-1).length+line.length>3500)messages.push('AUTOMATIC RESEARCH — NOT A LIVE SIGNAL');
   messages[messages.length-1]+='\n'+line;
  }
 }
 const updates=events.filter(e=>!important.includes(e)).map(e=>e.frame+' '+formatIstTimestamp(e.close)+' '+e.message).join('\n');
 return {messages,charts:charts.map((c,i)=>({...c,caption:[title,updates.slice(i*650,(i+1)*650),c.caption].filter(Boolean).join('\n').slice(0,1000)})),
  fallback:('AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n'+text+'\nImage unavailable\n'+details).slice(0,3900)};
}
