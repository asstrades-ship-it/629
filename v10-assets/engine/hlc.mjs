import {DAY_MS,getDailySessionStartMs} from '../core/istTime.mjs';
import {calcWma,calcEma,computeIndicatorBundle} from './indicators.mjs';

export function historyBarsForVwap(span,end,minimum=500){
 if(!span||DAY_MS%span!==0)return minimum;
 const firstVisible=end-60*span;
 return Math.max(minimum,(end-getDailySessionStartMs(firstVisible))/span);
}

function completedCloseVwap(candles,rows,span){
 const byOpen=new Map();
 let day=null,next=0,pv=0,volume=0,complete=false;
 for(const c of rows){
  const session=getDailySessionStartMs(c.ts);
  if(session!==day){
   day=session;next=session;pv=0;volume=0;complete=true;
  }
  complete&&=c.ts===next&&Number.isFinite(c.close)&&Number.isFinite(c.volume)&&c.volume>=0;
  next=c.ts+span;
  if(!complete)continue;
  pv+=c.close*c.volume;
  volume+=c.volume;
  if(volume>0)byOpen.set(c.ts,pv/volume);
 }
 return candles.map(c=>byOpen.get(c.ts)??null);
}

export function hlcOverlays(candles,b=computeIndicatorBundle(candles),{span,sessionRows=candles}={}){
 const out={};
 for(const [name,fn,n,key,color] of [['WMA12',calcWma,12,'wma12','#000000'],['WMA144',calcWma,144,'wma144','#00FFFF'],['EMA21',calcEma,21,'ema21','#00FF00'],['EMA50',calcEma,50,'ema50','#008000'],['EMA200',calcEma,200,'ema200','#FF00FF']]){
 for(const [suffix,source,style] of [['H','high','solid'],['C','close','solid'],['L','low','solid']])out[name+suffix]={values:suffix==='C'&&b[key]?b[key]:fn(candles.map(c=>c[source]),n),color,style};
 }
 for(const [suffix,source,style] of [['H','high','solid'],['C','close','solid'],['L','low','solid']]){
 let day=null,pv=0,v=0;
 const values=candles.map(c=>{const d=getDailySessionStartMs(c.ts);if(d!==day){day=d;pv=0;v=0;}pv+=c[source]*c.volume;v+=c.volume;return v>0?pv/v:null;});
 out['VWAP'+suffix]={values,color:'#6A6AFF',style};
 }
 out.VWAP_STANDARD={values:b.dailyVwap,color:'#6A6AFF',style:'solid'};
 if(span>0&&DAY_MS%span===0)out.VWAPC.values=completedCloseVwap(candles,sessionRows,span);
 return out;
}
export function overlayPreferences(overlays,saved={}){
 return Object.fromEntries(Object.entries(overlays).map(([key,v])=>{const p=saved[key]??{};return [key,{...v,enabled:typeof p.enabled==='boolean'?p.enabled:/^(WMA12[HCL]|EMA21C|EMA50[HCL]|WMA144[HCL]|EMA200[HCL]|VWAPC)$/.test(key),width:Number.isInteger(p.width)&&p.width>=1&&p.width<=5?p.width:2,style:['solid','dashed','dotted'].includes(p.style)?p.style:v.style}];}));
}
