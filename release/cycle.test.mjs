import test from 'node:test';
import assert from 'node:assert/strict';
import {advance629} from './cycle629.mjs';
const at=1800057600000;
const def=(tf,prices,stamp=at)=>{const span=tf==='5m'?300000:900000;return {tf,atr:5/1.5,closedAt:stamp,close:prices.at(-1),candles:prices.map((close,i)=>({ts:stamp-span*(prices.length-i),open:close,high:close+1,low:close-1,close,volume:1})),overlays:{WMA12C:{values:prices.map(()=>100),color:'#000000'},EMA21C:{values:prices.map(()=>110),color:'#00aa00'}}}};
const authorize=(p,side)=>Object.assign(p,{signal:side,entryAuthorized:true,signalFresh:true,signalScope:'ENTRY',signalMarker:{side,authorized:true,fresh:true,completed:true,closedAt:p.closedAt}});
const plan=side=>({action:side,plan:{side,frame:'5m',closed:at,risk:5,entry:side==='BUY'?115:95,stop:side==='BUY'?110:100,target:side==='BUY'?130:80}});
const input=(side='BUY')=>{const price=side==='BUY'?115:95;return {panels:[authorize(def('5m',[105,price,price]),side),def('15m',[105,price])],decision:plan(side),market:'BTCUSD',at}};
for(const side of ['BUY','SELL']){
 const open=()=>advance629(input(side));
 const step=(prev,price,delta=300000)=>{
  const t=at+delta,prices=[115,115,115,115].map(()=>side==='BUY'?115:95);
  prices.push(price);
  return advance629({prior:JSON.parse(JSON.stringify(prev)),panels:[def('5m',prices,t),def('15m',[105,delta===900000?price:prices[0]],Math.floor(t/900000)*900000)],decision:{action:'WAIT'},market:'BTCUSD',at:t});
 };
 test(side+' independent state, restart and duplicate',()=>{
  const args=input(side),o=advance629(args);
  assert.equal(o.events[0].action,side);
  assert.notEqual(o.state.plan,args.decision.plan);
  assert.equal(advance629({...args,prior:o.state}).events.length,0);
  const hold=step(o.state,side==='BUY'?116:94);
  assert.equal(hold.state.plan.side,side);assert.equal(hold.events.length,0);
 });
 test(side+' once per target',()=>{
  let state=open().state;
  for(let n=1;n<=3;n++){
   const p=state.plan;
   const r=step(state,p.entry+(side==='BUY'?1:-1)*5*n,300000*n);
   assert.deepEqual(r.events.map(x=>x.action),[n===3?'TARGET':'T'+n]);
   state=r.state;
  }
  assert.equal(state.plan,null);
 });
 test(side+' stop clears zone only',()=>{
  const o=open();assert.equal(step(o.state,o.state.plan.stop).completed.action,'SL');
  assert.equal(o.state.plan.side,side);
 });
 test(side+' 15M exit',()=>{
  const o=open(),p=o.state.plan;
  const q=def('15m',[p.entry,p.entry],at+900000);
  q.overlays.WMA12C.values=side==='BUY'?[114,116]:[96,94];
  const r=advance629({prior:o.state,market:'BTCUSD',at:at+900000,panels:[def('5m',[p.entry,p.entry,p.entry],at+900000),q],decision:{action:'WAIT'}});
  assert.equal(r.completed.action,'EXIT');
 });
}
for(const side of ['BUY','SELL']){
 const make=()=>{
  const a=input(side),p=a.decision.plan;
  p.closed-=300000;p.entry+=side==='BUY'?-1:1;p.rr=3;
  a.decision.action='WAIT';a.decision.reason='HOLD';
  Object.assign(a.panels[0],{signal:'HOLD',holdSide:side,signalFresh:false,entryAuthorized:false});
  Object.assign(a.panels[0].signalMarker,{fresh:false,closedAt:p.closed,price:p.entry});
  return a;
 };
 test(side+' confirmed during active HOLD',()=>{
  const a=make(),before=JSON.stringify(a),z=advance629(a);
  assert.equal(z.state.plan.closed,at);assert.equal(z.state.plan.entry,a.panels[1].close);
  assert.notEqual(z.state.plan.entry,a.decision.plan.entry);assert.equal(JSON.stringify(a),before);
 });
 test(side+' opposite HOLD, absent plan, bad marker, missing ATR, stale close blocked',()=>{
  for(const fn of [a=>{let d=make();d.panels=input(side==='BUY'?'SELL':'BUY').panels;Object.assign(a.panels[0],{candles:d.panels[0].candles,close:d.panels[0].close});a.panels[1]=d.panels[1]},a=>delete a.decision.plan,a=>a.panels[0].signalMarker.authorized=false,a=>a.panels[1].atr=null,a=>a.panels[1].closedAt-=900000,a=>a.decision.reason='WAIT_DATA']){
   const a=make();fn(a);assert.equal(advance629(a).events.length,0);
  }
 });
}
