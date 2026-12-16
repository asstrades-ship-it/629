import {STRATEGIES_26} from './core/constants.mjs';
import {hlcOverlays} from './engine/hlc.mjs';
import {computeIndicatorBundle} from './engine/indicators.mjs';

export function chartKey(key){
 return key==='VWAP_STANDARD'?'vwap':(key==='VWAPC'?key:key.replace(/C$/,'')).toLowerCase();
}

export function completedIndicators(candles,span,now=Date.now()){
 const rows=candles.filter(c=>c.t+span<=now).slice(-500)
  .map(({t,o,h,l,c,v})=>({ts:t,open:o,high:h,low:l,close:c,volume:v}));
 if(!rows.length)return {};
 const b=computeIndicatorBundle(rows);
 const series={rsi14:b.rsi14,adx14:b.adx14,atr14:b.atr14};
 for(const [name,line] of Object.entries(hlcOverlays(rows,b)))series[chartKey(name)]=line.values;
 const offset=candles.findIndex(c=>c.t===rows[0].ts);
 for(const key in series)series[key]=Array(offset).fill(null).concat(series[key],Array(candles.length-offset-rows.length).fill(null));
 return series;
}

export function mountMonitor(call,apply){
 const panel=document.getElementById('monitorSettings');
 const status=panel.querySelector('output'),fields=panel.querySelector('fieldset');
 const load=panel.querySelector('button'),save=panel.querySelector('#saveMonitor');
 let model;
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
  fields.replaceChildren();
  function option(key,items,title){
   return toggle(title,items.every(item=>s[key].includes(item)),on=>{
    s[key]=s[key].filter(k=>!items.includes(k));
    if(on)s[key].push(...items);
   });
  }
  toggle('Telegram delivery',data.telegram,on=>model.telegram=on);
  section('Images and report content');
  for(const [key,title] of Object.entries({charts:'Candle images',summary:'Master Summary image',master:'Master MA counts',volume:'Volume',atr:'ATR14',levels:'Support and resistance',details:'Full dashboard appendix'}))
   toggle(title,s[key],on=>s[key]=on);
  section('Chart groups');
  for(const group of [['1m','3m','5m'],['15m','30m','1h'],['2h','4h'],['6h','1d']])option('frames',group,group.join(' / '));
  section('Alert types');
  for(const name of ['status','cross','break','retest'])option('alerts',[name],name);
  section('Individual strategies');
  for(const {id,name} of STRATEGIES_26)option('strategies',[id],id+' '+name);
  section('Indicators and line widths');
  for(const key of ['VWAP_STANDARD',...['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP'].flatMap(k=>['C','H','L'].map(suffix=>k+suffix))]){
   const row=option('indicators',[key],key);
   const select=document.createElement('select');
   select.setAttribute('aria-label',key+' width');
   for(let i=1;i<=6;i++)select.add(new Option(i+' px',i));
   select.value=s.widths[key]??3;
   select.onchange=()=>s.widths[key]=Number(select.value);
   row.append(select);
  }
 }
 async function sync(write){
  fields.disabled=save.disabled=load.disabled=true;
  status.textContent=write?'Saving…':'Loading…';
  try{
   if(write&&!model.settings.frames.length)throw Error('Select a chart group or switch off candle images while keeping a report group.');
   const data=await call('monitor',write?{telegram:model.telegram,settings:model.settings}:undefined);
   draw(data);
   apply(data);
   status.textContent=write?'Saved and applied':'Loaded from Worker';
  }catch(e){status.textContent=e.message==='HTTP 401'?'Unlock alerts first':e.message;}
  finally{load.disabled=false;save.disabled=fields.disabled=!model;}
 }
 load.onclick=()=>sync(false);
 save.onclick=()=>sync(true);
}
