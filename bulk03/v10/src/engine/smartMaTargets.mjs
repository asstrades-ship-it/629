import {hlcOverlays} from './hlc.mjs';
import {validateCandles,RESOLUTION_MS} from '../core/dataValidator.mjs';
import {STATUS_TFS} from './mtfStatus.mjs';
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
 return {entry,side,sl,risk,fixed,targets,nearestObstacle:first,nearestSupport:behind[0]??null,missing:[...missing],status:missing.length||!first?'WAIT_DATA':first.rr<minRR?'WAIT_OBSTACLE':'RESEARCH_CANDIDATE',researchOnly:true,autoOrders:false};
}
