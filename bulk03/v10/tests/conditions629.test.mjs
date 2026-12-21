import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {entryDefaults,entryChecks,primaryEntry} from '../src/engine/smartMaTargets.mjs';
import {monitorSettings} from '../src/github/telegramMonitor.mjs';
const source=readFileSync('src/worker/production-entry.mjs','utf8');
const worker=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {entryChecks,primaryEntry,monitorSettings};').toString('base64'));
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
