import {writeFile} from 'node:fs/promises';
import {monitorSettings,telegramMonitor} from '../src/github/telegramMonitor.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';

const nowMs=Date.UTC(2026,11,15,12);
const settings=monitorSettings(JSON.stringify({frames:['1m','3m','5m','15m','30m','1h','2h','4h'],summary:true,images:["AVWAP1H","RSI14","4H OHLC"]}));
const histories={};
let seed=40;
const random=()=>((seed=seed*16807%2147483647)/2147483647);
for(const [j,tf] of settings.frames.entries()){
 let price=91000;
 histories[tf]=Array.from({length:500},(_,i)=>{
  const open=price;
  price+=70*(random()-.5)+8*Math.sin(i/8+j);
  return {ts:nowMs-(500-i)*RESOLUTION_MS[tf],open,close:price,high:Math.max(open,price)+random()*29,low:Math.min(open,price)-random()*23,volume:10+random()*120};
 });
}
const report=telegramMonitor({histories,changes:[],nowMs,tf:'5m',settings});
for(const [i,chart] of report.charts.entries()){
 const name=['avwap','rsi','four-hour','short','medium','long','master'][i];
 await writeFile(new URL(name+'.png',import.meta.url),await workerChartPng(chart));
}
