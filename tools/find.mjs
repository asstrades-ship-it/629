import {telegramMonitor,monitorSettings} from '../source/bulk03/v10/src/github/telegramMonitor.mjs';
import {RESOLUTION_MS as ms} from '../src/core/dataValidator.mjs';
import {calcWma,calcEma} from '../src/engine/indicators.mjs';
import {buildOption8Preview629,zoneState629} from '../src/github/option8Zone629.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
import {formatIstTimestamp as ist} from '../src/core/istTime.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const order=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'],market='BTCUSD',settings=monitorSettings(),end=Date.parse('2026-12-31T00:00:00Z');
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
 for(const tf of ['5m','15m','1m','3m'])histories[tf]=await candles(tf,at,500);
 const check=()=>telegramMonitor({market,nowMs:at,histories,settings,tf:'5m',changes:[],lastCloses:{'5m':at-300000}});
 const initial=check();
 console.log('CHECK',ist(at),side,initial.decision.action,initial.decision.reason);
 if(initial.decision.action!==side)continue;
 for(const tf of order)histories[tf]??=await candles(tf,at,500);
 const monitor=check();
 const v=buildOption8Preview629({monitor,market,at});
 console.log('ZONE',v.zone.reason);
 if(!v.zone.confirmed||v.zone.side!==side||v.zone.breakAt>=at||!v.zone.entryAuthorized||v.wma!==side||!v.text.includes('ENTRY '))continue;
 v.chart.panels=order.map(tf=>v.chart.panels.find(p=>p.tf===tf));
 for(const p of v.chart.panels){
  assert(p&&!p.missing&&p.candles.length===60&&p.closedAt===Math.floor(at/ms[p.tf])*ms[p.tf]);
  assert.equal(Object.keys(p.overlays).length,14);
  assert.equal(p.close,histories[p.tf].at(-1).close);
 }
 assert.equal(monitor.decision.plan.entry,five[i].close);
 const png=Buffer.from(await workerChartPng(v.chart));
 assert.equal(png.readUInt32BE(16),2160);assert.equal(png.readUInt32BE(20),5310);
 const text='TEST ALERT - NOT A LIVE SIGNAL\n629 PRICE ZONE | HISTORICAL '+side+'\n5M break '+ist(v.zone.breakAt)+'\n15M confirmed '+ist(at)+'\n'+v.text.replace('HISTORICAL / OFFLINE PREVIEW - NOT LIVE','🟢 Above both   🔴 Below both   🟡 Inside');
 hashes[side]=[png,text].map(x=>createHash('sha256').update(x).digest('hex').toUpperCase());
 writeFileSync('payload/'+side+'_OPTION8_HD.png',png);writeFileSync('payload/'+side+'_TEXT.txt',text);
 console.log('MATCH',side,ist(v.zone.breakAt),ist(at),five[i].close,JSON.stringify(hashes[side]));
 found[side]=true;if(found.BUY&&found.SELL)break;
}
assert(found.BUY&&found.SELL,'both confirmations required');
