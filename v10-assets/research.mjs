import {auditDataset} from './engine/datasetQuality.mjs';
import {INDICATORS,MODES,normalizeModes,validateModes} from './engine/indicatorModes.mjs';
import {savePreset,archivePreset,setPrimary} from './engine/savedPresets.mjs';
import {applyCommonVwap} from './engine/commonVwap.mjs';
import {strategyEvents} from './engine/selection.mjs';
import {computeIndicatorBundle} from './engine/indicators.mjs';
import {runBacktest,sizeNetTrade} from './engine/backtester.mjs';
import {STRATEGIES_26} from './core/constants.mjs';
import {validateCandles} from './core/dataValidator.mjs';
import {getCalendarPeriodRange,formatIstTimestamp} from './core/istTime.mjs';

// Delta India linear contracts, observed 2026-12-16. Historical costs are estimates.
const terms={BTCUSD:[.001,.5,.0005,.005],ETHUSD:[.01,.05,.0005,.005],SOLUSD:[1,.0001,.0005,.01],XRPUSD:[1,.0001,.0005,.01],XAUTUSD:[.001,.01,.0001,.01],SLVONUSD:[.1,.01,.0001,.02],OILUSD:[.1,.01,.0002,.04]};
export async function history(market,timeframe,period,referenceMs,progress,signal){
 const range=getCalendarPeriodRange(period,referenceMs,-1);
 const step=300000,rows=[];
 const start=range.startMs-250*step*({'5m':1,'15m':3,'30m':6,'1h':12}[timeframe]);
 for(let from=start;from<range.endMs;from+=500*step){
  const to=Math.min(range.endMs,from+500*step);
  const q=new URLSearchParams({symbol:market,resolution:'5m',start:from/1000,end:to/1000});
  const response=await fetch('https://api.india.delta.exchange/v2/history/candles?'+q,{signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  if(!response.ok)throw Error('Delta HTTP '+response.status);
  const data=await response.json();
  if(!data.success||!Array.isArray(data.result))throw Error('Missing history');
  const bars=data.result.map(c=>({...c,ts:Number(c.time)*1000})).filter(c=>c.ts>=from&&c.ts<to).sort((a,b)=>a.ts-b.ts);
  const valid=validateCandles(bars,{timeframe:'5m',nowMs:to,maxStaleMs:0});
  if(!valid.ok||valid.candles.length!==(to-from)/step)throw Error('Incomplete 5m history');
  rows.push(...valid.candles);
  progress(Math.round(100*(to-start)/(range.endMs-start)));
 }
 return rows;
}

export function mountBacktest(symbol,preferences){
 const panel=document.getElementById('research');
 const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;panel.append(node);return node;};
 el('p','Previous completed period · 05:30 IST sessions · next-bar simulation only. Uses estimated taker fees, 0.02% slippage and 0.01% funding per 8 hours.');
 const field=(label,choices,value)=>{
  const row=el('label',label),input=document.createElement(choices?'select':'input');
  if(choices)for(const [id,name] of choices)input.add(new Option(name,id));
  else{input.type='number';input.min='0.01';input.step='any';}
  input.value=value;row.append(input);return input;
 };
 const pairs=values=>values.map(v=>[v,v]);
 const strategy=field('Strategy',[['combined','Saved combination'],...STRATEGIES_26.map(s=>[s.id,s.id+' '+s.name])],'S01');
 const tf=field('Interval',pairs(['5m','15m','30m','1h']),'5m');
 const period=field('Previous period',[['D','Day'],['W','Week'],['M','Month'],['Y','Year']],'D');
 const rr=field('Net reward',[[3,'1:3'],[5,'1:5']],3);
 const capital=field('Capital INR',null,10000),risk=field('Risk %',null,5),fx=field('USD / INR',null,85);
 const indicatorPanel=el('details','');
 const indicatorTitle=document.createElement('summary');indicatorTitle.textContent='Indicator Manager — research settings';indicatorPanel.append(indicatorTitle);
 const indicatorNote=document.createElement('p');indicatorNote.textContent='Configuration preview: only volume filter is connected. Other modes cannot yet be applied to simulations.';indicatorPanel.append(indicatorNote);
 const modeInputs={};
 for(const id of INDICATORS){
 const row=document.createElement('label');row.textContent=id+' ';row.style.display='block';
 const select=document.createElement('select');for(const mode of MODES)select.add(new Option(mode,mode));
 select.value=id==='VOLUME'&&preferences().volumeFilter?'FILTER':'DISPLAY';row.append(select);indicatorPanel.append(row);modeInputs[id]=select;
 }
 const readModes=()=>Object.fromEntries(INDICATORS.map(id=>[id,modeInputs[id].value]));
 const applyModes=modes=>{const normalized=normalizeModes(modes);for(const id of INDICATORS)modeInputs[id].value=normalized[id];};
 const datasetPanel=el('details','');
 const datasetTitle=document.createElement('summary');datasetTitle.textContent='Dataset Manager — local historical data';datasetPanel.append(datasetTitle);
 const datasetMarket=document.createElement('select');for(const id of Object.keys(terms))datasetMarket.add(new Option(id,id));datasetMarket.value=symbol();datasetPanel.append(datasetMarket);
 const datasetFile=document.createElement('input');datasetFile.type='file';datasetFile.accept='.json,application/json';datasetPanel.append(datasetFile);
 const datasetStatus=document.createElement('pre');datasetStatus.textContent='Select existing candle JSON. Confirm its market before importing.';datasetPanel.append(datasetStatus);
 let imported=null,importGeneration=0;
 datasetMarket.onchange=()=>{importGeneration++;imported=null;datasetFile.value='';datasetStatus.textContent='Select file for the chosen market.';};
 datasetFile.onchange=async()=>{const generation=++importGeneration;imported=null;const file=datasetFile.files?.[0],market=datasetMarket.value;if(!file)return;
 try{if(file.size>100*1024*1024)throw Error('File exceeds 100 MiB local import limit');
 const raw=JSON.parse(await file.text());const declared=raw?.market??raw?.symbol;if(declared&&declared!==market)throw Error('MARKET_MISMATCH');
 const result=auditDataset(raw);if(generation!==importGeneration)return;
 datasetStatus.textContent=JSON.stringify(result.report,null,2);
 if(result.report.ready)imported={market,candles:result.candles};
 }catch(e){if(generation===importGeneration)datasetStatus.textContent=e.message;}};
 const presetKey='629.research.presets.v1';
 let presets=[];
 try{const raw=localStorage.getItem(presetKey);if(raw){presets=JSON.parse(raw);if(!Array.isArray(presets))throw Error('Invalid preset storage');}}catch(e){el('p','Saved strategy storage unavailable: '+e.message);return;}
 const saved=field('Saved strategy',[],'');
 const nameRow=el('label','Strategy name'),name=document.createElement('input');name.type='text';nameRow.append(name);
 const notice=el('p','Saved strategies are local to this browser; live alerts remain unchanged.');
 const refresh=()=>{saved.replaceChildren(new Option('Custom / active combination',''));for(const p of presets.filter(p=>!p.archived))saved.add(new Option((p.primary?'★ ':'')+p.name,p.id));};
 const persist=next=>{localStorage.setItem(presetKey,JSON.stringify(next));presets=next;refresh();};
 const save=el('button','Save named strategy'),archive=el('button','Archive selected'),primary=el('button','Toggle main strategy');
 let loaded=null;
 saved.onchange=()=>{loaded=presets.find(p=>p.id===saved.value)??null;if(!loaded)return;const s=loaded.settings;name.value=loaded.name;strategy.value=s.strategyChoice;tf.value=s.timeframe;period.value=s.period;rr.value=s.rr;capital.value=s.capital;risk.value=s.risk;fx.value=s.fx;applyModes(s.indicatorModes??{VOLUME:s.volumeFilter?.enabled?'FILTER':'DISPLAY'});notice.textContent='Loaded original strategy and volume settings.';};
 strategy.addEventListener('change',()=>{loaded=null;saved.value='';});
 const currentSettings=()=>{const s=preferences();return {strategyChoice:strategy.value,strategyId:strategy.value==='combined'?(loaded?.settings.strategyId??s.strategies):strategy.value,timeframe:tf.value,period:period.value,rr:+rr.value,capital:+capital.value,risk:+risk.value,fx:+fx.value,indicatorModes:readModes(),volumeFilter:{...(loaded?.settings.volumeFilter??{maType:s.volumeMA??'SMA20',multiplier:s.multiplier??1}),enabled:modeInputs.VOLUME.value==='FILTER'}};};
 save.onclick=()=>{try{const result=savePreset(presets,{name:name.value,settings:currentSettings(),source:'629'});persist(result.records);saved.value=result.id;saved.onchange();notice.textContent=result.duplicate?'Identical configuration already saved.':'Saved locally.';}catch(e){notice.textContent=e.message;}};
 archive.onclick=()=>{try{persist(archivePreset(presets,saved.value));loaded=null;notice.textContent='Archived locally.';}catch(e){notice.textContent=e.message;}};
 primary.onclick=()=>{try{const id=saved.value;persist(setPrimary(presets,id,!presets.find(p=>p.id===id)?.primary));saved.value=id;notice.textContent='Main strategy selection saved.';}catch(e){notice.textContent=e.message;}};
 refresh();
 const run=el('button','Run backtest'),output=el('pre','No simulation yet'),download=el('a','Download trades CSV');
 download.hidden=true;
 let job;
 run.onclick=async()=>{
  if(job){job.abort();return;}
  const modes=readModes(),validation=validateModes(modes,{supportedFilters:['VOLUME']});
  const unsupportedOff=INDICATORS.filter(id=>id!=='VOLUME'&&modes[id]==='OFF');
  if(!validation.ok||unsupportedOff.length){output.textContent='Indicator configuration not yet supported: '+[...validation.errors,...unsupportedOff.map(id=>'OFF:'+id)].join(', ');return;}
  const market=symbol(),settings=preferences(),timeframe=tf.value,referenceMs=Date.now();
  const [contractSizeUsd,tickSize,feeRate,marginRate]=terms[market];
  const options={market,timeframe,period:period.value,periodOffset:-1,referenceMs,
   strategyId:currentSettings().strategyId,
   initialCapitalInr:+capital.value,riskPercent:+risk.value,usdInr:+fx.value,netRr:+rr.value,
   volumeFilter:currentSettings().volumeFilter,
   contractSpec:{contractSizeUsd,tickSize,feeRate,marginRate,lotSize:1,slippagePct:.0002,fundingRatePer8h:.0001}};
  if(!options.strategyId?.length){output.textContent='Select and save one or more strategies first.';return;}
  if(download.href)URL.revokeObjectURL(download.href);
  download.hidden=true;
  job=new AbortController();run.textContent='Cancel';output.textContent='Loading '+market;
  try{
   const range=getCalendarPeriodRange(options.period,referenceMs,-1),step=300000;
   const start=range.startMs-250*step*({'5m':1,'15m':3,'30m':6,'1h':12}[timeframe]);
   let candles5m;
   if(imported?.market===market){
    candles5m=imported.candles.filter(c=>c.ts>=start&&c.ts<range.endMs);
    if(candles5m.length!==(range.endMs-start)/step||candles5m[0]?.ts!==start||candles5m.at(-1)?.ts!==range.endMs-step)throw Error('Imported dataset does not cover requested period and warmup; missing-range repair pending');
   }else candles5m=await history(market,timeframe,options.period,referenceMs,n=>output.textContent='Checking candles · '+n+'%',job.signal);
   const r=runBacktest({...options,candles5m});
   output.textContent=[market+' · '+timeframe+' · '+r.strategyId,formatIstTimestamp(r.periodStartMs)+' to '+formatIstTimestamp(r.periodEndMs),
    r.totalTrades+' closed · '+r.openPositions+' open · '+r.winRate.toFixed(1)+'% wins',
    'Net ₹'+r.netPnlInr+' · Fees and funding ₹'+r.feesInr,'Drawdown ₹'+r.maxDrawdownInr+' · Equity ₹'+r.finalEquityInr,
    ...r.trades.slice(-3).map(t=>t.side+' '+t.entryPrice+' → '+t.exitPrice+' · '+t.exitReason)].join('\n');
   download.href=URL.createObjectURL(new Blob([r.csvHistory],{type:'text/csv'}));
   download.download=market+'-'+timeframe+'-trades.csv';download.hidden=false;
  }catch(e){output.textContent=job.signal.aborted?'Cancelled':'WAIT DATA · '+e.message;}
  finally{job=null;run.textContent='Run backtest';}
 };
}

// The chart is a new-entry preview. Only the scheduled monitor tracks open scenarios.
export function chartPlan(closed,market,settings,reference,span,now=Date.now()){
 const rows=closed.filter(c=>!span||c.t+span<=now).slice(-500).map(({t,o,h,l,c,v})=>({ts:t,open:o,high:h,low:l,close:c,volume:v}));
 if(rows.length<200)return {action:'WAIT',reason:'WAIT DATA'};
 const b=computeIndicatorBundle(rows);
 if(reference)applyCommonVwap(b,reference,rows,span,now);
 const signal=strategyEvents(rows,b,{volumeMA:'SMA20',multiplier:1,...settings},rows.length-1);
 if(signal.action==='WAIT')return signal;
 const [contractSizeUsd,tickSize,feeRate,marginRate]=terms[market];
 const entry=rows.at(-1).close,long=signal.action==='BUY',atr=b.atr14.at(-1);
 const stop=Math.round((entry+(long?-1:1)*1.5*atr)/tickSize)*tickSize;
 const spec={contractSizeUsd,tickSize,feeRate,marginRate,lotSize:1,slippagePct:.0002,fundingRatePer8h:.0001};
 const targets=[3,5].map(rr=>sizeNetTrade({side:long?'LONG':'SHORT',entry,stop,budget:500,capital:10000,spec,fx:85,rr})?.target);
 if(!(atr>0&&stop>0&&targets[settings.rr===5?1:0]))return {action:'WAIT',reason:'Risk limit'};
 return {...signal,entry,stop,targets};
}
