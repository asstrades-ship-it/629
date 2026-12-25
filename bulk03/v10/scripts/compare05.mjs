// Compare the original and candidate with fixed, offline market data.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const load=async file=>import('data:text/javascript;base64,'+Buffer.from(readFileSync(file,'utf8')+'\nexport {combinedPreview,monitorSettings,workerChartPng};').toString('base64'));
const left=await load(process.argv[2]),right=await load('src/worker/production-entry.mjs');
const nowMs=Date.UTC(2026,11,17,7,30);
for(const action of ['BUY','SELL']){
const fetchFn=async url=>{
 const tf=new URL(url).searchParams.get('resolution');
 const span=parseInt(tf)*({m:60000,h:3600000,d:86400000}[tf.at(-1)]);
 const end=Math.floor(nowMs/span)*span;
 const result=Array.from({length:500},(_,i)=>{

 const sign=action==='BUY'?1:-1;
 const close=90000+sign*((tf==='1d'?10000:tf==='5m'?0:-1000)+10*i-(i===498?80:0));
 return {time:(end-(500-i)*span)/1000,open:close-sign,high:close+3,low:close-3,close,volume:100+i};
 });
 return Response.json({success:true,result});
};

let previous;
for(const [name,api] of [['before',left],['after',right]]){
 const data=await api.combinedPreview({tf:'5m',nowMs,fetchFn,monitorOptions:api.monitorSettings()});
 assert.equal(data.monitor.decision.action,action);
 const images=[];
 for(const c of data.monitor.report.charts){
  const png=Buffer.from(await api.workerChartPng(c));
  images.push(png);
  writeFileSync('previews05/'+action+'-'+name+'-'+images.length+'.png',png);
 }
 assert.equal(images.length,3);
 if(previous){
  assert.deepEqual(previous.data,data);
  images.forEach((image,i)=>assert.ok(image.equals(previous.images[i]),'PNG mismatch '+action+' '+i));
  console.log(action,'identical data and three identical PNG files');
 }
 previous={images,data};
}
}
