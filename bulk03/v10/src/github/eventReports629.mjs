import {approved629Events} from './approvedEvents629.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';

export function eventReports629({
 market,events,charts=[],settings,nowMs
}){
 const groups=new Map();

 for(const event of approved629Events(events,nowMs)){
  if(!groups.has(event.eventKey))
   groups.set(event.eventKey,[]);

  groups.get(event.eventKey).push(event);
 }

 const reports=[];

 for(const [eventKey,items] of groups){
  const e=items[0];

  const heading='629 '+market+' | '+
   e.frame.toUpperCase()+' | '+
   e.action.replaceAll('_',' ');

  const tradeFrame=settings.signalTf;
  const higher=RESOLUTION_MS[e.frame]>RESOLUTION_MS[tradeFrame];
  const directions=new Set(items.map(x=>{
   if(x.action==='MA_CROSSOVER')return 'LONG';
   if(x.action==='MA_CROSSUNDER')return 'SHORT';
   const entry=x.message.match(/^RETEST_(BUY|SELL)\b/i)?.[1]?.toUpperCase();
   if(entry)return entry==='BUY'?'LONG':'SHORT';
   return x.message.match(/RETEST CONFIRMED (LONG|SHORT)\b/i)?.[1]?.toUpperCase();
  }).filter(Boolean));
  const guidance=higher&&directions.size ? [
   directions.size===1 ? `HIGHER TF ${[...directions][0]} — WAIT FOR ${tradeFrame} ${directions.has('LONG')?'BULLISH':'BEARISH'} BREAKOUT CONFIRMATION` : `HIGHER TF MIXED — WAIT FOR ${tradeFrame} CONFIRMATION`,
   'Direction only — not a trade entry'
  ] : [];
  const detail=[
   heading,
   'Candle close: '+formatIstTimestamp(e.close),
   ...items.map(x=>x.message),
   ...guidance,
   'Auto orders OFF'
  ].join('\n');

  const photos=charts.filter(c=>
   c.market===market&&
   settings[{
    1:'charts',
    2:'hdChart',
    3:'darkChart'
   }[c.pageNumber]]===true
  ).map(c=>({
   ...c,
   caption:(heading+'\n'+
    formatIstTimestamp(e.close)+'\n'+
    c.caption).slice(0,1000)
  }));

  const messages=settings.telegramText===true
   ?['AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL\n'+
     detail.slice(0,3800)]
   :[];

  if(!messages.length&&!photos.length)continue;

  reports.push({
   action:e.action,
   frame:e.frame,
   eventClose:e.close,
   eventKey,
   messages,
   charts:photos,
   silent:false,
   fallback:''
  });
 }

 return reports;
}
