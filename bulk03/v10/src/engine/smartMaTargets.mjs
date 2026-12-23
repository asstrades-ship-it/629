import {evaluateVolumeFilter} from './volumeFilter.mjs';
import {sessionStudies} from './studies.mjs';
import {hlcOverlays} from './hlc.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
import {STATUS_TFS,statusAt} from './mtfStatus.mjs';
import {computeIndicatorBundle,evaluateVwapAlignment,calcWma,calcEma} from './indicators.mjs';
export function collectMaLevels(histories,nowMs=Date.now(),cached){
 const levels=[],missing=[];
 for(const tf of STATUS_TFS){
  const span=RESOLUTION_MS[tf],v=validateCandles(histories[tf],{timeframe:tf,nowMs});
  if(!v.ok||v.candles.length<200||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span){missing.push(tf);continue;}
  for(const [indicator,o] of Object.entries(cached?cached(tf):hlcOverlays(v.candles))){
   const price=o.values.at(-1);if(Number.isFinite(price)&&price>0)levels.push({tf,indicator,price,ts:v.candles.at(-1).ts});
  }
 }
 return {levels,missing};
}
export function independentEntries(candles,tf,nowMs=Date.now(),cached){
 const span=RESOLUTION_MS[tf],v=validateCandles(candles,{timeframe:tf,nowMs});
 if(!span||!v.ok||v.candles.length<201||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span)return [];
 const o=cached??hlcOverlays(v.candles),c=v.candles.at(-1),p=v.candles.at(-2);
 return ['WMA12C','EMA21C'].flatMap(strategy=>{
 const a=o[strategy].values.at(-2),b=o[strategy].values.at(-1);
 if(![a,b].every(Number.isFinite))return [];
 const side=p.close<=a&&c.close>b?'BUY':p.close>=a&&c.close<b?'SELL':null;
 return side?[{strategy,side,tf,ts:c.ts,entry:c.close,indicatorPrice:b}]:[];
 });
}
export function masterTrend(histories,nowMs=Date.now(),frames=STATUS_TFS,aggregate=true,bundles){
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
 for(const tf of frames){
  const span=RESOLUTION_MS[tf];
  let source=histories?.[tf]?.filter(c=>c.ts+span<=nowMs);
  if(aggregate&&tf==='3m'){
   const direct=validateCandles(source,{timeframe:tf,nowMs});
   if(!direct.ok||direct.candles.length<201)source=aggregate3m();
  }
  const v=validateCandles(source,{timeframe:tf,nowMs});
  if(!v.ok||v.candles.length<201||v.candles.at(-1).ts!==Math.floor(nowMs/span)*span-span){out[tf]={status:'PENDING',reason:'WAIT_DATA',missing:true};continue;}
  // Reuse only the exact request-local prefix. A later 1m or 3m close must never leak into this signal.
  const full=histories[tf];
  const cached=full?.length===v.candles.length&&full.at(-1).ts===v.candles.at(-1).ts?bundles?.get(tf):null;
  const closes=cached?null:v.candles.map(c=>c.close);
  // Match the exact last-window WMA result regardless of whether the broader
  // request-local bundle is cached; EMA series remain shared from that bundle.
  const w=calcWma(v.candles.slice(-12).map(c=>c.close),12).at(-1);
  const e=cached?cached.ema21.at(-1):calcEma(closes,21).at(-1);
  const a=cached?cached.ema200.at(-1):calcEma(closes,200).at(-1);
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
export const entryDefaults=Object.freeze({
 breakoutEntry:true,retestEntry:true,trend1m:false,trend3m:false,trend15m:false,trend1h:false,
 rsiFilter:false,adxFilter:false,volumeFilter:false,vwapFilter:false,avwapFilter:false,
 cprFilter:false,orbFilter:false,obstacleFilter:false
});

export function masterTrend15m(histories,nowMs=Date.now(),bundles){
 const tf='15m',span=RESOLUTION_MS[tf],end=Math.floor(nowMs/span)*span;
 const v=validateCandles((histories?.[tf]??[]).filter(c=>c.ts+span<=end),{timeframe:tf,nowMs:end});
 if(!v.ok||v.candles.length<201||v.candles.at(-1).ts!==end-span)return {status:'WAIT DATA',reason:'WAIT_DATA'};
 const rows=v.candles,b=bundles?.get(tf)??computeIndicatorBundle(rows),i=rows.length-1;
 const current=statusAt(rows,tf,b,i),previous=statusAt(rows,tf,b,i-1);
 if(!current||!previous)return {status:'WAIT DATA',reason:'WAIT_DATA'};
 const closedAt=rows[i].ts+span;
 if(current.status==='CHOPPY')return {status:'SIDEWAYS',reason:'LOW_ADX',closedAt,price:rows[i].close};
 if(current.status==='BULLISH'&&previous.status==='BULLISH')return {status:'BULLISH',reason:'CONFIRMED_TWO_CLOSED_CANDLES',closedAt,price:rows[i].close};
 if(current.status==='BEARISH'&&previous.status==='BEARISH')return {status:'BEARISH',reason:'CONFIRMED_TWO_CLOSED_CANDLES',closedAt,price:rows[i].close};
 if(current.status==='BULLISH'||current.status==='BEARISH'||previous.status==='BULLISH'||previous.status==='BEARISH')
  return {status:'CHANGING',reason:'15M_TREND_NOT_STABLE',closedAt,price:rows[i].close};
 return {status:'MIXED',reason:'15M_MA_ZONE_MIXED',closedAt,price:rows[i].close};
}

export function entryChecks({settings,histories,closed,bar,b,side,rr,bundles}){
 const s={...entryDefaults,...settings},sign=side==='BUY'?1:side==='SELL'?-1:0;
 const checks={},trend={},obstacles=[],price=bar.close;
 function check(key,read){
  if(!s[key])return checks[key]='OFF';
  const value=sign?read():null;
  checks[key]=value==null?'WAIT DATA':value?'PASS':'FAIL';
 }
 const frames=['1m','3m','15m','1h'];
 const trends=masterTrend(histories,closed,frames,false,bundles);
 for(const tf of frames){
  const t=trends[tf];
  trend[tf]=t?.status??'OFF';
  check('trend'+tf,()=>t?.missing?null:t.status===(sign>0?'CONFIRMED POSITIVE':'CONFIRMED NEGATIVE'));
 }
 const last=k=>b[k]?.at(-1);
 const above=x=>Number.isFinite(x)?sign*(price-x)>0:null;
 check('rsiFilter',()=>Number.isFinite(last('rsi14'))?sign*(last('rsi14')-50)>0:null);
 check('adxFilter',()=>Number.isFinite(last('adx14'))?last('adx14')>=20:null);
 check('volumeFilter',()=>{
  const v=evaluateVolumeFilter({enabled:true,maType:s.volumeMA??'SMA20',multiplier:s.multiplier??1,
   volume:bar.volume,volSma20:b.volSma20?.at(-2),volEma20:b.volEma20?.at(-2)});
  return v.state==='WAIT_DATA'?null:v.pass;
 });
 check('vwapFilter',()=>above(last('dailyVwap')));
 check('avwapFilter',()=>{
  const a=evaluateVwapAlignment(price,last('avwap15m'),last('avwap1h'),last('avwap4h'));
  return a==='UNAVAILABLE'?null:a===(sign>0?'BULLISH':'BEARISH');
 });
 check('cprFilter',()=>above(sessionStudies(histories,closed-1).cpr.D?.[sign>0?'top':'bottom']));
 check('orbFilter',()=>above(last('orbByIndex')?.[sign>0?'high':'low']));
 check('obstacleFilter',()=>{
  const inputs=Object.fromEntries(STATUS_TFS.map(tf=>[tf,histories[tf]?.filter(c=>c.ts+RESOLUTION_MS[tf]<=closed)]));
  const {levels,missing}=collectMaLevels(inputs,closed);
  const distance=last('atr14')*1.5*rr;
  if(!Number.isFinite(distance)||!levels.length)return null;
  for(const l of levels)if(sign*(l.price-price)>0&&sign*(l.price-price)<distance)
   obstacles.push(l.tf+' '+l.indicator+' '+(sign>0?'Resistance':'Support')+' '+l.price.toFixed(2));
  if(obstacles.length)return false;
  return missing.length?null:true;
 });
 const failed=Object.keys(checks).filter(k=>checks[k]!=='OFF'&&(checks[k]==='FAIL'||checks[k]==='WAIT DATA'));
 return {checks,trend,obstacles,blocked:failed.length?(failed.some(k=>checks[k]==='WAIT DATA')?'WAIT_DATA':
  failed[0].startsWith('trend')?'WAIT_MASTER_TREND_CONFIRMATION':failed[0]==='volumeFilter'?'LOW_VOLUME':'WAIT_'+failed[0].replace('Filter','').toUpperCase()):null};
}
export function primaryEntry({histories,tf='5m',nowMs=Date.now(),rr=3,settings={},bundle,overlays,bundles,selected}){
 const s={...entryDefaults,...settings},span=RESOLUTION_MS[tf],closed=Math.floor(nowMs/span)*span;
 if(!STATUS_TFS.includes(tf))return {action:'WAIT',reason:'INVALID_ENTRY_TIMEFRAME',checks:{},trend:{},rr};
 const rows=(histories?.[tf]??[]).filter(c=>c.ts+span<=closed);
 const v=validateCandles(rows,{timeframe:tf,nowMs:closed});
 if(!v.ok||v.candles.length<201||v.candles.at(-1)?.ts!==closed-span)
  return {action:'WAIT',reason:'WAIT_DATA',trend:{},checks:Object.fromEntries(Object.keys(entryDefaults).map(k=>[k,s[k]?'WAIT DATA':'OFF'])),rr};
 const c=rows.at(-1),p=rows.at(-2),o=overlays??hlcOverlays(rows,bundle);
 const high=o.WMA12H.values,low=o.WMA12L.values,w=o.WMA12C.values;
 const closeCrossover=p.close<=w.at(-2)&&c.close>w.at(-1)?'ABOVE':
  p.close>=w.at(-2)&&c.close<w.at(-1)?'BELOW':null;
 let action='WAIT',reason='NO_PRIMARY_ENTRY';
 // A retest must follow a real channel crossing. Consume it once per excursion.
 let breakout=null,retest=null,armed=null;
 for(let i=12;i<rows.length;i++){
  const bar=rows[i],prev=rows[i-1];
  breakout=prev.close<=high[i-1]&&bar.close>high[i]?'BUY':
   prev.close>=low[i-1]&&bar.close<low[i]?'SELL':null;
  retest=null;
  if(breakout){armed=breakout;continue}
  if(!s.retestEntry||!armed)continue;
  const long=armed==='BUY',level=long?high[i]:low[i];
  if(long?bar.close<=level:bar.close>=level){armed=null;continue}
  if(long?bar.low<=level:bar.high>=level){retest=armed;armed=null}
 }
 if(s.breakoutEntry&&breakout){action=breakout;reason=action==='BUY'?'WMA12_HIGH_BREAKOUT':'WMA12_LOW_BREAKDOWN'}
 else if(retest){action=retest;reason='CONFIRMED_RETEST_NO_FRESH_CROSSOVER'}
 else if(s.breakoutEntry&&closeCrossover){
  action=closeCrossover==='ABOVE'?'BUY':'SELL';
  reason=action==='BUY'?'WMA12_CLOSE_LONG':'WMA12_CLOSE_SHORT';
 }
 const b=bundle??computeIndicatorBundle(rows);
 const {checks,trend,obstacles,blocked}=entryChecks({settings:s,histories,closed,bar:c,b,side:action,rr,bundles});
 checks.breakoutEntry=s.breakoutEntry?((breakout||closeCrossover)?'PASS':'FAIL'):'OFF';
 checks.retestEntry=s.retestEntry?(retest?'PASS':'FAIL'):'OFF';
 const master=masterTrend15m(histories,closed,bundles);
 const info={checks,trend,rr,obstacles,masterTrend:master,closeCrossover,informationalFilters:blocked?{blocked,checks}:null};
 if(action==='WAIT')return {...info,action,reason};
 if(s.trend15m){
  if(master.status==='WAIT DATA'||master.status==='CHANGING'||master.status==='MIXED'||master.status==='SIDEWAYS')
   return {...info,action:'WAIT',reason:'WAIT_MASTER_TREND_CONFIRMATION',rawCandidate:{direction:action,type:reason}};
  if(master.status==='BULLISH'&&action==='SELL')return {...info,action:'WAIT',reason:'MASTER_TREND_LONG_ONLY',rawCandidate:{direction:action,type:reason}};
  if(master.status==='BEARISH'&&action==='BUY')return {...info,action:'WAIT',reason:'MASTER_TREND_SHORT_ONLY',rawCandidate:{direction:action,type:reason}};
 }
 const enabledTrendFailure=Object.entries(checks).some(([key,value])=>key.startsWith('trend')&&value!=='OFF'&&value!=='PASS');
 if(enabledTrendFailure)return {...info,action:'WAIT',reason:'WAIT_ENABLED_TIMEFRAME_CONFIRMATION',rawCandidate:{direction:action,type:reason}};
 if(blocked)return {...info,action:'WAIT',reason:blocked,rawCandidate:{direction:action,type:reason}};
 const atr=b.atr14.at(-1),sign=action==='BUY'?1:-1,risk=atr*1.5,stop=c.close-sign*risk;
 if(!Number.isFinite(risk)||risk<=0||stop<=0)return {...info,action:'WAIT',reason:'WAIT_DATA'};
 const plan={side:action,entry:c.close,stop,target:c.close+sign*risk*rr,rr,frame:tf,closed,reason};
 const warning=['MIXED','SIDEWAYS','CHANGING'].includes(master.status)
  ?'15m master trend is '+master.status+' ('+master.reason+'); both trend-permitted WMA directions remain eligible. All other timeframe and MA readings are informational.'
  :null;
 return {...info,action,reason,plan,warning,movement:strongMovement({candles:rows,atr,side:action,ts:closed})};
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
