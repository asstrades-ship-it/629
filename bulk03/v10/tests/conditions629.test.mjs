import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {entryDefaults,entryChecks,primaryEntry} from '../src/engine/smartMaTargets.mjs';
import {monitorSettings} from '../src/github/telegramMonitor.mjs';
const source=readFileSync('src/worker/production-entry.mjs','utf8');
const worker=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {entryChecks,primaryEntry,monitorSettings,reportPlan,progress629,telegramMonitor};').toString('base64'));
const closed=Date.UTC(2026,1,1,12);
const bars=(span,dir=1)=>Array.from({length:300},(_,i)=>{
 const close=90000+dir*i*10;
 return {ts:closed-(300-i)*span,open:close,close,high:close+2,low:close-2,volume:100};
});
for(const key of Object.keys(entryDefaults))test('independent control '+key,()=>{
 const off=Object.fromEntries(Object.keys(entryDefaults).map(k=>[k,false]));
 for(const api of [{entryChecks,monitorSettings},worker]){
  const settings=api.monitorSettings(JSON.stringify({...off,[key]:true}));
  assert.equal(api.monitorSettings(JSON.stringify(settings))[key],true);
  assert.equal(api.monitorSettings()[key],entryDefaults[key]);
  assert.throws(()=>api.monitorSettings(JSON.stringify({[key]:1})));
  const input={closed,histories:{},bar:{close:91000,volume:100},side:'BUY',rr:3,b:{}};
  assert.equal(api.entryChecks({...input,settings:off}).blocked,null);
  if(key.endsWith('Entry'))continue;
  const missing=api.entryChecks({...input,settings});
  assert.equal(missing.checks[key],'WAIT DATA');
  assert.equal(missing.blocked,'WAIT_DATA');
  const histories={'1m':bars(60000),'3m':bars(180000),'15m':bars(900000),'1h':bars(3600000),'1d':[{ts:Date.UTC(2026,0,31),high:90000,low:89000,close:89900}]};
  const b={rsi14:[65],adx14:[21],dailyVwap:[90000],avwap15m:[90500],avwap1h:[90200],avwap4h:[90100],volSma20:[90,100],orbByIndex:[{high:90500,low:89500}],atr14:[100]};
  const result=api.entryChecks({...input,histories,b,settings});
  assert.equal(result.checks[key],key==='obstacleFilter'?'WAIT DATA':'PASS');
 }
});
for(const dir of [1,-1]){
 const side=dir===1?'BUY':'SELL';
 test(side+' fresh channel, one retest, no repeat, stale, READY and trend cutoff',()=>{
  const history=bars(300000,0);
  const set=(index,delta,touch=false)=>{
   const c=history.at(index),price=90000+dir*delta;
   Object.assign(c,{open:price,close:price,low:touch&&dir>0?89999:price-2,high:touch&&dir<0?90001:price+2});
  };
  const histories={'5m':history,'15m':bars(900000,0),'1m':bars(60000,dir),'3m':bars(180000,dir)};
  const run=(settings={},extra={})=>{
   const input={histories,nowMs:closed,settings,...extra};
   const result=primaryEntry(input);
   assert.deepEqual(worker.primaryEntry(input),result);
   return result;
  };
  set(-1,20);
  assert.equal(run().action,side);
  assert.equal(run({breakoutEntry:false}).action,'WAIT');
  assert.equal(run({}, {nowMs:closed+300000}).action,'WAIT');
  histories['1m'].push({...histories['1m'].at(-1),ts:closed,close:0});
  assert.equal(run({}, {nowMs:closed+120000}).action,side);
  assert.equal(run({trend15m:true},{histories:{'5m':history}}).reason,'WAIT_MASTER_TREND_CONFIRMATION');
  assert.equal(run({trend1m:false,trend3m:false},{histories:{'5m':history,'15m':bars(900000,0)}}).action,side);
  set(-1,1);
  assert.equal(run().reason,dir>0?'WMA12_CLOSE_LONG':'WMA12_CLOSE_SHORT');
  assert.equal(run().action,side);
  assert.equal(run({breakoutEntry:false}).action,'WAIT');
  assert.equal(run({},{selected:{action:side,reason:'CLOSE_CROSSED_'+(dir>0?'ABOVE':'BELOW')+'_WMA12'}}).action,side);
  set(-2,20);set(-1,25);
  assert.equal(run().action,'WAIT');
  set(-1,25,true);
  assert.equal(run({breakoutEntry:false}).action,side);
  assert.equal(run({retestEntry:false}).action,'WAIT');
  set(-3,20);set(-2,22,true);
  assert.equal(run().action,'WAIT');
 });
 test(side+' tick safety, original levels, fee-adjusted ladder, stop precedence and exit',()=>{
  const rows=bars(300000,0),frame='5m';
  const run=(extra={})=>worker.reportPlan({rows,frame,nowMs:closed,signal:{action:side},atr:100,rr:3,...extra});
  assert.equal(run({atr:.01}).reason,'INVALID_STOP');
  const d=run(),previous=d.plan;
  assert.equal(previous.stop,90000-dir*150);
  const state=worker.progress629(d,null,rows,frame,'fixture');
  assert.deepEqual(state.targets.map(t=>t.rr),[1,2,3,5]);
  const net=price=>{
   const fill=Math.round(price*(1-dir*.0002)*2)/2;
   return dir*(fill-90000)-.00059*(fill+90000)-27;
  };
  for(const {rr,price} of state.targets){
   assert.equal(price*2%1,0);
   assert.ok(dir*(price-90000)/150>rr);
   assert.ok(net(price)/-net(previous.stop)>=rr&&net(price)/-net(previous.stop)<rr+.004);
  }
  const bar={...rows.at(-1),ts:closed};
  const tick=(signal={action:side})=>run({previous,signal,rows:[bar],nowMs:closed+300000});
  assert.deepEqual(tick().plan,previous);
  assert.equal(tick({action:dir>0?'SELL':'BUY'}).action,'EXIT');
  bar[dir>0?'high':'low']=previous.target;
  assert.equal(tick().action,'TARGET');
  bar[dir>0?'low':'high']=previous.stop;
  assert.equal(tick().action,'SL');
  assert.deepEqual(tick().completedPlan,previous);
 });
}
test('adverse inputs veto only their enabled gate, aligned levels report actual obstacles',()=>{
 const off=Object.fromEntries(Object.keys(entryDefaults).map(k=>[k,false]));
 const histories=Object.fromEntries(Object.entries({'1m':1,'3m':3,'5m':5,'15m':15,'30m':30,'1h':60,'2h':120,'4h':240,'6h':360,'1d':1440}).map(([tf,n])=>{
  const step=n*60000;
  return [tf,bars(step).map(c=>({...c,ts:c.ts-closed%step}))];
 }));
 const b={atr14:[100],dailyVwap:[94000],avwap15m:[94000],avwap1h:[95000],avwap4h:[96000],
  orbByIndex:[{high:93000,low:91000}],rsi14:[35],adx14:[15],volSma20:[300,200]};
 for(const api of [worker,{entryChecks}]){
  const run=(key,side='BUY',close=92890)=>api.entryChecks({settings:{...off,[key]:true},histories,closed,bar:{close,volume:10},side,rr:3,b});
  for(const key of Object.keys(off).filter(k=>!k.endsWith('Entry'))){
   const result=run(key,key.startsWith('trend')?'SELL':'BUY');
   assert.equal(result.checks[key],'FAIL',key);
   assert.ok(result.blocked);
   assert.deepEqual(Object.keys(result.checks).filter(k=>result.checks[k]!=='OFF'),[key]);
  }
  assert.equal(run('obstacleFilter','BUY',94000).blocked,null);
  assert.ok(run('obstacleFilter').obstacles.some(x=>/^5m WMA12C Resistance [\d.]+$/.test(x)));
 }
});
test('closed signal cursor survives JSON restart and suppresses duplicate BUY',()=>{
 const histories={'1m':bars(60000),'3m':bars(180000),'5m':bars(300000,0),'15m':bars(900000,0)};
 Object.assign(histories['5m'].at(-1),{close:90100,high:90101});
 const args={histories,nowMs:closed,tf:'5m',changes:[],settings:worker.monitorSettings(),automatic:true};
 const first=worker.telegramMonitor(args);
 assert.equal(first.decision.action,'BUY');
 const lastCloses=JSON.parse(JSON.stringify(first.fastCloses));
 assert.equal(lastCloses['5m'],closed);
 const second=worker.telegramMonitor({...args,lastCloses});
 assert.equal(second.decision.action,'WAIT');
 assert.equal(second.report.messages.length,0,JSON.stringify(second.report.messages));
});
test('disabled master trend bypasses trend classification while enabled master enforces it',()=>{
 const history=bars(300000,0),histories={'5m':history,'15m':bars(900000,0)};
 const set=(index,price)=>Object.assign(history.at(index),{open:price,close:price,high:price+2,low:price-2});
 set(-2,90000);set(-1,90025);
 const enabled=primaryEntry({histories,nowMs:closed,settings:{trend15m:true}});
 const disabled=primaryEntry({histories,nowMs:closed,settings:{trend15m:false}});
 assert.equal(enabled.action,'WAIT');
 assert.equal(disabled.action,'BUY');
});
test('signal-only plan tracks all target milestones without product sizing',()=>{
 const side='SELL',sign=-1;
 const rows=[{ts:closed-300000,close:90000,high:90001,low:89999}];
 const decision=worker.reportPlan({market:'ETHUSD',product:{ok:false},rows,frame:'5m',nowMs:closed,
  signal:{action:side},atr:100,rr:3,signalOnly:true});
 assert.equal(decision.action,side);
 assert.equal(decision.plan.signalOnly,true);
 const state=worker.progress629(decision,null,rows,'5m','WMA12 HIGH/LOW');
 assert.deepEqual(state.targets.map(t=>t.price),[89850,89700,89550,89250]);
 assert.ok(state.targets.every(t=>sign*(t.price-90000)>0));
});
import {reportPlan as modularPlan} from '../src/github/reportPlan.mjs';
for(const side of ['BUY','SELL'])for(const rr of [3,5])test(side+' net '+rr+' after GST, both commissions, funding and slipped tick fills',()=>{
 const d=side==='BUY'?1:-1;
 for(const entry of [60001,87500.5,90000,99999.5]){
  const args={frame:'5m',nowMs:closed,rows:[{ts:closed-300000,close:entry}],signal:{action:side},atr:100,rr};
  const decision=worker.reportPlan(args);
  assert.deepEqual(decision,modularPlan(args));
  const {target,stop}=decision.plan;
  const afterFees=p=>{
   const fill=Math.round(p*(1-d*.0002)*2)/2;
   const commission=(entry+fill)*.0005;
   return d*(fill-entry)-commission-commission*.18-entry*.0001*3;
  };
  const ratio=afterFees(target)/-afterFees(stop);
  assert.ok(ratio>=rr&&ratio<rr+.005);
  const prior=worker.progress629(decision,null,args.rows,'5m','test');
  prior.targets[0].price=entry+d*350;
  prior.targets[0].hit=true;
  const restored=worker.progress629({action:'WAIT',plan:decision.plan},prior,args.rows,'5m','test');
  assert.equal(restored.targets[0].price,prior.targets[0].price);
  assert.ok(restored.targets[0].hit);
 }
});


for(const side of ['BUY','SELL']){
 test('629 dedicated WMA exit safety '+side,()=>{
  const dir=side==='BUY'?1:-1;
  const rows=bars(300000,0);

  Object.assign(rows.at(-1),{
   open:90000,
   close:90000-dir*20,
   high:90025,
   low:89975
  });

  const previous={
   side,
   entry:90000,
   stop:90000-dir*150,
   target:90000+dir*450,
   frame:'5m',
   closed:closed-300000,
   rr:3,
   signalOnly:true
  };

  const args={
   rows,frame:'5m',nowMs:closed,
   previous,signal:{action:'WAIT'},
   atr:100,rr:3,signalOnly:true
  };

  for(const plan of [modularPlan,worker.reportPlan]){
   const exit=plan(args);

   assert.equal(exit.action,'EXIT');
   assert.equal(exit.reason,'WMA12_CLOSE_EXIT');
   assert.deepEqual(exit.completedPlan,previous);

   const mismatch=plan({
    ...args,
    frame:'15m',
    rows:bars(900000,0),
    signal:{action:side}
   });

   assert.equal(mismatch.action,'WAIT');
   assert.equal(mismatch.reason,'ACTIVE_TRADE_ORIGINAL_TIMEFRAME');
   assert.deepEqual(mismatch.plan,previous);

   const hit=rows.map(c=>({...c}));
   hit.at(-1)[dir>0?'low':'high']=previous.stop;
   hit.at(-1)[dir>0?'high':'low']=previous.target;

   assert.equal(plan({...args,rows:hit}).action,'SL');

   const hold=plan({
    ...args,
    rows:bars(300000,0)
   });

   assert.equal(hold.action,'WAIT');
   assert.deepEqual(hold.plan,{...previous,managementState:"NORMAL",managementClosed:closed});
  }
 });
}
