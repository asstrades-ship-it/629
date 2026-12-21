import {hlcOverlays} from './hlc.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
import {STATUS_TFS} from './mtfStatus.mjs';
import {computeIndicatorBundle,stepRetestState} from './indicators.mjs';
export function collectMaLevels(histories,nowMs=Date.now()){
 const levels=[],missing=[];
 for(const tf of STATUS_TFS){
  const span=RESOLUTION_MS[tf],v=validateCandles(histories[tf],{timeframe:tf,nowMs});
  if(!v.ok||v.candles.length<200||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span){missing.push(tf);continue;}
  for(const [indicator,o] of Object.entries(hlcOverlays(v.candles))){
   const price=o.values.at(-1);if(Number.isFinite(price)&&price>0)levels.push({tf,indicator,price,ts:v.candles.at(-1).ts});
  }
 }
 return {levels,missing};
}
export function independentEntries(candles,tf,nowMs=Date.now()){
 const span=RESOLUTION_MS[tf],v=validateCandles(candles,{timeframe:tf,nowMs});
 if(!span||!v.ok||v.candles.length<201||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span)return [];
 const o=hlcOverlays(v.candles),c=v.candles.at(-1),p=v.candles.at(-2);
 return ['WMA12C','EMA21C'].flatMap(strategy=>{
 const a=o[strategy].values.at(-2),b=o[strategy].values.at(-1);
 if(![a,b].every(Number.isFinite))return [];
 const side=p.close<=a&&c.close>b?'BUY':p.close>=a&&c.close<b?'SELL':null;
 return side?[{strategy,side,tf,ts:c.ts,entry:c.close,indicatorPrice:b}]:[];
 });
}
export function masterTrend(histories,nowMs=Date.now()){
 const out={};
 const aggregate3m=()=>{
  const base=(histories?.['1m']??[]).filter(c=>c.ts+60000<=nowMs).sort((a,b)=>a.ts-b.ts);
  const out=[],span=180000,group=[];
  for(const c of base){
   if(!group.length&&c.ts%span!==0)continue;
   if(group.length&&c.ts!==group.at(-1).ts+60000)group.length=0;
   if(!group.length&&c.ts%span===0){} else if(!group.length)continue;
   group.push(c);
   if(group.length===3){
    out.push({ts:group[0].ts,open:group[0].open,high:Math.max(...group.map(x=>x.high)),low:Math.min(...group.map(x=>x.low)),close:c.close,volume:group.reduce((s,x)=>s+x.volume,0)});
    group.length=0;
   }
  }
  return out;
 };
 for(const tf of STATUS_TFS){
  const span=RESOLUTION_MS[tf];
  let source=histories?.[tf];
  if(tf==='3m'){
   const direct=validateCandles(source,{timeframe:tf,nowMs});
   if(!direct.ok||direct.candles.length<201)source=aggregate3m();
  }
  const v=validateCandles(source,{timeframe:tf,nowMs});
  if(!v.ok||v.candles.length<201||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span){out[tf]={status:'PENDING',reason:'WAIT_DATA',missing:true};continue;}
  const b=hlcOverlays(v.candles),w=b.WMA12C.values.at(-1),e=b.EMA21C.values.at(-1),a=b.EMA200C.values.at(-1);
  if(![w,e,a].every(Number.isFinite)){out[tf]={status:'PENDING',reason:'WAIT_DATA',missing:true};continue;}
  const positive=w>a&&e>a,negative=w<a&&e<a;
  out[tf]={status:positive?'CONFIRMED POSITIVE':negative?'CONFIRMED NEGATIVE':'MIXED',reason:positive?'CONFIRMED_POSITIVE':negative?'CONFIRMED_NEGATIVE':'MIXED',wma12:w,ema21:e,ema200:a,missing:false};
 }
 return out;
}
export function strongMovement({candles,atr,side,ts}){
 if(!Array.isArray(candles)||candles.length<2||!Number.isFinite(atr)||atr<=0||!['BUY','SELL'].includes(side))return {classification:'NORMAL',reason:'INSUFFICIENT_DATA'};
 const c=candles.at(-1),p=candles.at(-2);
 if(![c.open,c.close,c.high,c.low,p.close].every(Number.isFinite))return {classification:'NORMAL',reason:'INSUFFICIENT_DATA'};
 const direction=side==='BUY'?(c.close-p.close):(p.close-c.close);
 const body=Math.abs(c.close-c.open);
 const range=c.high-c.low;
 const strong=direction>0&&body>=atr*.5&&range>=atr*.75;
 return {classification:strong?'STRONG MOVEMENT':'NORMAL',reason:strong?'BODY_AND_RANGE_ABOVE_ATR':'BELOW_MOVEMENT_THRESHOLD',direction,body,range,atr,ts};
}
export function primaryEntry({histories,tf='5m',nowMs=Date.now(),rr=3,previousPlan=null}){
 const trends=masterTrend(histories,nowMs),trend1m=trends['1m'],trend3m=trends['3m'];
 if(!trend1m||trend1m.missing||trend1m.status==='MIXED'||trend1m.status==='PENDING'||!trend3m||trend3m.missing||trend3m.status==='MIXED'||trend3m.status==='PENDING'){
  const rawRows=(histories?.['5m']??[]).filter(c=>c.ts+300000<=nowMs),rawV=validateCandles(rawRows,{timeframe:'5m',nowMs});
  let rawCandidate=null;
  if(rawV.ok&&rawV.candles.length>=201){
   const c=rawV.candles.at(-1),p=rawV.candles.at(-2),o=hlcOverlays(rawV.candles);
   if(c.close>o.WMA12H.values.at(-1)&&c.close>p.close)rawCandidate={direction:'BUY',type:'WMA12_HIGH_BREAKOUT'};
   if(c.close<o.WMA12L.values.at(-1)&&c.close<p.close)rawCandidate={direction:'SELL',type:'WMA12_LOW_BREAKDOWN'};
  }
  return {action:'WAIT',reason:trend1m?.missing||trend3m?.missing?'WAIT_DATA':'WAIT_MASTER_TREND_CONFIRMATION',trend:{'1m':trend1m?.status??'PENDING','3m':trend3m?.status??'PENDING'},rawCandidate,rr};
 }
 const span=RESOLUTION_MS[tf],rows=(histories?.[tf]??[]).filter(c=>c.ts+span<=nowMs);
 const v=validateCandles(rows,{timeframe:tf,nowMs});
 if(!v.ok||v.candles.length<201||v.candles.at(-1)?.ts!==Math.floor(nowMs/span)*span-span)return {action:'WAIT',reason:'WAIT_DATA',trend:{'1m':trend1m.status,'3m':trend3m.status},rr};
 const c=v.candles.at(-1),p=v.candles.at(-2),b=hlcOverlays(v.candles),wma=b.WMA12C.values,wmaHigh=b.WMA12H.values,wmaLow=b.WMA12L.values;
 const wCur=wma.at(-1),wPrev=wma.at(-2),close=c.close,prevClose=p.close;
 if(![wCur,wPrev,close,prevClose].every(Number.isFinite)||!wmaHigh.at(-1)||!wmaHigh.at(-2)||!wmaLow.at(-1)||!wmaLow.at(-2))return {action:'WAIT',reason:'WAIT_DATA',trend:{'1m':trend1m.status,'3m':trend3m.status},rr};
 const positive=trend1m.status==='CONFIRMED POSITIVE'&&trend3m.status==='CONFIRMED POSITIVE',negative=trend1m.status==='CONFIRMED NEGATIVE'&&trend3m.status==='CONFIRMED NEGATIVE';
 let action=null,reason=null;
 if(positive){
  if(c.close>wmaHigh.at(-1)&&c.close>prevClose)action='BUY',reason='WMA12_HIGH_BREAKOUT';
  else if(p.close<=wPrev&&close>wCur)action='BUY',reason='WMA12_CLOSE_CROSSOVER_READY_LONG';
 }
 if(negative){
  if(c.close<wmaLow.at(-1)&&c.close<prevClose)action='SELL',reason='WMA12_LOW_BREAKDOWN';
  else if(p.close>=wPrev&&close<wCur)action='SELL',reason='WMA12_CLOSE_CROSSOVER_READY_SHORT';
 }
 if(!action){
  const level=wma.at(-1);
  if(Number.isFinite(level)){
   let state=null;
   for(let i=200;i<v.candles.length;i++){
    const candle=v.candles[i];
    const l=wma[i];
    if(!Number.isFinite(l))continue;
    state=stepRetestState(state,candle,l,state?.direction||(candle.close>l?'LONG':'SHORT'));
   }
   if(state?.confirmed&&positive&&state.direction==='LONG')action='BUY',reason='CONFIRMED_RETEST_NO_FRESH_CROSSOVER';
   if(state?.confirmed&&negative&&state.direction==='SHORT')action='SELL',reason='CONFIRMED_RETEST_NO_FRESH_CROSSOVER';
  }
 }
 if(!action)return {action:'WAIT',reason:'NO_PRIMARY_ENTRY',trend:{'1m':trend1m.status,'3m':trend3m.status},rr};
 const atr=computeIndicatorBundle(v.candles).atr14.at(-1);
 const sign=action==='BUY'?1:-1,risk=Number.isFinite(atr)&&atr>0?atr*1.5:0,stop=c.close-sign*risk;
 if(risk<=0||stop<=0)return {action:'WAIT',reason:'WAIT_DATA',trend:{'1m':trend1m.status,'3m':trend3m.status},rr};
 const targetRisk=risk*rr;
 const plan={side:action,entry:c.close,stop,target:c.close+sign*targetRisk,rr,frame:tf,closed:c.ts+span,reason};
 const movement=strongMovement({candles:v.candles,atr,side:action,ts:plan.closed});
 return {action,reason,trend:{'1m':trend1m.status,'3m':trend3m.status},plan,movement,rr};
}
export function smartMaPlan({entry,side,atr,levels=[],missing=[],minRR=3,atrMultiplier=1.5}){
 if(![entry,atr,minRR,atrMultiplier].every(Number.isFinite)||entry<=0||atr<=0||minRR<=0||atrMultiplier<=0||!['BUY','SELL'].includes(side))throw Error('INVALID_PLAN');
 const sign=side==='BUY'?1:-1,risk=atr*atrMultiplier,sl=entry-sign*risk;
 if(sl<=0)throw Error('INVALID_STOP');
 const valid=levels.filter(x=>Number.isFinite(x.price)&&x.price>0);
 const ahead=valid.filter(x=>sign*(x.price-entry)>0).sort((a,b)=>sign*(a.price-b.price));
 const behind=valid.filter(x=>sign*(x.price-entry)<0).sort((a,b)=>sign*(b.price-a.price));
 const targets=ahead.map(x=>({...x,rr:sign*(x.price-entry)/risk}));
 const fixed=[1,2,3,5].map(rr=>({rr,price:entry+sign*risk*rr})).filter(x=>x.price>0);
 const first=targets[0]??null;
 return {entry,side,sl,risk,fixed,targets,nearestObstacle:first,nearestSupport:behind[0]??null,missing:[...missing],status:missing.length?'WAIT_DATA':'RESEARCH_CANDIDATE',researchOnly:true,autoOrders:false,advisoryObstacles:[...targets],tradeEligibility:'SIGNAL_NOTIFICATION_ONLY',strongMovement:null};
}
