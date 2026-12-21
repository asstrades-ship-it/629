import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync,inflateSync} from 'node:zlib';
const read=f=>readFileSync(new URL('../'+f,import.meta.url));
const examples=JSON.parse(gunzipSync(read('previews06/delta.json.gz')));
const api=await import('data:text/javascript;base64,'+Buffer.from(read('src/worker/production-entry.mjs')+'\nexport {combinedPreview,monitorSettings,workerChartPng,samePlotWindow}').toString('base64'));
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
 const p=await api.combinedPreview({tf:'5m',nowMs,fetchFn,monitorOptions:api.monitorSettings(settings)});
 return p.monitor;
}
function checkPanel(p,data,nowMs){
 const rows=data[p.tf],span=parseInt(p.tf)*({m:60,h:3600,d:86400}[p.tf.at(-1)]);
 assert.equal(rows.length,500);
 assert.equal(p.closedAt,Math.floor(nowMs/(span*1000))*span*1000);
 for(const [i,c] of rows.entries())assert.equal(c.time,p.closedAt/1000-(500-i)*span);
 const closes=rows.map(c=>c.close);
 const tr=rows.slice(1).map((c,i)=>Math.max(c.high,closes[i])-Math.min(c.low,closes[i]));
 near(p.atr,tr.slice(14).reduce((v,r)=>v+(r-v)/14,avg(tr.slice(0,14))));
 near(p.volumeRatio,rows.at(-1).volume/avg(rows.slice(-21,-1).map(c=>c.volume)));
 assert.equal(p.volumeMA,'SMA20');
 assert.equal(p.candles.length,60);
 assert.ok(Object.keys(p.overlays).every(k=>!/(?:EMA|WMA)\d+[HL]$/.test(k)));
 for(const o of Object.values(p.overlays))assert.equal(o.width,3);
 for(const [i,c] of p.candles.entries()){
  const j=i+440;
  for(const k of ['open','high','low','close','volume'])assert.equal(c[k],rows[j][k]);
  near(p.volumeLine[i],avg(rows.slice(j-19,j+1).map(r=>r.volume)));
  for(const n of [12,144]){
   const weighted=closes.slice(j+1-n,j+1).reduce((sum,v,k)=>sum+v*(k+1),0);
   near(p.overlays['WMA'+n+'C'].values[i],weighted*2/(n*(n+1)));
  }
  for(const n of [21,50,200]){
   const ema=closes.slice(n,j+1).reduce((v,x)=>v+(x-v)*2/(n+1),avg(closes.slice(0,n)));
   near(p.overlays['EMA'+n+'C'].values[i],ema);
  }
  const end=rows[j].time+span,day=Math.floor((end-1)/86400)*86400;
  const ref=data['5m'].filter(r=>r.time>=day&&r.time+300<=end);
  const actual=p.overlays.VWAP_STANDARD.values[i];
  if(!ref.length||ref[0].time!==day)assert.equal(actual,null);
  else near(actual,ref.reduce((s,r)=>s+(r.high+r.low+r.close)*r.volume,0)/(3*ref.reduce((s,r)=>s+r.volume,0)));
 }
}
function checkCandles(p,i,image){
 const prices=[...p.candles.flatMap(c=>[c.high,c.low]),...Object.values(p.overlays).flatMap(o=>o.values.filter(Number.isFinite))];
 const min=Math.min(...prices),max=Math.max(...prices),range=max-min;
 const y=v=>2*(Math.floor(i/2)*660+58+Math.round(440*((max-v)/range+.04)/1.08));
 const colors=new Set(),wicks=new Set(),volumes=new Set();
 for(const [j,c] of p.candles.entries()){
  const x=2*(720*(i%2)+Math.round(10+(j+.5)*520/60));
  const color=c.close>=c.open?0x0000ff:0xff0000;
  const top=Math.min(y(c.open),y(c.close)),bottom=Math.max(y(c.open),y(c.close));
  assert.equal(image.at(x+3,top),color,p.tf+' body '+j);
  colors.add(color);
  const base=2*(Math.floor(i/2)*660+620);
  const pixel=image.at(x,base-1);
  if(pixel===0x0000ff||pixel===0xff0000){
   assert.equal(pixel,color,p.tf+' volume '+j);
   volumes.add(pixel);
  }
  if(c.high>Math.max(c.open,c.close)){
   assert.equal(image.at(x,top-1),color,p.tf+' high wick');wicks.add(color);
  }
  if(c.low<Math.min(c.open,c.close)){
   assert.equal(image.at(x,bottom+2),color,p.tf+' low wick');wicks.add(color);
  }
 }
 assert.equal(colors.size,2);assert.equal(wicks.size,2);assert.equal(volumes.size,2);
}
for(const [action,fixture] of Object.entries(examples)){
 test(action==='WAIT'?'WAIT fixture under H1 now resolves BUY':action+' public Delta historical calculations and corrected image set',async()=>{
  const m=await replay(fixture);
  assert.equal(m.decision.action,action==='WAIT'?'BUY':action);
  const charts=m.report.charts;
  assert.equal(charts.length,1);
  assert.deepEqual(charts.flatMap(c=>c.panels??[]).map(p=>p.tf),['1m','3m','5m','15m']);
  for(const [idx,chart] of charts.entries()){
   const image=pixels(Buffer.from(await api.workerChartPng({...chart,historicalTest:true})));
   assert.deepEqual([image.w,image.h],[2880,2640]);
   if(action!=='WAIT')assert.ok(image.raw.equals(pixels(read('previews06/'+action+'-'+(idx+1)+'.png')).raw),'historical PNG changed');
   for(const [i,p] of (chart.panels??[]).entries()){
    checkPanel(p,fixture.data,fixture.nowMs);
    checkCandles(p,i,image);
   }
  }
 });
}
test('saved selections replace defaults and retain explicit widths',async()=>{
 const m=await replay(examples.WAIT,JSON.stringify({indicators:['EMA21H','WMA144C'],widths:{EMA21H:5}}));
 for(const p of m.report.charts.flatMap(c=>c.panels??[])){
  assert.deepEqual(Object.keys(p.overlays),['EMA21H','WMA144C']);
  assert.equal(p.overlays.EMA21H.width,5);assert.equal(p.overlays.WMA144C.width,3);
 }
});
test('VWAP resets at 05:30 IST with a visible break, while MAs remain continuous',async()=>{
 const midnight=Date.UTC(2026,5,5),bar=300000;
 const candles=[-2,-1,0,1].map(i=>({ts:midnight+i*bar,open:90,high:91,low:89,close:90}));
 const render=async name=>pixels(Buffer.from(await api.workerChartPng({tf:'5m',candles,overlays:{[name]:{values:[100,100,100,100],color:'#6A6AFF'}}})));
 const v=await render('VWAP_STANDARD'),ma=await render('EMA21C');
 const hits=(img,x)=>Array.from({length:700},(_,y)=>img.at(x,y)).includes(0x6a6aff);
 assert.ok(hits(v,300)&&hits(v,920)&&!hits(v,600)&&hits(ma,600));
 for(const key of ['VWAPH','VWAPL','VWAPC','AVWAP15M','AVWAP30M','AVWAP1H','AVWAP4H'])assert.equal(api.samePlotWindow(key,midnight-bar,midnight),false);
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
 const panels=async f=>(await replay(f,JSON.stringify({frames}))).charts.flatMap(c=>c.panels??[]);
 const all=await panels(fixture);
 assert.deepEqual(all.map(p=>p.tf),frames);
 for(const p of all)checkPanel(p,fixture.data,fixture.nowMs);
 const partial=await panels({...fixture,data:{...fixture.data,'4h':[]}});
 assert.deepEqual(partial.find(p=>p.tf==='4h'),{tf:'4h',missing:true});
 assert.deepEqual(partial.find(p=>p.tf==='1h'),all.find(p=>p.tf==='1h'));
});
