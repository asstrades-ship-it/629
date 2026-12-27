import {singleTelegramReport629} from './telegramText629.mjs';
import {approved629Events} from './approvedEvents629.mjs';
import {RESOLUTION_MS} from '../core/dataValidator.mjs';
import {formatIstTimestamp} from '../core/istTime.mjs';

export function primaryCandle629(decision,frame){
 const action=decision?.action;
 if(!['BUY','SELL','SL','TARGET','EXIT'].includes(action))return null;
 const plan=decision.completedPlan??decision.plan;
 const close=decision.closed??plan?.closed;
 const tf=plan?.frame??frame;
 return RESOLUTION_MS[tf]&&Number.isSafeInteger(close)
  ?{frame:tf,close}:null;
}

export function eventReports629({
 market,events,charts=[],settings,nowMs,primary=null
}){
 const groups=new Map();

 for(const event of approved629Events(events,nowMs)){
  // Recovery remains available for analysis, not historical Telegram delivery.
  const span=RESOLUTION_MS[event.frame];
  const fastAlignment=['1m','3m'].includes(event.frame)&&/^EMA200 ALIGNMENT (LONG|SHORT)\b/i.test(event.message);
  if(event.close!==Math.floor(nowMs/span)*span&&!(fastAlignment&&nowMs-event.close<=300000))continue;
  if(primary?.frame===event.frame&&primary.close===event.close)continue;
  const key=[event.frame,event.close-RESOLUTION_MS[event.frame],'EVENTS'].join(':');
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(event);
 }

 const reports=[];

 for(const [eventKey,items] of groups){
  const e=items[0];
  const actions=[...new Set(items.map(x=>x.action))];

  const heading='629 '+market+' | '+
   e.frame.toUpperCase()+' | '+
   actions.map(a=>a.replaceAll('_',' ')).join(' + ');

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
    (settings.telegramText!==true?items.map(x=>x.message).join('\n')+'\n':'')+
    c.caption).slice(0,1000)
  }));

  const rawMessages=settings.telegramText===true
   ?['AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL\n'+
     detail]
   :[];

  const messages=rawMessages.flatMap(message=>{
  const newline=message.indexOf('\n');
  return singleTelegramReport629(
   message.slice(0,newline),
   market,
   message.slice(newline+1)
  );
 });
 if(!messages.length&&!photos.length)continue;

  reports.push({
   action:actions.length===1?actions[0]:'EVENTS',
   actions,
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
