import test from 'node:test';
import assert from 'node:assert/strict';
import {executeGitHubScannerGuard as run} from '../src/github/githubScannerCli.mjs';
const env={REQUESTED_MODE:'GITHUB_ACTIVE',DRY_RUN:'false',INDEPENDENT_RESEARCH:'true',ACCOUNT_ISOLATION_ID:'ASSTRADES',TELEGRAM_LIVE:'false',AUTO_ORDERS:'false'};
const nowMs=1800000000000, span=900000;
test('independent scan uses only Delta, no Worker or D1',async()=>{let calls=0;const r=await run({env:{...env,SCAN_MARKETS:'BTCUSD,ETHUSD'},nowMs,fetchFn:async url=>{calls++;assert.equal(new URL(url).hostname,'api.india.delta.exchange');assert.ok(['BTCUSD','ETHUSD'].includes(new URL(url).searchParams.get('symbol')));return Response.json({result:Array.from({length:260},(_,i)=>({time:(nowMs-(260-i)*span)/1000,open:100,high:102,low:99,close:101,volume:10}))});}});assert.equal(calls,2);assert.equal(r.scanned,true,JSON.stringify(r));assert.equal(r.liveTelegramDispatched,false);});
test('wrong account and live delivery blocked before network',async()=>{for(const change of [{ACCOUNT_ISOLATION_ID:'SMT'},{TELEGRAM_LIVE:'true'},{AUTO_ORDERS:'true'}]){const r=await run({env:{...env,...change},fetchFn:()=>assert.fail('network')});assert.equal(r.scanned,false);}});
test('upstream failure explicit',async()=>{const r=await run({env,fetchFn:async()=>new Response('',{status:503})});assert.equal(r.ok,false);assert.equal(r.results[0].reason,'UPSTREAM_HTTP_503');});
