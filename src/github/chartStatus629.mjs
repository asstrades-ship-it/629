import {waitReason} from './waitReason.mjs';

export const ENTRY_COLORS_629={BUY:[0,0,255],SELL:[255,0,0],WAIT:[255,215,0],HOLD:[0,128,0],SL:[255,0,0],EXIT:[255,0,0],TARGET:[0,128,0]};
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'-';
const entryType=(side,reason)=>side==='BUY'?(reason==='WMA12_HIGH_BREAKOUT'?'STRONG LONG':'LONG'):(reason==='WMA12_LOW_BREAKDOWN'?'STRONG SHORT':'SHORT');

export function chartEntryReason629(side,reason){
 if(side==='BUY'){
  if(reason==='CONFIRMED_RETEST_NO_FRESH_CROSSOVER')
   return 'WMA12 HIGH BUY RETEST CONFIRMED';
  if(reason==='WMA12_HIGH_BREAKOUT')
   return 'WMA12 HIGH BUY BREAKOUT';
  if(reason==='WMA12_CLOSE_LONG')
   return 'WMA12 CLOSE BUY CROSSOVER';
 }
 if(side==='SELL'){
  if(reason==='CONFIRMED_RETEST_NO_FRESH_CROSSOVER')
   return 'WMA12 LOW SELL RETEST CONFIRMED';
  if(reason==='WMA12_LOW_BREAKDOWN')
   return 'WMA12 LOW SELL BREAKDOWN';
  if(reason==='WMA12_CLOSE_SHORT')
   return 'WMA12 CLOSE SELL CROSSUNDER';
 }
 return null;
}
export function chartStatus629({frame,selected,decision,primary,settings,bar,span,lastClose=0,eligible=true}){
 const at=bar.ts+span;
 const actual=selected?decision:primary;
 let signal=actual?.action??'WAIT';
 if(!selected&&(!eligible||!['BUY','SELL'].includes(signal)))signal='WAIT';
 const plan=selected?(decision?.completedPlan??decision?.plan):(['BUY','SELL'].includes(signal)?primary?.plan:null);
 if(selected&&signal==='WAIT'&&decision?.plan&&decision.reason!=='WAIT_DATA'&&!String(decision.reason).startsWith('WAIT DATA'))signal='HOLD';
 const type=plan?.entryType?.replaceAll('_',' ')??(plan?entryType(plan.side,plan.reason):null);
 let reason=null;
 if(signal==='WAIT'){
  if(!eligible)reason='ENTRY OR FRAME DISABLED';
  else if(primary?.reason==='NO_PRIMARY_ENTRY'&&(!selected||['NO_SIGNAL','NO_PRIMARY_ENTRY'].includes(decision?.reason))) reason='NO FRESH ENTRY SIGNAL';
  else if(selected&&decision?.reason==='NO_SIGNAL'&&['BUY','SELL'].includes(primary?.action))reason='NO NEW AUTHORIZED ENTRY';
  else if(String(actual?.reason).startsWith('WAIT DATA'))reason=actual.reason;
  else reason=waitReason(actual,settings)??'NO FRESH ENTRY SIGNAL';
 }
 if(signal==='HOLD'&&decision?.plan?.managementState==='EXIT_WARNING')reason='WAIT FOR EXIT';
 const marker=plan&&['BUY','SELL'].includes(plan.side)&&Number.isFinite(plan.entry)&&Number.isSafeInteger(plan.closed)
   ?{side:plan.side,price:plan.entry,closedAt:plan.closed,fresh:plan.closed>lastClose,authorized:selected,completed:true}:null;
 const terminal=selected&&['SL','TARGET','EXIT'].includes(signal)&&Number.isSafeInteger(decision.closed)
   ?{side:signal,price:decision.price,closedAt:decision.closed,fresh:decision.closed>lastClose}:null;
 const statusText=[selected?'ENTRY FRAME':'CHART ONLY',type,reason??(signal==='HOLD'?'ACTIVE CYCLE':null)].filter(Boolean).join(' / ');
 const terminalAction=['SL','TARGET','EXIT'].includes(signal);
 const tradePrice=terminalAction?decision?.price:bar.close;
 const points=selected&&plan&&['BUY','SELL'].includes(plan.side)&&Number.isFinite(plan.entry)&&Number.isFinite(tradePrice)?(tradePrice-plan.entry)*(plan.side==='BUY'?1:-1):null;
 // T1 is the recorded original 1R milestone, not the configured final target.
 // Do not infer risk from a possibly moved stop, or invent a missing milestone.
 const sign=plan?.side==='BUY'?1:plan?.side==='SELL'?-1:0;
 const risk=plan?.risk;
 const t1=sign&&Number.isFinite(plan?.entry)&&Number.isFinite(plan?.target)&&Number.isFinite(risk)&&risk>0&&(plan.target-plan.entry)*sign>risk
  ?plan.entry+sign*risk:null;
 const tradeLevels=selected&&plan&&!terminalAction?[['ENTRY',plan.entry],['T1',t1],['TARGET',plan.target],['SL',plan.stop]].filter(([,value])=>Number.isFinite(value)):[];
 const levelText=plan?('ENTRY '+fmt(plan.entry)+'  SL '+fmt(plan.stop)+(Number.isFinite(t1)?'  T1 '+fmt(t1):'')+'  TARGET '+fmt(plan.target)+(points===null?'':'  PTS '+(points>=0?'+':'')+fmt(points))):'';
 const entryReasonText=selected&&plan?.side===signal?chartEntryReason629(signal,plan.reason):null;
 return {entryReasonText,signal,entryType:type,waitReason:reason,statusText,signalMarker:marker,terminalMarker:terminal,levelText,tradeLevels,points,entryAuthorized:selected&&['BUY','SELL'].includes(signal),signalScope:selected?'ENTRY':'CHART_ONLY',signalFresh:!!marker?.fresh};
}
export function chartMaTrend629(overlays){
 const values=['WMA12C','WMA144C','EMA21C','EMA50C','EMA200C'].map(k=>overlays[k]?.values?.at(-1));
 if(!values.every(Number.isFinite))return 'WAIT DATA';
 const base=values[4],mas=values.slice(0,4);
 return mas.every(x=>x>base)?'LONG':mas.every(x=>x<base)?'SHORT':'MIXED';
}
export function chartCrosses629(rows,overlays,span,latest=[]){
 const out=[...latest];
 for(const [name,key] of [['WMA12 CLOSE','WMA12C'],['WMA12 HIGH','WMA12H'],['WMA12 LOW','WMA12L'],['VWAP','VWAPC']]){
  const series=overlays[key]?.values??(key==='VWAPC'?overlays.VWAP_STANDARD?.values:null);
  if(!series||series.length!==rows.length)continue;
  for(let i=rows.length-1;i>=1;i--){
   const a=series[i-1],b=series[i],p=rows[i-1],c=rows[i];
   if(![a,b,p.close,c.close].every(Number.isFinite))continue;
   // The daily VWAP series must not report a reset as a crossing.
   if(key==='VWAPC'&&Math.floor(p.ts/86400000)!==Math.floor(c.ts/86400000))continue;
   const direction=p.close<=a&&c.close>b?'ABOVE':p.close>=a&&c.close<b?'BELOW':null;
   if(direction){out.push({pair:'PRICE/'+name,direction,closedAt:c.ts+span,price:c.close,value:b,difference:c.close-b,fresh:i===rows.length-1});break;}
  }
 }
 return out.sort((a,b)=>b.closedAt-a.closedAt);
}
export function exactMarkerIndex629(rows,span,closedAt){
 if(!Number.isFinite(span)||!Number.isSafeInteger(closedAt))return -1;
 return rows.findIndex(c=>Number.isSafeInteger(c.ts)&&c.ts+span===closedAt);
}
// Two 7-pixel text rows in the compact panel header, never inside the candle plot.
export function chartNoteLines629(retest,breakout){
 const words=[retest,breakout].filter(Boolean).join(' | ').trim().split(/\s+/).filter(Boolean);
 const rows=[];
 for(const word of words){
  const last=rows.at(-1);
  if(last&&last.length+1+word.length<=74)rows[rows.length-1]=last+' '+word;
  else {
   for(let i=0;i<word.length;i+=74)rows.push(word.slice(i,i+74));
  }
 }
 if(rows.length>2)rows[1]=rows[1].slice(0,71)+'...';
 return rows.slice(0,2);
}
export function drawChartMarkers629({p,rows,span,X,Y,rect,label,top,plotHeight,plotWidth}){
 const purple=[126,34,206],white=[255,255,255];
 const crosses=new Set();
 for(const event of p.crosses??[]){
  const i=exactMarkerIndex629(rows,span,event.closedAt);
  if(i<0||crosses.has(i))continue;
  crosses.add(i);
  const x=X(i),y=Math.max(top, Y(rows[i].high)-5);
  rect(x-3,y-2,7,3,purple);
  rect(x,y-5,1,9,purple);
 }
 for(const marker of [p.signalMarker,p.terminalMarker]){
  if(!marker)continue;
  const i=exactMarkerIndex629(rows,span,marker.closedAt);
  if(i<0)continue;
  const x=X(i),y=Math.max(top+2,Math.min(top+plotHeight-10,Y(rows[i].close)));
  const color=ENTRY_COLORS_629[marker.side]??purple;
  // Draw a hollow outline around the candle close; preserve the candle body.
  rect(x-6,y-6,13,2,color);rect(x-6,y+5,13,2,color);rect(x-6,y-4,2,9,color);rect(x+5,y-4,2,9,color);
  const tag=(marker.authorized===false?'C':'')+({BUY:'B',SELL:'S',TARGET:'TG',EXIT:'EX',SL:'SL'}[marker.side]??marker.side),tx=Math.max(8,Math.min(plotWidth-tag.length*6-6,x-10)),ty=Math.max(top, y-17);
  rect(tx,ty,tag.length*6+4,10,color);label(tx+2,ty+1,tag,white,1);
 }
}
