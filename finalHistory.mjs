import {prepare629} from './source/bulk03/v10/src/github/imageOne629.mjs';
import {advance629} from './source/bulk03/v10/src/github/cycle629.mjs';
import {combinedReport629} from './source/bulk03/v10/src/github/combinedDelivery629.mjs';
import {telegramMonitor,monitorSettings} from './source/bulk03/v10/src/github/telegramMonitor.mjs';
import {RESOLUTION_MS as ms} from './source/bulk03/v10/src/core/dataValidator.mjs';
import {calcWma,calcEma} from './source/bulk03/v10/src/engine/indicators.mjs';
import {zoneState629} from './source/bulk03/v10/src/github/zone629.mjs';
import {workerChartPng} from './source/bulk03/v10/src/github/pricePng629.mjs';
import {formatIstTimestamp as ist} from './source/bulk03/v10/src/core/istTime.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const order=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'],market='BTCUSD',settings={...monitorSettings(),atr:false},end=Date.parse('2026-12-31T00:00:00Z');
const cache={},hashes={},found={};
mkdirSync('payload',{recursive:true});
async function candles(tf,t,n){
 const step=ms[tf],until=Math.floor(t/step)*step,start=until-n*step;
 const map=cache[tf]??=new Map();
 for(let a=start;a<until;){
  if(map.has(a)){a+=step;continue}
  let b=a+step;while(b<until&&!map.has(b)&&b<a+1000*step)b+=step;
  const url=new URL('https://api.india.delta.exchange/v2/history/candles');
  url.search=new URLSearchParams({symbol:market,resolution:tf,start:a/1000,end:b/1000});
  for(let i=0;i<3;i++){
   try{
    const r=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!r.ok)throw Error('Delta '+r.status);
    const data=await r.json();assert(data.success);
    for(const c of data.result){
     const ts=Number(c.time)*1000;if(ts<a||ts>=b)continue;
     const row={ts,open:+c.open,high:+c.high,low:+c.low,close:+c.close,volume:+c.volume};
     assert(ts%step===0&&Object.values(row).every(Number.isFinite)&&row.volume>=0&&row.high>=Math.max(row.open,row.close)&&row.low<=Math.min(row.open,row.close)&&row.low>0);
     map.set(ts,row);
    }
    if(!map.has(a))throw Error('no candle '+tf+' '+ist(a));
    break
   }catch(e){console.log(tf,e.message);if(i===2)throw e;await new Promise(r=>setTimeout(r,2000))}
  }
  a=b;
 }
 const rows=Array.from({length:n},(_,i)=>map.get(start+i*step));assert(rows.every(Boolean),'gap '+tf);return rows;
}
function states(rows){
 const v=rows.map(c=>c.close),w=calcWma(v,12),e=calcEma(v,21);
 return v.map((x,i)=>zoneState629(x,w[i],e[i]));
}
const five=await candles('5m',end,2500),quarter=await candles('15m',end,1200);
const f=states(five),q=states(quarter);
for(let i=f.length-1;i>=500;i-=3){
 const at=five[i].ts+300000,j=q.length-1-(end-at)/900000;
 const side=q[j]==='ABOVE'?'BUY':q[j]==='BELOW'?'SELL':null;
 if(!side||found[side]||q[j]===q[j-1]||q[j]!==f[i]||f[i]!==f[i-1]||five[i].close!==quarter[j].close)continue;
 const histories={};
 for(const tf of ['5m','15m','1m','3m'])histories[tf]=await candles(tf,at,540);
 const check=(t,previousPlan)=>telegramMonitor({market,nowMs:t,histories:Object.fromEntries(Object.entries(histories).map(([tf,r])=>[tf,r.filter(c=>c.ts+ms[tf]<=t).slice(-500)])),settings,tf:'5m',previousPlan,changes:[],lastCloses:{'5m':t-300000}});
 let prior;
 for(let n=1;n<=5;n++){
  const before=check(at-n*300000).decision;
  if(before.action!==side)continue;
  const held=check(at,before.plan).decision;
  if(held.action==='WAIT'&&held.plan?.side===side){prior=before.plan;break}
 }
 if(!prior)continue;
 for(const tf of order)histories[tf]??=await candles(tf,at,540);
 const verified=check(prior.closed).decision;
 if(verified.action!==side||verified.plan.entry!==prior.entry)continue;
 const monitor=check(at,verified.plan);
 const chart=monitor.charts.find(c=>c.pageNumber===1);
 const panels=chart.panels;
 const zone=advance629({market,at,panels,decision:monitor.decision});
 console.log('CHECK',side,ist(at),zone.reason??zone.zone?.reason);
 if(!zone.state.plan||zone.state.plan.side!==side)continue;
 monitor.zone629=zone;
 assert.equal(monitor.decision.plan.closed,prior.closed);
 assert.equal(zone.state.plan.entry,five[i].close);
 assert.equal(zone.state.plan.closed,at);
 assert(prior.closed<at&&zone.zone.breakAt<at);
 const report=combinedReport629({market,monitor,at,prefs:settings,claims:[{zone:true,frame:'15m',close:at,report:{action:'ZONE',messages:[],charts:[{...chart,market,eventSnapshotClose:at}]}}]});
 assert.equal(report.messages.length,1);assert.equal(report.charts.length,1);
 const image=prepare629(report.charts[0],monitor.decision,market);
 assert.equal(image.panels[3].zoneLane,side+' CONFIRMED');
 for(const p of image.panels)assert(!p.missing&&p.candles.length===60&&p.closedAt===Math.floor(at/ms[p.tf])*ms[p.tf]);
 const png=Buffer.from(await workerChartPng({...image,historicalTest:true}));
 assert.equal(png.readUInt32BE(16),2160);assert.equal(png.readUInt32BE(20),5634);
 const text='TEST ALERT - NOT A LIVE SIGNAL\n629 BTCUSD | OPTION C | HISTORICAL\n'+report.messages[0].split('\n').slice(2).join('\n')+'\nAUTO ORDERS OFF';
 assert(text.includes('HOLD '+side)&&text.includes('FRESH '+side)&&text.length<=1024);
 console.log('TESTBODY',JSON.stringify(text));
 hashes[side]=[png,text].map(x=>createHash('sha256').update(x).digest('hex').toUpperCase());
 writeFileSync('payload/'+side+'_OPTION8_HD.png',png);writeFileSync('payload/'+side+'_TEXT.txt',text);
 console.log('MATCH',side,ist(zone.zone.breakAt),ist(at),five[i].close,JSON.stringify(hashes[side]));
 found[side]=true;if(found.BUY&&found.SELL)break;
}
assert(found.BUY&&found.SELL,'both confirmations required');
