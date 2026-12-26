import test from 'node:test';
import assert from 'node:assert/strict';
import {deliverStandalone629} from '../src/github/standaloneDelivery629.mjs';
test('combined delivery preserves original claims across overlapping scans',async()=>{
 const now=1800000000000, market='BTCUSD', seen=new Set(), batches=[];
 const make=(frame,span,close=now)=>({frame,eventClose:close,eventKey:`${frame}:${close-span}:EVENTS`,action:'RETEST',actions:['RETEST'],silent:false,messages:['AUTOMATIC RESEARCH — NOT A LIVE SIGNAL\n629 BTCUSD\n'+frame+' RETEST'],charts:[{market,pageNumber:1,caption:'BTCUSD '+frame}]});
 const a=make('1m',60000),b=make('3m',180000);
 const args={snapshot:{market,tf:'5m'},prefs:{markets:[market],telegramText:true,charts:true},channels:{telegram:true},clock:()=>now,ledger:{claim:async e=>{if(seen.has(e.id))return false;seen.add(e.id);return true},finish:async()=>true},deliver:async ({monitor,ledger})=>{const e={id:'ASSTRADES-V10:BTCUSD:'+monitor.report.eventKey+':telegram',channel:'telegram'};assert.ok(await ledger.claim(e));batches.push(monitor.report);await ledger.finish(e,true);return {sent:true}}};
 await deliverStandalone629({...args,monitor:{eventReports:[a,b]}});
 assert.equal(batches.length,1);assert.equal(batches[0].charts.length,1);assert.match(batches[0].messages[0],/1m RETEST/);assert.match(batches[0].messages[0],/3m RETEST/);
 await deliverStandalone629({...args,monitor:{eventReports:[b,a]}});assert.equal(batches.length,1);
});
