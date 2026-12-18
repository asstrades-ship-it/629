export function auditDataset(input,{nowMs=Date.now(),stepMs=300000}={}){
 const rows=Array.isArray(input)?input:input?.result;
 if(!Array.isArray(rows)||!Number.isSafeInteger(stepMs)||stepMs<=0||!Number.isFinite(nowMs))throw Error('INVALID_DATASET');
 const report={inputRows:rows.length,invalid:0,duplicates:0,conflicts:0,futureOrIncomplete:0,unaligned:0,outOfOrder:0,missing:0};
 const map=new Map(),conflicts=new Set();let previous=-Infinity;
 for(const r of rows){
 if(!r||typeof r!=='object'){report.invalid++;continue;}
 const ts=r.ts??(typeof r.time==='number'?r.time*1000:NaN);
 const {open,high,low,close,volume}=r;
 if(!Number.isSafeInteger(ts)||ts<=0||![open,high,low,close,volume].every(Number.isFinite)||Math.min(open,high,low,close)<=0||volume<0||high<Math.max(open,close,low)||low>Math.min(open,close)){report.invalid++;continue;}
 if(ts%stepMs){report.unaligned++;continue;}
 if(ts+stepMs>nowMs){report.futureOrIncomplete++;continue;}
 if(ts<previous)report.outOfOrder++;previous=ts;
 const c={ts,open,high,low,close,volume};
 if(map.has(ts)){report.duplicates++;if(JSON.stringify(map.get(ts))!==JSON.stringify(c)){report.conflicts++;conflicts.add(ts);}continue;}
 map.set(ts,c);
 }
 for(const ts of conflicts)map.delete(ts);
 const candles=[...map.values()].sort((a,b)=>a.ts-b.ts),gaps=[];
 for(let i=1;i<candles.length;i++){const count=(candles[i].ts-candles[i-1].ts)/stepMs-1;if(count>0){report.missing+=count;gaps.push({startMs:candles[i-1].ts+stepMs,endExclusiveMs:candles[i].ts,count});}}
 return {candles,gaps,report:{...report,validRows:candles.length,firstMs:candles[0]?.ts??null,lastMs:candles.at(-1)?.ts??null,ready:candles.length>0&&report.missing===0&&report.conflicts===0&&report.invalid===0&&report.unaligned===0&&report.futureOrIncomplete===0}};
}
