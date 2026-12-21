import {runBacktest} from '../src/engine/backtester.mjs';
import {STRATEGIES_26} from '../src/core/constants.mjs';
let seed=42,last=45000;
const random=()=>((seed=seed*16807%2147483647)/2147483647);
const referenceMs=Date.UTC(2026,11,14);
const candles5m=Array.from({length:3000},(_,i)=>{
 const open=last,close=last+=300*(random()-.5);
 return {ts:referenceMs-(3000-i)*300000,open,close,high:Math.max(open,close)+60*random(),low:Math.min(open,close)-60*random(),volume:random()*100};
});
for(const {id,name} of STRATEGIES_26){
 const counts=[3,5].map(netRr=>{
  const r=runBacktest({strategyId:id,referenceMs,timeframe:'5m',period:'W',periodOffset:-1,candles5m,netRr,contractSpec:{lotSize:1,tickSize:.5,contractSizeUsd:.001,marginRate:.005,feeRate:.0005,slippagePct:.0002,fundingRatePer8h:.0001}});
  if(!Number.isFinite(r.netPnlInr)||r.totalTrades&&!(r.feesInr>0))throw Error(id);
  return r.totalTrades;
 });
 console.log('| '+[id,name,'PASS',...counts].join(' | ')+' |');
}
