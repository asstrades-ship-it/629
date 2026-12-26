import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {combinedPreview} from '../src/github/combinedPreview.mjs';
import {monitorSettings} from '../src/github/telegramMonitor.mjs';
import {RESOLUTION_MS} from '../src/core/dataValidator.mjs';
const source=readFileSync(new URL('../src/worker/production-entry.mjs',import.meta.url),'utf8');
const worker=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {combinedPreview,monitorSettings,scheduledReport629,loadCompletedCandles,commonVwap};').toString('base64'));
// Observed Delta closes for 22 Dec 00:55 IST. Other OHLCV rows are isolated test data.
const nowMs=Date.UTC(2026,11,21,19,27,29),prices={BTCUSD:44744,ETHUSD:1476.40,SOLUSD:57.018,XRPUSD:0.7475};
function fixture(market){
 const seen=new Set();
 const fetchFn=async url=>{
  const q=new URL(url).searchParams,tf=q.get('resolution'),end=+q.get('end'),step=RESOLUTION_MS[tf]/1000;
  assert.equal(q.get('symbol'),market);seen.add(tf);
  const result=Array.from({length:501},(_,i)=>{
   const close=i===500?999999:prices[market];
   return {time:end-(500-i)*step,open:close,high:close+1,low:close-Math.min(1,close/10),close,volume:100};
  });
  return Response.json({success:true,result});
 };
 return {fetchFn,seen};
}
for(const [name,api] of Object.entries({worker,modular:{combinedPreview,monitorSettings}})){
 test(name+' keeps concurrent BTC and ETH candles, captions and photo identity aligned',async()=>{
  await Promise.all(['ETHUSD','BTCUSD'].map(async market=>{
   const {fetchFn,seen}=fixture(market);
   const {snapshot,monitor}=await api.combinedPreview({market,nowMs,tf:'5m',fetchFn,monitorOptions:api.monitorSettings()});
   assert.equal(seen.size,10);
   assert.equal(snapshot.market,market);
   assert.equal(snapshot.candle.close,prices[market]);
   const grid=monitor.charts.find(c=>c.panels?.some(p=>p.tf==='5m'));
   assert.equal(grid.panels.find(p=>p.tf==='5m').close,prices[market]);
   assert.equal(grid.market,market);
   assert.doesNotMatch(monitor.text,market==='ETHUSD'?/BTCUSD/:/ETHUSD/);
  }));
 });
}
test('automatic ETH WAIT and retest summary never use a BTC title or forming price',async()=>{
 const market='ETHUSD',settings={...worker.monitorSettings(),summary:true,manualStatus:true};
 const {monitor}=await worker.combinedPreview({market,nowMs,tf:'5m',automatic:true,fetchFn:fixture(market).fetchFn,monitorOptions:settings});
 const {page}=monitor.charts.find(c=>c.summary);
 assert.equal(page.current,1476.4);
 assert.equal(page.closed,Date.UTC(2026,11,21,19,25));
 assert.equal(monitor.report.silent,true);
  assert.equal(monitor.report.charts.length,0);
  const main=monitor.charts.find(c=>c.panels?.some(p=>p.tf==='5m'));
  assert.ok(main);
  assert.match(main.caption,/629 ETHUSD/);
  assert.doesNotMatch(main.caption,/BTCUSD|999999/);
 const report=worker.scheduledReport629({market,page,decision:monitor.decision,charts:monitor.charts,events:[{frame:'5m',close:page.closed,message:'RETEST_BUY'}],settings,tf:'5m',nowMs});
 assert.equal(report.charts.length,2);
 for(const c of report.charts){
  assert.match(c.caption,/629 ETHUSD/);
  assert.equal(c.market,market);
  assert.doesNotMatch(c.caption,/BTCUSD|999999/);
 }
});
test('mismatched source symbol fails closed even with otherwise valid candles',async()=>{
 for(const run of [combinedPreview,worker.combinedPreview]){
  for(const where of ['body','candle']){
   const {fetchFn}=fixture('BTCUSD');
   await assert.rejects(run({market:'BTCUSD',tf:'5m',nowMs,fetchFn:async url=>{
    const body=await (await fetchFn(url)).json();
    (where==='body'?body:body.result[0]).symbol='ETHUSD';
    return Response.json(body);
   }}),/MARKET_MISMATCH/);
  }
 }
});
test('summary pixels change only at the market heading, and legacy BTC defaults are preserved',async()=>{
 const {monitor}=await worker.combinedPreview({market:'ETHUSD',nowMs,tf:'5m',automatic:true,fetchFn:fixture('ETHUSD').fetchFn,monitorOptions:{...worker.monitorSettings(),summary:true,manualStatus:true}});
 const chart=monitor.charts.find(c=>c.summary);
 const pixels=async market=>{
  const bytes=Buffer.from(await worker.chart629({...chart,market}));
  const {inflateSync}=await import('node:zlib');
  return inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33)));
 };
 const btc=await pixels('BTCUSD'),eth=await pixels('ETHUSD'),offset=(1440*3+1)*110;
 assert.ok(btc.equals(await pixels(undefined)));
 assert.ok(!btc.subarray(0,offset).equals(eth.subarray(0,offset)));
 assert.ok(btc.subarray(offset).equals(eth.subarray(offset)));
});

test('informational retests carry independent completed times without an entry message',()=>{
 const slot=Math.floor(nowMs/300000)*300000;
 const event={close:slot,frame:'5m',message:'RETEST_BUY'};
 const report=worker.scheduledReport629({market:'ETHUSD',tf:'5m',nowMs,
  settings:{alerts:['retest'],alertFrames:['5m']},decision:{action:'WAIT'},
  events:[event,event],page:{frame:'5m',strategy:'WMA12'},
  charts:[{summary:[{tf:'5m',closedAt:slot,close:1476.4},{tf:'1d'}]}]});
 assert.deepEqual(report.messages,[]);
 assert.match(report.charts[0].caption,/INFORMATION ONLY.*CONFIRMED RETEST/);
 assert.match(report.charts[0].caption,/5m 1476.4 12-22 00:55.*1d WAIT DATA/);
 assert.equal(report.body.split('RETEST').length,2);
});
test('dashboard caches only fresh Delta candles by market and frame and clears missing data',async()=>{
 const {historyBarsForVwap}=await import('../../../v10-assets/engine/hlc.mjs');
 const html=readFileSync(new URL('../../../index.html',import.meta.url),'utf8');
 const state={candlesByKey:{},deltaCandleKeys:{},lastDataSuccess:{}};
 const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
 const get=Function('state','fetch','Date','TF_CONFIG','historyBarsForVwap',extract('function getSeriesKey','function getAnchorATRs')+
  extract('function candleFeedFresh','function renderMasterMA')+extract('async function fetchLiveCandles','function applyLiveSpotPrice')+';return fetchLiveCandles');
 let calls=0,time=nowMs;
 const fetchFrame=get(state,async url=>{
  calls++;
  const market=new URL(url).searchParams.get('symbol');
  if(calls>2)return Response.json({success:true,symbol:'ETHUSD',result:[]});
  return fixture(market).fetchFn(url);
 },{now:()=>time},{'1m':{ms:60000},'1d':{ms:86400000}},historyBarsForVwap);
 for(const m of ['BTCUSD','ETHUSD'])for(let i=0;i<2;i++)assert.equal(await fetchFrame(m,'1m'),true);
 assert.equal(calls,2);
 time+=60000;
 assert.equal(await fetchFrame('BTCUSD','1m'),false);
 assert.equal(state.candlesByKey.BTCUSD__1m,undefined);
 assert.equal(state.candlesByKey.ETHUSD__1m.at(-1).c,1476.4);
 assert.equal(await fetchFrame('BTCUSD','1d'),false);
 assert.doesNotMatch(html,/generateSeedCandles/);
});

test('late UTC day still has the previous daily VWAP without extending entry history',async()=>{
 const nowMs=Date.UTC(2026,11,21,23,55),referenceRows=[];
 const rows=await worker.loadCompletedCandles('5m',{nowMs,referenceRows,fetchFn:async url=>{
  const q=new URL(url).searchParams;
  assert.equal(q.get('end')-q.get('start'),576*300);
  return Response.json({success:true,result:Array.from({length:577},(_,i)=>{
   const time=+q.get('start')+300*i,close=time< Date.UTC(2026,11,21)/1000?10:20;
   return {time,open:close,high:close,low:close,close,volume:1};
  })});
 }});
 assert.equal(referenceRows.length,576);
 assert.equal(rows.length,500);
 const ref=worker.commonVwap(referenceRows,nowMs);
 assert.equal(ref.get(Date.UTC(2026,11,21)).VWAP_STANDARD,10);
 assert.equal(ref.get(nowMs).VWAP_STANDARD,20);
});

test('small price decimals survive the scheduled caption, summary and individual grid close',async()=>{
 for(const market of ['SOLUSD','XRPUSD']){
  const {monitor}=await worker.combinedPreview({market,nowMs,tf:'5m',automatic:true,
   fetchFn:fixture(market).fetchFn,monitorOptions:{...worker.monitorSettings(),manualStatus:true,summary:true}});
  assert.equal(monitor.report.silent,true);
   assert.equal(monitor.report.charts.length,0);
   const main=monitor.charts.find(c=>c.panels?.some(p=>p.tf==='5m'));
   assert.ok(main);
   const caption=main.caption;
  assert.ok(caption.includes(market)&&caption.includes(prices[market].toFixed(4)));
  assert.equal(monitor.charts.find(c=>c.summary).page.current,prices[market]);
  assert.equal(main.panels.find(p=>p.tf==='5m').close,prices[market]);
 }
});
