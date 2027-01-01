import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {evaluateZone629,buildOption8Preview629,zoneState629} from '../src/github/option8Zone629.mjs';
import {workerChartPng} from '../src/github/workerChartPng.mjs';
const at=1800057600000;
const def=(tf,prices,stamp=at)=>{const span=tf==='5m'?300000:900000;return {tf,closedAt:stamp,close:prices.at(-1),candles:prices.map((close,i)=>({ts:stamp-span*(prices.length-i),open:close,high:close+1,low:close-1,close,volume:1})),overlays:{WMA12C:{values:prices.map(()=>100),color:'#000000'},EMA21C:{values:prices.map(()=>110),color:'#00aa00'}}}};
const authorize=(p,side)=>Object.assign(p,{signal:side,entryAuthorized:true,signalFresh:true,signalScope:'ENTRY',signalMarker:{side,authorized:true,fresh:true,completed:true,closedAt:p.closedAt}});
const plan=side=>({action:side,plan:{side,frame:'5m',closed:at,risk:5,entry:side==='BUY'?115:95,stop:side==='BUY'?110:100,target:side==='BUY'?130:80}});
const input=(side='BUY')=>{const price=side==='BUY'?115:95;return {panels:[authorize(def('5m',[105,price,price]),side),def('15m',[105,price])],decision:plan(side),market:'BTCUSD',at}};
test('inclusive zone boundaries and missing MAs',()=>{assert.equal(zoneState629(100,100,110),'INSIDE');assert.equal(zoneState629(110,100,110),'INSIDE');assert.equal(zoneState629(105,NaN,110),'WAIT DATA');});
for(const side of ['BUY','SELL'])test('fresh aligned '+side+' requires earlier observed 5m and fresh 15m with WMA approval',()=>{const r=evaluateZone629(input(side));assert.equal(r.kind,'CONFIRMED');assert.equal(r.side,side);assert.equal(r.entryAuthorized,true);assert.equal(r.autoOrders,false);});
test('early five-minute event is info and never authorizes even with WMA',()=>{const t=at-600000;const p=def('5m',[105,115],t);const r=evaluateZone629({panels:[p,def('15m',[105,105],at-900000)],at:t,market:'BTCUSD'});assert.equal(r.kind,'EARLY');assert.equal(r.entryAuthorized,false);});
test('no approval, wrong/opposing decision, chart-only and stale approval never authorize',()=>{for(const transform of [i=>{delete i.decision},i=>i.decision=plan('SELL'),i=>i.panels[0].signalScope='CHART_ONLY',i=>i.panels[0].signalMarker.completed=false,i=>i.decision.plan.closed-=300000,i=>i.panels[0].signalFresh=false]){const i=input();transform(i);assert.equal(evaluateZone629(i).entryAuthorized,false);}});
test('incomplete bars, stale 15m, gap, wrong time, missing overlays fail closed',()=>{for(const transform of [i=>i.panels[0].candles.at(-1).closed=false,i=>i.panels[1].candles.at(-1).complete=false,i=>i.panels[1].closedAt-=900000,i=>i.panels[1].candles.at(-1).close=116,i=>i.panels[0].candles[0].ts-=300000,i=>i.at+=1,i=>delete i.panels[0].overlays.EMA21C]){const i=input();transform(i);assert.equal(evaluateZone629(i).entryAuthorized,false);}});
test('no fresh 15m, inside 5m, unobserved 5m cross or opposite 5m blocks confirmation',()=>{for(const p of [def('15m',[115,115]),def('5m',[115,105]),def('5m',[115,115]),def('5m',[105,95])]){const i=input();i.panels[p.tf==='5m'?0:1]=p.tf==='5m'?authorize(p,'BUY'):p;assert.equal(evaluateZone629(i).confirmed,false);}});
test('duplicate close is silent, same time one text and image',()=>{const i=input(),monitor={decision:i.decision,report:{silent:false,messages:['ORIGINAL'],charts:[{pageNumber:1,market:'BTCUSD',compact:true,panels:i.panels}]}};let r=buildOption8Preview629({...i,monitor});assert.deepEqual(r.previewCount,{text:1,image:1});assert.equal(r.originalReport,monitor.report);assert.match(r.text,/BUY CONFIRMED/);r=buildOption8Preview629({...i,monitor,lastZoneClose:at});assert.deepEqual(r.previewCount,{text:0,image:0});});
for(const action of ['SL','TARGET','EXIT','HOLD'])test('existing management '+action+' not gated by zone',()=>{const i=input(),decision={action,completedPlan:action==='HOLD'?undefined:i.decision.plan,plan:action==='HOLD'?i.decision.plan:undefined},monitor={decision,report:{silent:false,messages:[action],charts:[{pageNumber:1,panels:[def('5m',[105,105]),def('15m',[105,105])]}]}};const c=buildOption8Preview629({...i,monitor});assert.equal(c.zone.entryAuthorized,false);assert.equal(c.wma,action);assert.deepEqual(c.previewCount,{text:1,image:1});assert.deepEqual(c.originalReport.messages,[action]);});
test('missing higher timeframe is advisory, not an entry veto',()=>{const i=input();i.panels.push({tf:'4h',missing:true});assert.equal(evaluateZone629(i).confirmed,true);});
test('actual PNG shading is opt-in and visible in the pixels',async()=>{const panel=def('5m',[105,105,105]);const raw=png=>inflateSync(png.subarray(41,41+png.readUInt32BE(33)));const c={compact:true,pageNumber:1,panels:[panel]};const old=Buffer.from(await workerChartPng(c));const newPng=Buffer.from(await workerChartPng({...c,zonePreview:true}));assert.notDeepEqual(old,newPng);assert.equal(old.readUInt32BE(16),newPng.readUInt32BE(16));const data=raw(newPng),count=[255,224,145];let hits=0;for(let i=0;i+2<data.length;i++)if(data[i]===count[0]&&data[i+1]===count[1]&&data[i+2]===count[2])hits++;assert.ok(hits>1000,'zone shading visible');});
import {band629} from '../src/github/workerChartPng.mjs';
test('inside overrides either direction including both edges',()=>{
 for(const [w,e] of [[100,110],[110,100]]){
 for(const c of [100,105,110])assert.deepEqual(band629(c,w,e),[255,224,145]);
 for(const c of [95,115])assert.deepEqual(band629(c,w,e),c>110?[132,229,169]:[255,150,150]);
 }
 assert.equal(band629(null,110,100),null);
 assert.equal(band629(95,100,100)[0],255);
});
test('default ON and OFF only change shading',async()=>{
 const i=input(),monitor={decision:i.decision,report:{silent:false,messages:['WMA'],charts:[{pageNumber:1,market:'BTCUSD',compact:true,panels:i.panels}]}};
 const on=buildOption8Preview629({...i,monitor}),off=buildOption8Preview629({...i,monitor,maZoneShading:false});
 assert.equal(on.chart.maZoneShading,true);
 assert.equal(off.chart.maZoneShading,false);
 assert.notDeepEqual(await workerChartPng(on.chart),await workerChartPng(off.chart));
 on.chart.maZoneShading=false;
 assert.deepEqual(on,off);
});
