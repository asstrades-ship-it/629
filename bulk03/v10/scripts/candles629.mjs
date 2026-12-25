import {readFileSync} from 'node:fs';
import {anchorWait09} from '../src/github/wait09.mjs';
import {join} from 'node:path';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
import {formatIstTimestamp} from '../src/core/istTime.mjs';
import {commonVwap,applyCommonVwap} from '../src/engine/commonVwap.mjs';
import {computeIndicatorBundle} from '../src/engine/indicators.mjs';
import {hlcOverlays} from '../src/engine/hlc.mjs';
import {completedIndicators,chartKey} from '../../../v10-assets/dashboard.mjs';

const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function equal(a,b,label){
 if(a===null&&b===null)return;
 if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>1e-8*Math.max(1,Math.abs(b)))throw Error(label+' mismatch');
}
// Independent end-of-series references, SMA seeds, Wilder updates, UTC midnight = IST 05:30.
function reference(rows,five,end){
 const out={volSma20:mean(rows.slice(-20).map(c=>c.volume))};
 for(const n of [12,144])for(const k of ['high','close','low']){
  out['WMA'+n+k[0].toUpperCase()]=rows.slice(-n).reduce((s,c,i)=>s+c[k]*(i+1),0)/(n*(n+1)/2);
 }
 for(const n of [21,50,200])out['EMA'+n+'C']=rows.slice(n).reduce((s,c)=>s+(c.close-s)*2/(n+1),mean(rows.slice(0,n).map(c=>c.close)));
 const dx=[],smooth=[0,0,0,0,0];
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],d=b.close-a.close,u=b.high-a.high,l=a.low-b.low;
  const data=[Math.max(0,d),Math.max(0,-d),Math.max(b.high,a.close)-Math.min(b.low,a.close),u>l&&u>0?u:0,l>u&&l>0?l:0];
  data.forEach((v,j)=>smooth[j]=i<=14?smooth[j]+v/14:smooth[j]+(v-smooth[j])/14);
  const [,,,p,m]=smooth;
  if(i>=14)dx.push(p+m?100*Math.abs(p-m)/(p+m):0);
 }
 const [gain,loss,atr]=smooth;
 out.rsi14=gain+loss?100*gain/(gain+loss):50;
 out.atr14=atr;
 out.adx14=dx.slice(14).reduce((a,b)=>a+(b-a)/14,mean(dx.slice(0,14)));
 for(const [key,min] of Object.entries({VWAP_STANDARD:1440,AVWAP15M:15,AVWAP30M:30,AVWAP1H:60,AVWAP4H:240})){
  const start=Math.floor((end-1)/(min*60000))*min*60000;
  const src=five.filter(c=>c.ts>=start&&c.ts+300000<=end);
  const volume=src.reduce((s,c)=>s+c.volume,0);
  out[key]=src[0]?.ts===start&&volume?src.reduce((s,c)=>s+c.volume*(c.high+c.low+c.close),0)/(3*volume):null;
 }
 return out;
}
export async function audit(api,matrix,nowMs,capture){
 const queue=[...matrix],byMarket=new Map();
 async function next(){
  while(queue.length){
   const item=queue.shift(),{market,tf}=item,span=RESOLUTION_MS[tf],end=Math.floor(nowMs/span)*span;
   item.file='src/worker/production-entry.mjs';
   try{
    const fetchFn=async (url,opts)=>{
     const u=new URL(url),q=u.searchParams;
     if(u.origin+u.pathname!=='https://api.india.delta.exchange/v2/history/candles'||q.get('symbol')!==market||q.get('resolution')!==tf||+q.get('end')!==end/1000||+q.get('start')!==(end-(tf==='5m'?576:500)*span)/1000)throw Error('request mismatch');
     item.url=url;
     const r=capture?new Response(readFileSync(join(capture,market+'-'+tf+'.json'))):await fetch(url,{...opts,redirect:'error'});
     if(!r.ok)throw Error('HTTP '+r.status);
     const body=await r.json();
     if(Array.isArray(body.result)){
      const closed=body.result.filter(c=>c.time*1000<end).sort((a,b)=>a.time-b.time);
      item.count=closed.length;
      item.gaps=closed.filter((c,i)=>i&&(c.time-closed[i-1].time)*1000!==span).length;
      item.raw=closed;
     }
     return Response.json(body);
    };
    const referenceRows=[];
    const rows=await api.loadCompletedCandles(tf,{market,fetchFn,nowMs,referenceRows});
    if(rows.length!==Math.min(500,item.count)||item.gaps||rows.at(-1).ts+span!==end)throw Error('sequence mismatch');
    rows.forEach((c,i)=>{
     const raw=item.raw[item.count-rows.length+i];
     if(c.ts!==raw.time*1000||c.ts%span||c.ts+span>nowMs||['open','high','low','close','volume'].some(k=>c[k]!==+raw[k]))throw Error('OHLCV mismatch');
    });
    if(!byMarket.has(market))byMarket.set(market,{});
    byMarket.get(market)[tf]=rows;
    if(tf==='5m')byMarket.get(market).referenceRows=referenceRows;
    Object.assign(item,{openIST:formatIstTimestamp(end-span),closeIST:formatIstTimestamp(end),bar:rows.at(-1)});
   }catch(e){
    item.status=/INVALID_OR_STALE_HISTORY|HTTP |fetch failed|timeout|ENOENT/i.test(e.message)?'WAIT DATA':'FAIL';
    item.reason=e.waitReason??(/^(HTTP \d+|INVALID_OR_STALE_HISTORY|MARKET_MISMATCH|[A-Za-z0-9 ]+ mismatch)$/.test(e.message)?e.message:'unavailable response');
   }finally{delete item.raw}
  }
 }
 await Promise.all([next(),next(),next()]);
 for(const [market,histories] of byMarket){
  const five=histories.referenceRows??[],ref=commonVwap(five,nowMs);
  delete histories.referenceRows;
  const workerRef=api.commonVwap(five,nowMs),bundles=new Map(),overlaysByFrame=new Map();
  for(const [tf,rows] of Object.entries(histories)){
   const b=api.applyCommonVwap(api.computeIndicatorBundle(rows),workerRef,rows,RESOLUTION_MS[tf],nowMs);
   bundles.set(tf,b);
   overlaysByFrame.set(tf,api.hlcOverlays(rows,b));
  }
  const monitor=api.telegramMonitor({automatic:true,market,tf:'5m',histories,bundles,overlaysByFrame,vwapReference:workerRef,changes:[],nowMs,settings:{...api.monitorSettings(),frames:Object.keys(histories),summary:true,manualStatus:true}});
  const summary=monitor.charts.find(c=>c.summary);
  const panels=monitor.charts.flatMap(c=>c.panels??[]);
  const gridChart=monitor.report.charts.find(c=>c.panels);
  const signal=matrix.find(i=>i.market===market&&i.tf==='5m');
  signal.mock={action:monitor.decision.action,reason:monitor.decision.reason,
   page1:gridChart?.caption,summary:summary?.page?.current,
   retests:monitor.text.split('\n').filter(l=>l.includes('RETEST')).slice(-5)};
  if(market==='BTCUSD'&&nowMs===1797886800000){
   const entryClose=Date.UTC(2026,11,21,4,15);
   const entry=five.find(c=>c.ts+300000===entryClose);
   const touch=five.find(c=>c.ts>=entryClose&&c.high>=45653);
   const atClose=end=>{
    const bars=five.filter(c=>c.ts+300000<=end);
    return {time:formatIstTimestamp(end),close:bars.at(-1)?.close,wma12:reference(bars,five,end).WMA12C};
   };
   signal.historical={entry,firstStopTouch:touch,points:entry?.close-45653,
    closes:[entryClose-300000,entryClose,nowMs-300000,nowMs].map(atClose)};
   if(signal.mock.action!=='WAIT'||!signal.mock.retests.some(l=>l.startsWith('15m 2026-12-22 02:30:00 IST • RETEST_SELL'))||
      entry?.close!==45480||touch?.ts!==1797828300000||signal.bar?.close!==44688.5||histories['15m']?.at(-1)?.close!==44688.5){
    signal.status='FAIL';signal.reason='historical candle mismatch';
   }
  }
  for(const item of matrix.filter(i=>i.market===market&&i.bar&&!i.reason)){
   const {tf,bar}=item,rows=histories[tf],span=RESOLUTION_MS[tf];
   try{
    const b=applyCommonVwap(computeIndicatorBundle(rows),ref,rows,span,nowMs),lines=hlcOverlays(rows,b);
    const dash=completedIndicators(rows.map(({ts:t,open:o,high:h,low:l,close:c,volume:v})=>({t,o,h,l,c,v})),span,nowMs,ref);
    item.indicators=reference(rows,five,bar.ts+span);
    for(const [k,v] of Object.entries(item.indicators)){
     const wb=bundles.get(tf),wo=overlaysByFrame.get(tf);
     equal((wo[k]?.values??wb[k.toLowerCase()]??wb[k])?.at(-1),v,'Worker '+k);
     equal((lines[k]?.values??b[k.toLowerCase()]??b[k])?.at(-1),v,k);
     equal(dash[k] ? dash[k].at(-1):dash[chartKey(k)]?.at(-1),v,'dashboard '+k);
    }
    const p=summary?.summary.find(p=>p.tf===tf);
    equal(p?.close,bar.close,'Image 3 close');
    equal(p?.closedAt,bar.ts+span,'Image 3 time');
    if(tf==='5m')equal(summary?.page?.current,bar.close,'Image 3 current');
    if(['1m','3m','5m','15m'].includes(tf)){
     const grid=panels.find(p=>p.tf===tf);
     equal(grid?.candles?.at(-1)?.close,bar.close,'Page 1 close');
     for(const [key,line] of Object.entries(grid?.overlays??{})){
      if(key in item.indicators)equal(line.values.at(-1),item.indicators[key],'Page 1 '+key);
     }
     equal(grid?.closedAt,bar.ts+span,'Page 1 time');
     if(gridChart?.market!==market||!gridChart.caption.includes('629 '+market+' ')||
       !gridChart.caption.includes(tf+' • '+item.closeIST+' • '+bar.close.toFixed(['SOLUSD','XRPUSD'].includes(market)?4:2)))throw Error('Telegram caption mismatch');
    }
    const missing=Object.keys(item.indicators).filter(k=>item.indicators[k]==null);
    item.status=missing.length?'WAIT DATA':'PASS';
    if(missing.length)item.reason=missing.map(k=>{
     const minutes={VWAP_STANDARD:1440,AVWAP15M:15,AVWAP30M:30,AVWAP1H:60,AVWAP4H:240}[k];
     return k+' '+(minutes&&anchorWait09(five,bar.ts+span,minutes)||'INSUFFICIENT INDICATOR WARM-UP');
    }).join(' / ');
   }catch(e){item.status='FAIL';item.reason=e.message.endsWith(' mismatch')?e.message:'indicator or chart exception'}
  }
 }
}
