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
 const run=el('button','Run backtest'),output=el('pre','No simulation yet'),download=el('a','Download trades CSV');
 download.hidden=true;
 let job;
 run.onclick=async()=>{
  if(job){job.abort();return;}
  const market=symbol(),settings=preferences(),timeframe=tf.value,referenceMs=Date.now();
  const [contractSizeUsd,tickSize,feeRate,marginRate]=terms[market];
  const options={market,timeframe,period:period.value,periodOffset:-1,referenceMs,
   strategyId:strategy.value==='combined'?settings.strategies:strategy.value,
   initialCapitalInr:+capital.value,riskPercent:+risk.value,usdInr:+fx.value,netRr:+rr.value,
   volumeFilter:{enabled:!!settings.volumeFilter,maType:settings.volumeMA??'SMA20',multiplier:settings.multiplier??1},
   contractSpec:{contractSizeUsd,tickSize,feeRate,marginRate,lotSize:1,slippagePct:.0002,fundingRatePer8h:.0001}};
  if(!options.strategyId?.length){output.textContent='Select and save one or more strategies first.';return;}
  if(download.href)URL.revokeObjectURL(download.href);
  download.hidden=true;
  job=new AbortController();run.textContent='Cancel';output.textContent='Loading '+market;
  try{
   const candles5m=await history(market,timeframe,options.period,referenceMs,n=>output.textContent='Checking candles · '+n+'%',job.signal);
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
// Live estimates only. Delta India GST applies to both commissions, not notional or funding.
function sizeAlertTrade(input){
 const {entry,stop,side,rr,spec}=input;
 const d=side==='LONG'?1:-1, tick=spec.tickSize, feeRate=spec.feeRate*1.18;
 if(!(d*(entry-stop)>0&&stop>0&&entry>0&&rr>0))return null;
 const result=sizeNetTrade({...input,spec:{...spec,feeRate}});
 if(!result)return null;
 const net=trigger=>{
  const fill=Math.round(trigger*(1-d*spec.slippagePct)/tick)*tick;
  return d*(fill-entry)-feeRate*(entry+fill)-entry*spec.fundingRatePer8h*3;
 };
 // Rounding a slipped fill to a tick can undershoot the requested net multiple.
 const loss=-net(stop);
 if(!(loss>0))return null;
 let target=result.target;
 if(net(target)<rr*loss)target=Math.round(target/tick+d)*tick;
 if(!(target>0&&net(target)>=rr*loss))return null;
 return {...result,target};
}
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
 const targets=[3,5].map(rr=>sizeAlertTrade({side:long?'LONG':'SHORT',entry,stop,budget:500,capital:10000,spec,fx:85,rr})?.target);
 if(!(atr>0&&stop>0&&targets[settings.rr===5?1:0]))return {action:'WAIT',reason:'Risk limit'};
 return {...signal,entry,stop,targets};
}
