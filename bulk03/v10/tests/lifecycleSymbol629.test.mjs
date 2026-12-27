import test from 'node:test';
import assert from 'node:assert/strict';
import {activeTargetEvents629,classify629Event,targetMilestones629,targetLevels629,fastAlignmentEvent629,approved629Events,fastAlignmentMa629,ema200Trend629} from '../src/github/approvedEvents629.mjs';
import {reportParts} from '../src/github/reportPlan.mjs';
import {eventReports629} from '../src/github/eventReports629.mjs';
import {standaloneReports629} from '../src/github/standaloneDelivery629.mjs';
import {chartStatus629,displaySignal629,ENTRY_COLORS_629,drawChartMarkers629} from '../src/github/chartStatus629.mjs';
const start=Date.UTC(2026,11,25,13,55),span=300000,close=start+span;
const settings={markets:['BTCUSD'],signalTf:'5m',directionAlerts:true,alerts:['status'],telegramText:true,charts:true,hdChart:false,darkChart:false};
const plan=side=>({market:'BTCUSD',frame:'5m',side,entry:50000,stop:side==='BUY'?49900:50100,target:side==='BUY'?50300:49700,risk:100,closed:start,managementClosed:start,managementState:'STRONG'});
for(const side of ['BUY','SELL'])test(side+' target milestones once, no HOLD or WAIT alert',()=>{
 const previous=plan(side),sign=side==='BUY'?1:-1;
 const bar=(ts,points)=>({ts,open:50000,close:50000+sign*points,high:sign===1?50000+points:50010,low:sign===1?49990:50000-points});
 const rows=[bar(start,110)];
 const p={...previous,managementClosed:close},decision={action:'WAIT',reason:'HOLD',plan:p};
 const base={decision,previous,rows,settings,nowMs:close+1000};
 const events=activeTargetEvents629(base);
 assert.deepEqual(events.map(e=>classify629Event(e.message)),['TARGET_1']);
 assert.match(events[0].message,/Original .* candle close:/);
 assert.equal(activeTargetEvents629({...base,previous:p}).length,0);
 assert.equal(activeTargetEvents629({...base,decision:{...decision,reason:'WAIT DATA — GAP'}}).length,0);
 assert.equal(activeTargetEvents629({...base,rows:[]}).length,0);
 const quiet=close+span,unchanged={action:'WAIT',reason:'HOLD',plan:{...p,managementClosed:quiet}};
 assert.equal(activeTargetEvents629({...base,previous:p,rows:[...rows,bar(close,115)],decision:unchanged,nowMs:quiet+1000}).length,0);
 assert.equal(reportParts({decision:unchanged,charts:[],delivery:{periodicDue:true,directionChanged:true}}).silent,true);
 assert.equal(classify629Event('POSITION HB | HOLD'),null);
 assert.equal(classify629Event('POSITION HS | HOLD'),null);
 const after=quiet+span,second={action:'WAIT',reason:'HOLD',plan:{...p,managementClosed:after}};
 const events2=activeTargetEvents629({...base,previous:unchanged.plan,rows:[...rows,bar(close,115),bar(quiet,205)],decision:second,nowMs:after+1000});
 assert.deepEqual(events2.map(e=>classify629Event(e.message)),['TARGET_2']);
 const last=after+span,final={action:'TARGET',completedPlan:second.plan,closed:last,price:previous.target};
 const events3=activeTargetEvents629({...base,previous:second.plan,rows:[...rows,bar(close,115),bar(quiet,205),bar(after,305)],decision:final,nowMs:last+1000});
 assert.deepEqual(events3.map(e=>classify629Event(e.message)),['TARGET_3']);
 const charts=[{market:'BTCUSD',pageNumber:1,caption:'629 BTCUSD | Image 1'}];
 const reports=eventReports629({market:'BTCUSD',events,charts,settings,nowMs:close+1000});
 assert.equal(reports.length,1);assert.equal(reports[0].messages.length,1);assert.equal(reports[0].charts.length,1);
 assert.equal(standaloneReports629({eventReports:reports},'BTCUSD',settings,close+1000).length,1);
 assert.equal(eventReports629({market:'BTCUSD',events:events3,charts,settings,nowMs:last+1000,primary:{frame:'5m',close:last}}).length,0);
 const exitReport=reportParts({market:'BTCUSD',decision:final,charts,events:events3,frame:'5m',nowMs:last});
 assert.equal(exitReport.messages.length,1);assert.equal(exitReport.charts.length,1);assert.match(exitReport.messages[0],/TARGET 3 REACHED/);
 const status=chartStatus629({frame:'5m',selected:true,decision,primary:{action:'WAIT'},settings,bar:rows[0],rows,span});
 assert.equal(status.signal,'HOLD');assert.equal(status.holdSide,side);
 assert.equal(displaySignal629(status).text,side==='BUY'?'HB HOLD':'HS HOLD');
 assert.deepEqual(displaySignal629(status).color,side==='BUY'?[0,128,0]:[255,0,0]);
});
test('multi-target candle, stop priority and no guessed historical hits',()=>{
 const p=plan('BUY'),b={ts:start,high:50350,low:49990};
 assert.deepEqual(targetLevels629(p).map(m=>m.n),[1,2,3]);
 const decision={action:'TARGET',completedPlan:p,closed:close};
 assert.deepEqual(targetMilestones629({plan:p,rows:[b],span,decision}).map(m=>m.n),[1,2,3]);
 assert.deepEqual(targetMilestones629({plan:p,rows:[{...b,low:49890}],span,decision:{action:'SL',closed:close}}),[]);
 assert.deepEqual(targetMilestones629({plan:p,rows:[{...b,ts:close}],span,decision}),[]);
 assert.deepEqual(targetLevels629({...p,risk:undefined}),[]);
});
test('terminal marker and target milestone preserve original side and exact candle',()=>{
 const p=plan('BUY'),bar={ts:start,open:50000,low:49950,high:50120,close:50080};
 const status=chartStatus629({frame:'5m',selected:true,decision:{action:'EXIT',completedPlan:p,closed:close,price:50080},primary:{action:'WAIT'},settings,bar,rows:[bar],span});
 assert.equal(status.terminalMarker.closeSide,'BUY');assert.equal(status.milestoneMarker.closedAt,close);assert.deepEqual(ENTRY_COLORS_629.EXIT,[105,105,105]);
 const labels=[];drawChartMarkers629({p:status,rows:[{ts:start-span,close:50000,high:50010,low:49990},bar],span,X:i=>50+i*30,Y:()=>100,rect:()=>{},label:(x,y,tag)=>labels.push(tag),top:10,plotHeight:200,plotWidth:300});
 for(const label of ['B','T1','EX','CB'])assert.ok(labels.includes(label),label);
});

for(const frame of ['1m','3m'])test(frame+' requires fresh full EMA200 alignment in both directions; ordinary crossover/retest silent',()=>{
 const step=frame==='1m'?60000:180000,end=Date.UTC(2026,11,25,14,0),rows=[{ts:end-step*2},{ts:end-step}];
 const indicators=[...fastAlignmentMa629,'EMA200C','EMA200H','EMA200L','VWAPC'];
 const make=sign=>Object.fromEntries([...fastAlignmentMa629.map((k,i)=>[k,{values:[i===0?100-sign:100+sign,100+sign]}]),['EMA200C',{values:[100,100]}],['EMA200H',{values:[101,101]}],['EMA200L',{values:[99,99]}],['VWAPC',{values:[98,98]}]]);
 for(const sign of [1,-1]){
  const o=make(sign),input={frame,rows,overlays:o,indicators,index:1,span:step,nowMs:end+1000};
  const alignment=fastAlignmentEvent629(input);
  assert.ok(alignment);
  assert.match(alignment.message,sign===1?/EMA200 ALIGNMENT LONG/:/EMA200 ALIGNMENT SHORT/);
  assert.equal(classify629Event(alignment.message),sign===1?'MA_CROSSOVER':'MA_CROSSUNDER');
  const noise=[{frame,close:end,message:'WMA12 CLOSE CROSSOVER ABOVE'},{frame,close:end,message:'WMA12H RETEST CONFIRMED LONG'}];
  assert.deepEqual(approved629Events([...noise,alignment],end+1000).map(x=>x.message),[alignment.message]);
  assert.equal(approved629Events(noise.map(x=>({...x,frame:'5m'})),end+1000).length,2);
  const reports=eventReports629({market:'BTCUSD',events:[...noise,alignment],charts:[{market:'BTCUSD',pageNumber:1,caption:'629 BTCUSD | Image 1'}],settings,nowMs:end+1000});
  assert.equal(reports.length,1);assert.equal(reports[0].messages.length,1);assert.equal(reports[0].charts.length,1);
  assert.equal(fastAlignmentEvent629({...input,overlays:{...o,[fastAlignmentMa629[0]]:{values:[100+sign,100+sign]}}}),null);
  assert.equal(fastAlignmentEvent629({...input,overlays:{...o,[fastAlignmentMa629[0]]:{values:[null,100+sign]}}}),null);
  assert.equal(fastAlignmentEvent629({...input,overlays:{...o,[fastAlignmentMa629[0]]:{values:[100-sign,100-sign]}}}),null);
  assert.equal(fastAlignmentEvent629({...input,indicators:indicators.filter(k=>k!=='EMA200C')}),null);
  assert.equal(fastAlignmentEvent629({...input,nowMs:end+300001}),null);
 }
});

test('EMA200 trend setter is identical for every displayed timeframe, not an entry gate',()=>{
 const indicators=[...fastAlignmentMa629,'EMA200C','EMA200H','EMA200L','VWAPC'];
 const make=sign=>Object.fromEntries([...fastAlignmentMa629.map(k=>[k,{values:[100+sign]}]),['EMA200C',{values:[100]}],['EMA200H',{values:[103]}],['EMA200L',{values:[97]}],['VWAPC',{values:[105]}]]);
 for(const frame of ['1m','3m','5m','15m','30m','1h','2h','4h','6h','1d']){
  for(const [sign,expected] of [[1,'LONG'],[-1,'SHORT'],[0,'MIXED']]){
   const overlays=make(sign);
   assert.equal(ema200Trend629({overlays,indicators}),expected,frame);
  }
 }
 assert.equal(ema200Trend629({overlays:{...make(1),WMA12H:{values:[null]}},indicators}),'WAIT DATA');
});
