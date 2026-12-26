import test from 'node:test';
import assert from 'node:assert/strict';
import {reportParts} from '../src/github/reportPlan.mjs';
for(const action of ['BUY','SELL']) test(action+' automatic text excludes later scan context',()=>{
 const closed=1800000000000;
 const report=reportParts({market:'BTCUSD',frame:'5m',nowMs:closed+120000,decision:{action,plan:{side:action,frame:'5m',closed,entry:49335,stop:49230,target:49649,reason:'WMA12'}},charts:[{pageNumber:1,caption:'629 BTCUSD'}],sharedDetails:'FUTURE_SCAN_MARKER',events:[{frame:'1m',close:closed+60000,message:'FUTURE_EVENT_MARKER'}]});
 const text=report.messages.join('\n');
 assert.match(text,/Entry: 49335.00/);assert.match(text,/Target: 49649.00/);assert.doesNotMatch(text,/FUTURE_/);assert.match(report.charts[0].caption,/not event-time snapshot/);
});
