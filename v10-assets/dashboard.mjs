import {applyCommonVwap} from './engine/commonVwap.mjs';
import {levelImages,studyLines} from './engine/studies.mjs';
import {MARKETS,STRATEGIES_26} from './core/constants.mjs';
import {hlcOverlays} from './engine/hlc.mjs';
import {computeIndicatorBundle} from './engine/indicators.mjs';

// Only a successful Worker response may populate the shared-market cache.
export const MONITOR_MARKETS_CACHE='629.verified-monitor-markets.v1';
export function verifiedMarkets(value){
 if(!Array.isArray(value)||new Set(value).size!==value.length||value.some(m=>!MARKETS.includes(m)))throw Error('Invalid shared market settings');
 return MARKETS.filter(m=>value.includes(m));
}
export function cachedMarkets(raw){
 try{return verifiedMarkets(JSON.parse(raw));}catch{return ['BTCUSD'];}
}
export function chartDataMarkets(selected,visible){
 const markets=verifiedMarkets(selected);
 return MARKETS.includes(visible)?[visible,...markets.filter(m=>m!==visible)]:markets;
}

export function chartKey(key){
 return key==='VWAP_STANDARD'?'vwap':(key==='VWAPC'?key:key.replace(/C$/,'')).toLowerCase();
}

export function completedIndicators(candles,span,now=Date.now(),reference,vwapHistory=candles){
 const completed=series=>series.filter(c=>c.t+span<=now)
  .map(({t,o,h,l,c,v})=>({ts:t,open:o,high:h,low:l,close:c,volume:v}));
 const history=completed(candles),rows=history.slice(-500);
 if(!rows.length)return {};
 const b=computeIndicatorBundle(rows);
 if(reference)applyCommonVwap(b,reference,rows,span,now);
 const series={avwap30m:b.avwap30m,volSma20:b.volSma20,volEma20:b.volEma20,rsi14:b.rsi14,adx14:b.adx14,atr14:b.atr14};
 const sessionRows=vwapHistory===candles?history:completed(vwapHistory);
 for(const [name,line] of Object.entries({...hlcOverlays(rows,b,{span,sessionRows}),...studyLines(b)}))series[chartKey(name)]=line.values;
 const offset=candles.findIndex(c=>c.t===rows[0].ts);
 for(const key in series)series[key]=Array(offset).fill(null).concat(series[key],Array(candles.length-offset-rows.length).fill(null));
 return series;
}

export function mountMonitor(call,apply){
 const panel=document.getElementById('monitorSettings');
 const status=panel.querySelector('output'),fields=panel.querySelector('fieldset');
 const load=panel.querySelector('button'),save=panel.querySelector('#saveMonitor');
 const linePanel=document.getElementById('hlcPanel');
 const available=['AVWAP15M','AVWAP30M','AVWAP1H','AVWAP4H','VWAP_STANDARD',...['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP'].flatMap(k=>['C','H','L'].map(suffix=>k+suffix))];let model;
 function section(title){
  const h=document.createElement('h4');h.textContent=title;fields.append(h);
 }
 function toggle(title,checked,update){
  const row=document.createElement('label'),box=document.createElement('input');
  box.type='checkbox';box.checked=checked;box.onchange=()=>update(box.checked);
  row.append(box,title);fields.append(row);return row;
 }
 function draw(data){
  model=data;
  const s=data.settings;
  const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
  s.strategies??=[];s.images??=[];s.alertFrames??=frames.slice();
  function field(name,key,choices,initial){
   const row=document.createElement('label'),control=document.createElement(choices?'select':'input');
   if(choices)for(const v of choices)control.add(new Option(v,v));
   else control.type='time';
   control.value=s[key]??initial;
   control.onchange=()=>s[key]=typeof initial==='number'?Number(control.value):control.value;
   row.append(name,control);fields.append(row);
  }
  fields.replaceChildren();
  function option(key,items,title){
   return toggle(title,items.every(item=>s[key].includes(item)),on=>{
    s[key]=s[key].filter(k=>!items.includes(k));
    if(on)s[key].push(...items);
   });
  }
  function switchButton(title,checked,update){
   const button=document.createElement('button');button.type='button';
   button.style.cssText='display:block;width:100%;min-height:42px;text-align:left;margin:3px 0';
   const render=()=>{button.textContent=title+': '+(checked?'ON':'OFF');button.classList.toggle('active',checked);button.setAttribute('aria-pressed',String(checked));};
   button.onclick=()=>{checked=!checked;update(checked);render();};
   render();fields.append(button);return button;
  }
  toggle('Telegram delivery',data.telegram,on=>model.telegram=on);
  toggle('Mobile push',data.mobile,on=>model.mobile=on);
  toggle('Night mode · silence alerts in IST',s.night,on=>s.night=on);
  field('Start IST','nightStart',null,'22:00');
  field('End IST','nightEnd',null,'06:00');
  const interval=document.createElement('select'),label=document.createElement('label');
  for(const value of ['5m','15m'])interval.add(new Option(value,value));
  interval.value=data.interval??'5m';
  interval.onchange=()=>model.newInterval=interval.value;
  label.append('Report interval',interval);fields.append(label);
  field('Active entry timeframe','signalTf',frames.filter(f=>!['1m','3m'].includes(f)),'5m');
  field('Net reward per risk','rr',[3,5],3);
  section('Entry conditions · separate from charts');
  for(const [key,title] of Object.entries({
   breakoutEntry:'WMA12 high / low breakout',retestEntry:'WMA12 retest',trend1m:'1m trend',trend3m:'3m trend',
   trend15m:'15m trend',trend1h:'1h trend',rsiFilter:'RSI 50',adxFilter:'ADX ≥ 20',volumeFilter:'Require volume threshold',
   vwapFilter:'Daily VWAP',avwapFilter:'AVWAP alignment',cprFilter:'Daily CPR',orbFilter:'Opening range breakout',obstacleFilter:'MA obstacles'
  }))if(Object.hasOwn(s,key))toggle(title,s[key],on=>s[key]=on);
  field('Volume average','volumeMA',['SMA20','EMA20'],'SMA20');
  field('Volume multiplier','multiplier',[1,1.5,2],1);
  // Never add controls to the saved payload that the connected Worker did not advertise.
  if(Array.isArray(s.markets)){
   section('Background markets · synced to PC, Android and Cloudflare');
   const count=document.createElement('p');
   const renderCount=()=>{count.textContent=s.markets.length+'/'+MARKETS.length+' selected · Save and apply to update shared monitoring';};
   renderCount();fields.append(count);
   for(const m of MARKETS)switchButton(m,s.markets.includes(m),on=>{
    s.markets=verifiedMarkets(on?[...s.markets,m]:s.markets.filter(x=>x!==m));
    renderCount();
   });
  }
  if(Object.hasOwn(s,'every5mStatus'))section('Automatic delivery rules');
  for(const [key,title] of Object.entries({buyEntry:'BUY / LONG',sellEntry:'SELL / SHORT',directionAlerts:'Direction change',candleRecovery:'Candle recovery'}))if(Object.hasOwn(s,key))toggle(title,s[key],on=>s[key]=on);
  field('Chart layout','layout',['grid','vertical'],'grid');
  section('Alert timeframes');
  for(const frame of frames)option('alertFrames',[frame],frame);
  section('Telegram outputs');
  for(const [key,title] of Object.entries({charts:'Image 1 · Main Chart',hdChart:'Image 2 · HD MTF',darkChart:'Image 3 · Master Summary'}))
   if(Object.hasOwn(s,key))switchButton(title,s[key],on=>s[key]=on);
  if(Object.hasOwn(s,'telegramText'))toggle('Telegram approved text',s.telegramText,on=>s.telegramText=on);
  section('Chart groups');
  for(const group of [['1m','3m','5m','15m'],['30m','1h','2h','4h'],['6h','1d']])option('frames',group,group.join(' / '));
  section('Alert types');
  for(const name of ['status','cross','break','retest'])option('alerts',[name],name);
  section('Strategy manager · select one or combine');
  const note=document.createElement('p');
  note.textContent='Leave all 26 off for WMA12 HIGH/LOW. Opposing active signals resolve to WAIT. Save to apply the selection to research reports.';
  fields.append(note);
  for(const {id,name} of STRATEGIES_26)option('strategies',[id],id+' '+name);
  section('Indicator appearance');
  fields.append(linePanel);
  section('Separate images · decision timeframe');
  for(const name of [...available,...levelImages,'RSI14','ADX14','ATR14','VOLUME'])option('images',[name],'Photo · '+name);
 }
 async function sync(write){
  fields.disabled=save.disabled=load.disabled=true;
  status.textContent=write?'Saving…':'Loading…';
  try{
   if(write&&!model.settings.frames.length)throw Error('Select a chart group or switch off candle images while keeping a report group.');
   if(write){
    const selected=model.settings.indicators=model.settings.indicators.filter(key=>!available.includes(key));
    for(const key of available){
     const box=document.getElementById('hlc-'+chartKey(key));
     if(box.checked)selected.push(key);
     const [width,style]=box.parentNode.querySelectorAll('select');
     model.settings.widths[key]=Number(width.value);
     if(model.settings.styles&&model.settings.colors){
      model.settings.styles[key]=style.value;
      model.settings.colors[key]=box.parentNode.querySelector('input[type=color]').value.toUpperCase();
     }
    }
   }
   const data=await call('monitor',write?{interval:model.newInterval,telegram:model.telegram,mobile:model.mobile,settings:model.settings}:undefined);
   if(write){
    for(const key of ['telegram','mobile']){
     if(typeof data[key]!=='boolean'||
        data[key]!==model[key]){
      throw Error(key+' save could not be verified. Reload settings.');
     }
    }
   }
   if(write&&JSON.stringify(model.settings.strategies)!==JSON.stringify(data.settings.strategies))
    throw Error('Strategy save could not be verified. Reload settings.');
   if(write)for(const key of ['indicators','markets','charts','hdChart','darkChart','telegramText','images','alerts','alertFrames','frames','every5mStatus','buyEntry','sellEntry','directionAlerts','candleRecovery']){
    if(JSON.stringify(model.settings[key])!==JSON.stringify(data.settings[key]))
     throw Error(key+' save could not be verified. Reload settings.');
   }
   if(write)for(const field of ['widths','colors','styles']){
    if(Object.entries(model.settings[field]??{}).some(([key,value])=>data.settings[field]?.[key]!==value))
     throw Error('Line settings did not match the saved version. Reload settings.');
   }
   draw(data);
   apply(data);
   status.textContent=(write?'Saved and applied':'Loaded from Worker')+' · '+(data.settings.strategies.join(' + ')||'WMA12 HIGH/LOW');
   return true;
  }catch(e){status.textContent=e.message==='HTTP 401'?'Unlock alerts first':e.message;return false;}
  finally{load.disabled=false;save.disabled=fields.disabled=!model;}
 }
 load.onclick=()=>sync(false);
 save.onclick=()=>sync(true);
 return load.onclick;
}
