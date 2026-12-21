import {getCalendarPeriodRange,formatIstTimestamp} from '../core/istTime.mjs';
import {stepRetestState} from './indicators.mjs';

export const extraLines={
 AVWAP15M:['avwap15m','#FFD700'],AVWAP1H:['avwap1h','#FFA500'],AVWAP4H:['avwap4h','#800080']
};
export function studyLines(bundle){
 return Object.fromEntries(Object.entries(extraLines).map(([k,[field,color]])=>[k,{values:bundle[field],color,style:'solid'}]));
}

export function advanceRetests(states,bar,b,i){
 for(const line of ['wma12','ema21']){
  const level=b[line][i];
  if(Number.isFinite(level))states[line]=stepRetestState(states[line],bar,level,states[line]?.direction||(bar.close>level?'LONG':'SHORT'));
 }
}
export function confirmedRetest(id,states){
 const lines=id==='S05'?['wma12']:id==='S06'?['ema21']:id==='S24'?['wma12','ema21']:[];
 return lines.map(k=>states[k]).find(r=>r?.confirmed);
}
export function consensus(signals){
 const active=signals.filter(s=>s.action==='BUY'||s.action==='SELL');
 const sides=new Set(active.map(s=>s.action));
 return {action:sides.size===1?active[0].action:'WAIT',reason:sides.size>1?'CONFLICT':active.map(s=>s.reason).join(' / ')||'NO_SIGNAL'};
}
export function quietTime(settings,ms){
 if(!settings?.night)return false;
 const time=formatIstTimestamp(ms).slice(11,16);
 const {nightStart:a,nightEnd:b}=settings;
 return a<b?time>=a&&time<b:time>=a||time<b;
}

const day=86400000;
function complete(rows,from,to,span){
 const bars=(rows??[]).filter(c=>c.ts>=from&&c.ts<to);
 if(!bars.length||bars.length*span!==to-from||bars.some((bar,i)=>bar.ts!==from+i*span))return null;
 const high=Math.max(...bars.map(c=>c.high)),low=Math.min(...bars.map(c=>c.low));
 return {open:bars[0].open,high,low,close:bars.at(-1).close,mid:(high+low)/2};
}
export function sessionStudies(histories,now){
 const cpr={};
 let previous;
 for(const period of ['D','W','M','Y']){
  const {startMs,endMs}=getCalendarPeriodRange(period,now,-1);
  const bar=complete(histories['1d'],startMs,endMs,day);
  if(period==='D')previous=bar;
  if(!bar){cpr[period]=null;continue;}
  const pivot=(bar.high+bar.low+bar.close)/3,other=2*pivot-bar.mid;
  cpr[period]={bottom:Math.min(bar.mid,other),pivot,top:Math.max(bar.mid,other)};
 }
 const boundary=Math.floor(now/14400000)*14400000;
 const four=complete(histories['4h'],boundary-14400000,boundary,14400000);
 const start=getCalendarPeriodRange('D',now).startMs;
 const orb=now>=start+3600000?complete(histories['1h'],start,start+3600000,3600000):null;
 const fib=previous?Object.fromEntries([0,.236,.382,.5,.618,.786,1].map(r=>[r,previous.high-r*(previous.high-previous.low)])):null;
 return {previous,four,orb,cpr,fib};
}
export function studyText(data){
 const f=v=>Number.isFinite(v)?Number(v.toPrecision(7)).toString():'—';
 const format=obj=>obj?Object.entries(obj).map(([k,v])=>k+' '+f(v)).join(' · '):'WAIT DATA';
 return [...Object.entries(data.cpr).map(([k,v])=>'CPR '+k+' · '+format(v)),
 'Previous day · '+format(data.previous),'4H · '+format(data.four),'Opening hour · '+format(data.orb),
 'Previous day Fibonacci · '+format(data.fib)].join('\n');
}

// The prior calendar year can extend beyond the chart's 500 daily candles.
// Fetch the missing prefix separately so chart seeds remain unchanged.
export async function annualHistory(daily,market,now,fetchFn=fetch){
 const {startMs}=getCalendarPeriodRange('Y',now,-1);
 const to=daily?.[0]?.ts;
 if(!to||to<=startMs||to-startMs>500*day)return daily;
 const url=new URL('https://api.india.delta.exchange/v2/history/candles');
 url.search=new URLSearchParams({symbol:market,resolution:'1d',start:String(startMs/1000),end:String(to/1000)});
 const r=await fetchFn(url.href,{signal:AbortSignal.timeout(12000)});
 if(!r.ok)return daily;
 const data=await r.json();
 if(!data.success||!Array.isArray(data.result))return daily;
 const prefix=data.result.map(c=>({ts:Number(c.time)*1000,open:+c.open,high:+c.high,low:+c.low,close:+c.close}))
  .filter(c=>c.ts>=startMs&&c.ts<to&&[c.open,c.high,c.low,c.close].every(v=>Number.isFinite(v)&&v>0)&&c.high>=Math.max(c.open,c.close)&&c.low<=Math.min(c.open,c.close))
  .sort((a,b)=>a.ts-b.ts);
 return complete(prefix,startMs,to,day)?prefix.concat(daily):daily;
}

export const levelImages=['CPR D','CPR W','CPR M','CPR Y','FIBONACCI','ORB','PRIOR DAY','4H OHLC','SUPPORT RANGE'];
export function levelStudy(name,data,range){
 if(name.startsWith('CPR '))return data.cpr[name.at(-1)];
 return {FIBONACCI:data.fib,ORB:data.orb,'PRIOR DAY':data.previous,'4H OHLC':data.four,'SUPPORT RANGE':range}[name];
}
