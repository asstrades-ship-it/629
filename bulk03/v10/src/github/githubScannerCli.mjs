import {acquireSharedRunLock} from "../execution/sharedRunLock.mjs";
import {autoHandoff} from "../execution/autoHandoff.mjs";
import {scannerDelivery} from "../execution/scannerDelivery.mjs";
import {claimResearchEvent} from './persistentLedger.mjs';
import {recordResearchEvents,handoffAllowed} from './researchLedger.mjs';
import { INFRASTRUCTURE, MARKETS, BACKGROUND_TIMEFRAMES, STRATEGIES_26 } from '../core/constants.mjs';
import { validateCandles, RESOLUTION_MS } from '../core/dataValidator.mjs';
import { computeIndicatorBundle, stepRetestState } from '../engine/indicators.mjs';
import { evaluateStrategySignal } from '../engine/strategies26.mjs';
import { buildEventIdentity } from '../execution/executionGuard.mjs';

export async function executeGitHubScannerGuard({env=process.env,fetchFn=fetch,nowMs=Date.now()}={}) {
  const stopped=reason=>({ok:true,scanned:false,mode:"STOP_ALL",reason,liveTelegramDispatched:false});
  if(env.REQUESTED_MODE!=='GITHUB_ACTIVE'||env.DRY_RUN!=='false'||env.INDEPENDENT_RESEARCH!=='true'||env.ACCOUNT_ISOLATION_ID!=='ASSTRADES') return stopped('DRY_RUN_OR_DISABLED');
  if(env.TELEGRAM_LIVE!=='false'||env.AUTO_ORDERS!=='false') return stopped('SAFETY_LOCK');
  const select=(key,allowed,fallback)=>{const a=env[key]?env[key].split(',').map(x=>x.trim()):fallback;if(!a.length||a.some(x=>!allowed.includes(x)))throw Error('INVALID_'+key);return [...new Set(a)];};
  try {
    const markets=select('SCAN_MARKETS',MARKETS,['BTCUSD','ETHUSD']), tfs=select('SCAN_TIMEFRAMES',BACKGROUND_TIMEFRAMES,['15m']), strategies=select('SCAN_STRATEGIES',STRATEGIES_26.map(x=>x.id),['S01']);
    const events=new Map(), results=[];
    for(const market of markets) for(const tf of tfs){
      try {
        const span=RESOLUTION_MS[tf], end=Math.floor(nowMs/span)*span;
        const url=new URL('/v2/history/candles',INFRASTRUCTURE.deltaIndiaApiBase);
        for(const [k,v] of Object.entries({symbol:market,resolution:tf,start:(end-260*span)/1000,end:end/1000}))url.searchParams.set(k,String(v));
        const response=await fetchFn(url.toString(),{signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw Error('UPSTREAM_HTTP_'+response.status);
        const body=await response.json(); if(!Array.isArray(body.result))throw Error('INVALID_RESPONSE');
        const rows=body.result.map(c=>({...c,ts:Number(c.time)*(Number(c.time)<1e12?1000:1)})).sort((a,b)=>a.ts-b.ts).filter(c=>c.ts<end);
        const data=validateCandles(rows,{timeframe:tf,nowMs});
        if(!data.ok)throw Error(data.reason); if(data.candles.length<200)throw Error('INSUFFICIENT_WARMUP');
        const candles=data.candles,i=candles.length-1,bundle=computeIndicatorBundle(candles);
        for(const strategy of strategies){let retestState=null;
          if(['S05','S06','S24'].includes(strategy))for(let j=1;j<=i;j++){const level=strategy==='S05'?bundle.wma12[j]:strategy==='S06'?bundle.ema21[j]:Math.max(bundle.wma12[j],bundle.ema21[j]);if(Number.isFinite(level))retestState=stepRetestState(retestState,candles[j],level,retestState?.direction);}
          const sig=evaluateStrategySignal(strategy,{i,candles,...bundle,orb:bundle.orbByIndex[i],retestState});
          if(['BUY','SELL'].includes(sig.action)){const eventId=buildEventIdentity({market,strategy,timeframe:tf,eventType:sig.action,candleTs:candles[i].ts});events.set(eventId,{eventId,market,tf,strategy,candleTs:candles[i].ts,signal:sig});}
        } results.push({market,tf,ok:true});
      }catch(e){results.push({market,tf,ok:false,reason:e.message});}
    }
    return {ok:results.every(r=>r.ok),scanned:results.some(r=>r.ok),account:'ASSTRADES',researchOnly:true,results,events:[...events.values()],liveTelegramDispatched:false};
  }catch(e){return {...stopped(e.message),ok:false};}
}
if(process.argv[1]?.endsWith('githubScannerCli.mjs')){
  (async()=>{
    let releaseShared; try {
    if(process.env.AUTO_HANDOFF==='true'){const gate=await autoHandoff('GITHUB',process.env);if(!gate.allowed){console.log(JSON.stringify(gate));return;}}else if(!handoffAllowed(process.env)){console.log(JSON.stringify({scanned:false,reason:'MANUAL_HANDOFF_REQUIRED'}));return;}
    if(process.env.AUTO_HANDOFF==='true'){releaseShared=await acquireSharedRunLock(process.env);if(!releaseShared){console.log(JSON.stringify({scanned:false,reason:"SHARED_BUSY"}));return;}}
    const r=await executeGitHubScannerGuard();
    if(r.events){r.newEvents=[]; if(process.env.PERSISTENT_RESEARCH_LEDGER==='true'){for(const e of r.events)if(await claimResearchEvent(e,{token:process.env.RESEARCH_LEDGER_TOKEN,repository:process.env.GITHUB_REPOSITORY,branch:process.env.RESEARCH_LEDGER_BRANCH}))r.newEvents.push(e);}else if(process.env.GITHUB_ACTIONS==='true'){throw Error('PERSISTENT_LEDGER_REQUIRED');}else r.newEvents=await recordResearchEvents(process.env.RESEARCH_LEDGER_DIR||'.research-ledger',r.events);}
    if(r.newEvents) for(const e of r.newEvents)e.delivery=await scannerDelivery(e,process.env);
    console.log(JSON.stringify(r,null,2));if(!r.ok)process.exitCode=1;
  } finally {if(releaseShared) await releaseShared();}
  })().catch(e=>{console.error(e.message);process.exitCode=1;});
}
