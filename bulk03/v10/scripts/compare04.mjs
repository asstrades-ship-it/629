// Run from bulk03/v10 with the cf76a06 Worker file as the first argument.
// Round zero warms both modules. Values are Node process CPU milliseconds.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const load=async file=>import('data:text/javascript;base64,'+Buffer.from(readFileSync(file,'utf8')+'\nexport {combinedPreview,monitorSettings,workerChartPng};').toString('base64'));
const left=await load(process.argv[2]),right=await load('src/worker/production-entry.mjs');
const nowMs=Date.UTC(2026,11,17,7,30);
const fetchFn=async url=>{
 const tf=new URL(url).searchParams.get('resolution');
 const span=parseInt(tf)*({m:60000,h:3600000,d:86400000}[tf.at(-1)]);
 const end=Math.floor(nowMs/span)*span;
 const result=Array.from({length:500},(_,i)=>{
 const price=90000+Math.sin(i/15)*300+i;
 return {time:(end-(500-i)*span)/1000,open:price,high:price+100,low:price-100,close:price+20,volume:100+i};
 });
 return Response.json({success:true,result});
};
const cpu=()=>{let c=process.cpuUsage();return (c.user+c.system)/1000};
for(let n=0;n<6;n++){
 let prev;
 for(const f of n%2?[right,left]:[left,right]){
 const start=cpu();
 const data=await f.combinedPreview({tf:'5m',nowMs,fetchFn,monitorOptions:f.monitorSettings()});
 const scan=cpu();
 const images=[];
 for(const c of data.monitor.report.charts)images.push(await f.workerChartPng(c));
 console.log(n,f===left?'before':'after',Math.round(scan-start),Math.round(cpu()-scan));
 if(n===0&&process.argv.includes('--previews'))images.forEach((png,i)=>
  writeFileSync('previews04/'+(f===left?'before':'after')+'-'+(i+1)+'.png',png));
 if(prev)assert.deepStrictEqual(data,prev);
 prev=data;
 }
}
