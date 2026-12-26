import test from 'node:test';
import assert from 'node:assert/strict';
import {reportParts} from '../src/github/reportPlan.mjs';
import {eventReports629} from '../src/github/eventReports629.mjs';
test('legacy WAIT and HOLD never generate primary reports; fresh research remains separate',()=>{
 const nowMs=1800000000000, charts=[{market:'BTCUSD',pageNumber:1,caption:'Image 1'}], events=[{frame:'5m',close:nowMs,message:'WMA12 CLOSE CROSSOVER ABOVE'}];
 for(const action of ['WAIT','HOLD'])for(const textEnabled of [true,false]){
  const report=reportParts({decision:{action},charts,events,frame:'5m',nowMs,textEnabled,delivery:{directionChanged:true,periodicDue:true,statusClose:nowMs}});
  assert.deepEqual(report,{messages:[],charts:[],fallback:'',silent:true});
 }
 const research=eventReports629({market:'BTCUSD',events,charts,nowMs,settings:{signalTf:'5m',charts:true,telegramText:true}});
 assert.equal(research.length,1); assert.equal(research[0].charts.length,1); assert.ok(research[0].messages[0].includes(events[0].message));
});
