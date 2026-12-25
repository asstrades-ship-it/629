import {HD_INDICATORS} from '../src/github/telegramMonitor.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync,inflateSync} from 'node:zlib';
import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {monitorSettings} from '../src/github/telegramMonitor.mjs';
import {samePlotWindow,workerChartPng} from '../src/github/workerChartPng.mjs';
import {getDailySessionStartMs} from '../src/core/istTime.mjs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url));
const examples=JSON.parse(gunzipSync(read('previews06/delta.json.gz')));
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-7, String(x)+' vs '+y);
function pixels(b){
 const w=b.readUInt32BE(16),h=b.readUInt32BE(20),parts=[];
 for(let pos=8;pos<b.length;){
  const len=b.readUInt32BE(pos);
  if(b.toString('ascii',pos+4,pos+8)==='IDAT')parts.push(b.subarray(pos+8,pos+8+len));
  pos+=len+12;
 }
 const raw=inflateSync(Buffer.concat(parts));
 assert.equal(raw.length,h*(w*3+1));
 return {w,h,raw,at:(x,y)=>raw.readUIntBE((w*3+1)*y+1+x*3,3)};
}
async function replay({nowMs,data},settings){
 const fetchFn=async url=>{
  const q=new URL(url).searchParams;
  return Response.json({success:true,result:data[q.get('resolution')].filter(c=>c.time>=+q.get('start')&&c.time<+q.get('end'))});
 };
 const prefs={indicators:HD_INDICATORS,...(settings?JSON.parse(settings):{}),hdChart:true};
  const p=await combinedPreview({tf:'5m',nowMs,fetchFn,monitorOptions:monitorSettings(JSON.stringify(prefs))});
 return p.monitor;
}
function checkPanel(p,data,nowMs){
 const rows=data[p.tf],span=parseInt(p.tf)*({m:60,h:3600,d:86400}[p.tf.at(-1)]);
 assert.equal(rows.length,500);
 assert.equal(p.closedAt,Math.floor(nowMs/(span*1000))*span*1000);
 for(const [i,c] of rows.entries())assert.equal(c.time,p.closedAt/1000-(500-i)*span);
 assert.equal(p.candles.length,60);
 assert.deepEqual(Object.keys(p.overlays),['WMA12H','WMA12C','WMA12L','EMA21C','EMA50H','EMA50C','EMA50L','WMA144H','WMA144C','WMA144L','EMA200H','EMA200C','EMA200L','VWAPC']);
 for(const o of Object.values(p.overlays))assert.equal(o.width,2);
 for(const [i,c] of p.candles.entries()){
  const j=i+440;
  for(const k of ['open','high','low','close','volume'])assert.equal(c[k],rows[j][k]);
  for(const [suffix,field] of Object.entries({H:'high',C:'close',L:'low'})){
   for(const n of [12,144]){
    const weighted=rows.slice(j+1-n,j+1).reduce((sum,v,k)=>sum+v[field]*(k+1),0);
    near(p.overlays['WMA'+n+suffix].values[i],weighted*2/(n*(n+1)));
   }
   for(const n of suffix==='C'?[21,50,200]:[50,200]){
    const ema=rows.slice(n,j+1).reduce((v,x)=>v+(x[field]-v)*2/(n+1),avg(rows.slice(0,n).map(r=>r[field])));
    near(p.overlays['EMA'+n+suffix].values[i],ema);
   }
  }
  const end=rows[j].time+span,day=getDailySessionStartMs(end*1000-1)/1000;
  const ref=rows.filter(r=>r.time>=day&&r.time+span<=end);
  const actual=p.overlays.VWAPC.values[i];
  const volume=ref.reduce((sum,r)=>sum+r.volume,0);
  if(!ref.length||ref[0].time!==day||volume===0)assert.equal(actual,null);
  else near(actual,ref.reduce((s,r)=>s+r.close*r.volume,0)/volume);
 }
}
function checkCandles(p,i,image){
 const prices=[...p.candles.flatMap(c=>[c.high,c.low]),...Object.values(p.overlays).flatMap(o=>o.values.filter(Number.isFinite))];
 const min=Math.min(...prices),max=Math.max(...prices),range=max-min;
 const y=v=>Math.round((540*Math.floor(i/2)+82+Math.round(236*((max-v)/range+.04)/1.08))*1.5);
 const colors=new Set(),wicks=new Set();
 for(const [j,c] of p.candles.entries()){
  const x=Math.round((720*(i%2)+Math.round(10+(j+.5)*630/60))*1.5);
  const color=c.close>=c.open?0x0000ff:0xff0000;
  const top=Math.min(y(c.open),y(c.close)),bottom=Math.max(y(c.open),y(c.close));
  assert.equal(image.at(x,top),color,p.tf+' body '+j);
  colors.add(color);
  if(c.high>Math.max(c.open,c.close)){
   assert.equal(image.at(x,y(c.high)),color,p.tf+' high wick');wicks.add(color);
  }
  if(c.low<Math.min(c.open,c.close)){
   assert.equal(image.at(x,y(c.low)),color,p.tf+' low wick');wicks.add(color);
  }
 }
 assert.equal(colors.size,2);assert.equal(wicks.size,2);
}
for(const [action,fixture] of Object.entries(examples)){
 test(action==='WAIT'?'WAIT fixture under H1 now resolves BUY':action+' public Delta historical calculations and corrected image set',async()=>{
  const m=await replay(fixture);
  assert.equal(m.decision.action,action==='WAIT'?'BUY':action);
  const charts=m.report.charts;
  const chart=charts.find(c=>c.hd);
  assert.deepEqual(chart.panels.map(p=>p.tf),['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']);
  const image=pixels(Buffer.from(await workerChartPng({...chart,historicalTest:true})));
  assert.deepEqual([image.w,image.h],[2160,4050]);
  for(const [i,p] of chart.panels.entries()){
   checkPanel(p,fixture.data,fixture.nowMs);
   checkCandles(p,i,image);
  }
 });
}
test('indicator selection is respected while explicit line widths remain available',async()=>{
 const names=['EMA21H','WMA144C','EMA50H'];
 const m=await replay(examples.WAIT,JSON.stringify({indicators:names,widths:{EMA50H:5}}));
 for(const p of m.report.charts.flatMap(c=>c.panels??[])){
  assert.deepEqual(Object.keys(p.overlays),names);
  assert.equal(p.overlays.EMA50H.width,5);
 }
});
test('VWAP resets at 05:30 IST with a visible break, while MAs remain continuous',async()=>{
 const midnight=Date.UTC(2026,5,5),bar=300000;
 const candles=[-2,-1,0,1].map(i=>({ts:midnight+i*bar,open:90,high:91,low:89,close:90}));
 const render=async name=>pixels(Buffer.from(await workerChartPng({tf:'5m',candles,overlays:{[name]:{values:[100,100,100,100],color:'#6A6AFF'}}})));
 const v=await render('VWAP_STANDARD'),ma=await render('EMA21C');
 const hits=(img,x)=>Array.from({length:500},(_,y)=>img.at(x,y)).includes(0x6a6aff);
 assert.ok(hits(v,150)&&hits(v,450)&&!hits(v,300)&&hits(ma,300));
 for(const key of ['VWAPH','VWAPL','VWAPC','AVWAP15M','AVWAP30M','AVWAP1H','AVWAP4H'])assert.equal(samePlotWindow(key,midnight-bar,midnight),false);
});

test('dashboard candles and volumes use opaque blue and red',()=>{
 for(const path of ['../../index.html','../../pro-hlc-review.html']){
  const page=read(path).toString();
  assert.ok(page.includes("ctx.fillStyle = bar.c >= bar.o ? '#0000FF' : '#FF0000'"));
  assert.ok(page.includes("const color = isUp ? '#0000FF' : '#FF0000'"));
 }
 for(const path of ['dashboard/market.html','../../v10-hlc-preview.html'])
  assert.ok(read(path).toString().toUpperCase().includes("C.C>=C.O?'#0000FF':'#FF0000'"));
});
test('all ten native histories keep independent timestamps and OHLC, missing 4h stays unavailable',async()=>{
 const frames=['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d'];
 const fixture=examples.BUY;
 const summary=async f=>(await replay(f,JSON.stringify({frames}))).charts.find(c=>c.hd).panels;
 const all=await summary(fixture);
 assert.deepEqual(all.map(p=>p.tf),frames);
 const partial=await summary({...fixture,data:{...fixture.data,'4h':[]}});
 assert.equal(partial.find(p=>p.tf==='4h').missing,true);
 assert.deepEqual(partial.find(p=>p.tf==='1h'),all.find(p=>p.tf==='1h'));
});

test('disabled overlays cannot change candle scaling, pixels or legends',async()=>{
 const candles=Array.from({length:60},(_,i)=>({ts:i*300000,open:100,close:101,high:102,low:99}));
 const render=overlays=>workerChartPng({tf:'5m',candles,overlays});
 const hidden={enabled:false,color:'#DEADBE',values:candles.map(()=>99999)};
 assert.deepEqual(await render({WMA12H:hidden}),await render({}));
});
