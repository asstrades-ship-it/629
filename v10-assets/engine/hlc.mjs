import {getDailySessionStartMs} from '../core/istTime.mjs';
import {calcWma,calcEma,computeIndicatorBundle} from './indicators.mjs';
export function hlcOverlays(candles,b=computeIndicatorBundle(candles)){
 const out={};
 for(const [name,fn,n,key,color] of [['WMA12',calcWma,12,'wma12','#000000'],['WMA144',calcWma,144,'wma144','#00FFFF'],['EMA21',calcEma,21,'ema21','#00FF00'],['EMA50',calcEma,50,'ema50','#006400'],['EMA200',calcEma,200,'ema200','#FF00FF']]){
 for(const [suffix,source,style] of [['H','high','dashed'],['C','close','solid'],['L','low','dotted']])out[name+suffix]={values:suffix==='C'&&b[key]?b[key]:fn(candles.map(c=>c[source]),n),color,style};
 }
 for(const [suffix,source,style] of [['H','high','dashed'],['C','close','solid'],['L','low','dotted']]){
 let day=null,pv=0,v=0;
 const values=candles.map(c=>{const d=getDailySessionStartMs(c.ts);if(d!==day){day=d;pv=0;v=0;}pv+=c[source]*c.volume;v+=c.volume;return v>0?pv/v:null;});
 out['VWAP'+suffix]={values,color:'#6A6AFF',style};
 }
 out.VWAP_STANDARD={values:b.dailyVwap,color:'#6A6AFF',style:'solid'};
 return out;
}
export function overlayPreferences(overlays,saved={}){
 return Object.fromEntries(Object.entries(overlays).map(([key,v])=>{const p=saved[key]??{};return [key,{...v,enabled:typeof p.enabled==='boolean'?p.enabled:key==='VWAP_STANDARD'||(key.endsWith('C')&&key!=='VWAPC')||["WMA12H","WMA12L","WMA144H","WMA144L","EMA50H","EMA50L","EMA200H","EMA200L"].includes(key),width:Number.isInteger(p.width)&&p.width>=1&&p.width<=6?p.width:3,style:['solid','dashed','dotted'].includes(p.style)?p.style:v.style}];}));
}
