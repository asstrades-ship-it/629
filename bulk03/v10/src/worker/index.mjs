import {normalizeVolumeFilter,evaluateVolumeFilter} from "../engine/volumeFilter.mjs";
import {acquireSharedRunLock} from "../execution/sharedRunLock.mjs";
import {autoHandoff} from "../execution/autoHandoff.mjs";
import {scannerDelivery} from "../execution/scannerDelivery.mjs";
import {claimResearchEvent} from "../github/persistentLedger.mjs";
import {
  INFRASTRUCTURE,
  EXECUTION_MODES,
  MARKETS,
  BACKGROUND_TIMEFRAMES,
  CHART_TIMEFRAMES,
  STRATEGIES_26,
  INDICATOR_COLORS,
  DEFAULT_INDICATOR_TOGGLES,
  SAFETY_LOCKS
} from "../core/constants.mjs";
import { validateCandles, RESOLUTION_MS } from "../core/dataValidator.mjs";
import { computeIndicatorBundle, stepRetestState } from "../engine/indicators.mjs";
import { evaluateStrategySignal } from "../engine/strategies26.mjs";
import { buildEventIdentity } from "../execution/executionGuard.mjs";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "https://asstrades-ship-it.github.io",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Settings-Token"
    }
  });
}

function isAuthorized(request, env) {
  const token = env?.SETTINGS_TOKEN;
  if (!token) return false;
  const headerToken = request.headers.get("X-Settings-Token") || "";
  const authHeader = request.headers.get("Authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  return headerToken === token || bearer === token;
}

export async function fetchDeltaIndiaCandles(symbol = "BTCUSD", resolution = "15m", limit = 260, fetchFn = fetch) {
  const sym = String(symbol).toUpperCase();
  if (!MARKETS.includes(sym)) return { ok: false, state: "WAIT DATA", reason: `UNSUPPORTED_MARKET:${sym}`, candles: [] };
  const url = `${INFRASTRUCTURE.deltaIndiaApiBase}/v2/history/candles?symbol=${encodeURIComponent(sym)}&resolution=${encodeURIComponent(resolution)}&limit=${Number(limit)}`;
  let resp; try { resp = await fetchFn(url, { headers: { Accept: "application/json", "User-Agent": "ASSTRADES-Worker/3.0" } }); } catch { return {ok:false,reason:"UPSTREAM_NETWORK_ERROR",candles:[]}; }
  if (!resp || !resp.ok) return { ok: false, state: "WAIT DATA", reason: `UPSTREAM_HTTP_${resp ? resp.status : "NO_RESPONSE"}`, candles: [] };
  const json = await resp.json().catch(()=>null);
  const rawList = Array.isArray(json?.result) ? json.result : [];
  const mapped = rawList.map((row) => ({
    ts: Number(row.time) * (Number(row.time) < 1e12 ? 1000 : 1),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    close: Number(row.close),
    volume: Number(row.volume)
  })).sort((a, b) => a.ts - b.ts);
  return validateCandles(mapped, { timeframe: resolution, allowSynthetic: false });
}

export async function handleWorkerRequest(request, env = {}, ctx = null, fetchFn = fetch) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: jsonResponse({}).headers });

  if (url.pathname === "/health" || url.pathname === "/api/health") {
    return jsonResponse({
      status: "ok",
      account: INFRASTRUCTURE.account,
      cloudflareAccountId: INFRASTRUCTURE.cloudflareAccountId,
      worker: INFRASTRUCTURE.workerName,
      d1Database: INFRASTRUCTURE.d1Database,
      d1Id: INFRASTRUCTURE.d1Id,
      safetyLocks: SAFETY_LOCKS,
      markets: MARKETS,
      backgroundTimeframes: BACKGROUND_TIMEFRAMES,
      chartTimeframes: CHART_TIMEFRAMES,
      indicatorColors: INDICATOR_COLORS,
      strategiesCount: STRATEGIES_26.length
    });
  }

  if (url.pathname === "/api/config") {
    return jsonResponse({
      account: INFRASTRUCTURE.account,
      defaultMarket: "BTCUSD",
      defaultBackgroundTimeframe: "15m",
      markets: MARKETS,
      backgroundTimeframes: BACKGROUND_TIMEFRAMES,
      chartTimeframes: CHART_TIMEFRAMES,
      strategies: STRATEGIES_26,
      indicatorColors: INDICATOR_COLORS,
      indicatorToggles: DEFAULT_INDICATOR_TOGGLES,
      volumeFilter: normalizeVolumeFilter(),
      safetyLocks: SAFETY_LOCKS
    });
  }

  if (url.pathname === "/api/candles") {
    const market = url.searchParams.get("market") || url.searchParams.get("symbol") || "BTCUSD";
    const tf = url.searchParams.get("tf") || url.searchParams.get("resolution") || "15m";
    const limit = Number(url.searchParams.get("limit") || 260);
    if (!RESOLUTION_MS[tf] || !Number.isInteger(limit) || limit < 1 || limit > 1000) return jsonResponse({error:"INVALID_CANDLE_QUERY"},400);
    const res = await fetchDeltaIndiaCandles(market, tf, limit, fetchFn);
    if (!res.ok) return jsonResponse({ state: "WAIT DATA", reason: res.reason, candles: [] }, 503);
    return jsonResponse({ state: "OK", market, tf, candles: res.candles });
  }

  if (url.pathname === "/api/settings") {
    if (!isAuthorized(request, env)) return jsonResponse({ error: "UNAUTHORIZED_SETTINGS_ACCESS" }, 401);
    if (!env.DB) return jsonResponse({error:"DB_UNAVAILABLE"},503);
    try {
      const current = await readSettings(env.DB);
      if (request.method === "GET") return jsonResponse({...current,volumeFilter:normalizeVolumeFilter(current.volumeFilter)});
      if (request.method === "POST") {
        const body = await request.json();
        const mode = body.executionMode ?? current.executionMode;
        if (!Object.values(EXECUTION_MODES).includes(mode)) return jsonResponse({error:"INVALID_MODE"},400);
        const next = {...current, executionMode:mode, scannerEnabled:mode !== "STOP_ALL" && (body.scannerEnabled ?? current.scannerEnabled) === true};
        for (const [key,allowed] of [["markets",MARKETS],["timeframes",BACKGROUND_TIMEFRAMES],["strategies",STRATEGIES_26.map(x=>x.id)]]) {
          if (body[key] !== undefined) { if (!Array.isArray(body[key]) || body[key].some(x=>!allowed.includes(x))) return jsonResponse({error:"INVALID_"+key},400); next[key]=[...new Set(body[key])]; }
        }
        try { next.volumeFilter=normalizeVolumeFilter(body.volumeFilter === undefined ? current.volumeFilter : body.volumeFilter); } catch { return jsonResponse({error:"INVALID_VOLUME_SETTINGS"},400); }
        const r = await env.DB.prepare("UPDATE bulk03_control SET settings_json=? WHERE id=1 AND holder IS NULL AND settings_json=?").bind(JSON.stringify(next),JSON.stringify(current)).run();
        if (!r.meta?.changes) return jsonResponse({error:"BUSY_OR_CONCURRENT_UPDATE"},409);
        return jsonResponse({...next,saved:true});
      }
    } catch { return jsonResponse({error:"SETTINGS_READ_WRITE_FAILED"},503); }
  }
  if (url.pathname === "/api/github-scan" && request.method === "POST") {
    if (!isAuthorized(request,env)) return jsonResponse({error:"UNAUTHORIZED"},401);
    return jsonResponse(await runScanner("GITHUB",env,fetchFn));
  }

  if (url.pathname === "/api/alerts") {
    if (!isAuthorized(request, env)) return jsonResponse({ error: "UNAUTHORIZED_ALERTS_ACCESS" }, 401);
    if (env.DB && typeof env.DB.prepare === "function") {
      const rows = await env.DB.prepare(
        "SELECT event_id, market, tf, candle_time, message, 'research' AS status, created_at, NULL AS sent_at FROM bulk03_research_alerts ORDER BY created_at DESC LIMIT 50"
      ).all();
      return jsonResponse({ alerts: rows?.results || [] });
    }
    return jsonResponse({ alerts: [] });
  }

  return jsonResponse({ error: "NOT_FOUND", path: url.pathname }, 404);
}

const defaults = {account:"ASSTRADES",executionMode:"STOP_ALL",scannerEnabled:false,liveTelegram:false,autoOrders:false,capitalInr:10000,riskPercent:5,usdInr:85,netRr:3,compounding:false,indicatorToggles:DEFAULT_INDICATOR_TOGGLES,markets:["BTCUSD","ETHUSD"],timeframes:["15m"],strategies:["S01"],volumeFilter:normalizeVolumeFilter()};
async function readSettings(db) {
  await db.prepare("INSERT OR IGNORE INTO bulk03_control(id,settings_json) VALUES(1,?)").bind(JSON.stringify(defaults)).run();
  const row=await db.prepare("SELECT settings_json FROM bulk03_control WHERE id=1").first();
  const settings=JSON.parse(row.settings_json);
  if(settings.account!=="ASSTRADES" || settings.liveTelegram!==false || settings.autoOrders!==false) throw Error("ISOLATION_LOCK");
  return settings;
}
export async function runScanner(runner,env,fetchFn=fetch) {
  if (!env.DB || String(env.TELEGRAM_LIVE).toLowerCase()==="true" || String(env.AUTO_ORDERS).toLowerCase()==="true") return {executed:false,reason:"SAFETY_LOCK"};
  const db=env.DB; let holder, releaseShared;
  try {
    const settings=await readSettings(db);
    const volumeCfg=normalizeVolumeFilter(settings.volumeFilter);
    if (!settings.scannerEnabled || settings.executionMode!==runner+"_ACTIVE") return {executed:false,reason:"MODE_DENIED"};
    if(env.AUTO_HANDOFF==="true"){if(runner!=="CLOUD")return {executed:false,reason:"DIRECT_GITHUB_ONLY"};const gate=await autoHandoff(runner,env,fetchFn);if(!gate.allowed)return {executed:false,reason:gate.reason};releaseShared=await acquireSharedRunLock(env,fetchFn);if(!releaseShared)return {executed:false,reason:"SHARED_BUSY"};}
    const token=crypto.randomUUID();
    const claim=await db.prepare("UPDATE bulk03_control SET holder=? WHERE id=1 AND holder IS NULL AND settings_json=?").bind(token,JSON.stringify(settings)).run();
    if (!claim.meta?.changes) return {executed:false,reason:"BUSY"};
    holder=token; const results=[];
    for (const market of settings.markets) for (const tf of settings.timeframes) {
      const res=await fetchDeltaIndiaCandles(market,tf,260,fetchFn);
      if(!res.ok){results.push({market,tf,reason:res.reason});continue;}
      const candles=res.candles, i=candles.length-1, bundle=computeIndicatorBundle(candles);
      for(const strategy of settings.strategies){
        let retestState=null;
        if (["S05","S06","S24"].includes(strategy)) for(let j=1;j<=i;j++){const level=strategy==="S05"?bundle.wma12[j]:strategy==="S06"?bundle.ema21[j]:Math.max(bundle.wma12[j],bundle.ema21[j]); if(Number.isFinite(level)) retestState=stepRetestState(retestState,candles[j],level,retestState?.direction);}
        const sig=evaluateStrategySignal(strategy,{i,candles,...bundle,orb:bundle.orbByIndex[i],retestState});
        if(!["BUY","SELL"].includes(sig.action)) continue;
        const volumeCheck=checkScannerVolume(candles,bundle,i,volumeCfg);
        if(!volumeCheck.pass){results.push({market,tf,strategy,reason:volumeCheck.state});continue;}
        const eventId=buildEventIdentity({market,strategy,timeframe:tf,eventType:sig.action,candleTs:candles[i].ts});
        if(env.PERSISTENT_RESEARCH_LEDGER === "true") {
          const claimed=await claimResearchEvent({eventId},{token:env.RESEARCH_LEDGER_TOKEN,repository:env.RESEARCH_LEDGER_REPOSITORY,branch:env.RESEARCH_LEDGER_BRANCH,fetchFn});
          if(!claimed){results.push({eventId,inserted:false,reason:"SHARED_DUPLICATE"});continue;}
        }
        const r=await db.prepare("INSERT OR IGNORE INTO bulk03_research_alerts(event_id,market,tf,candle_time,message,created_at) VALUES(?,?,?,?,?,?)").bind(eventId,market,tf,candles[i].ts,JSON.stringify({strategy,...sig}),new Date().toISOString()).run();
        const delivery=await scannerDelivery({eventId,market,tf,strategy,signal:sig},env,fetchFn);
        results.push({eventId,inserted:!!r.meta?.changes,delivery});
      }
    }
    return {executed:true,results,liveTelegramDispatched:false};
  } catch {return {executed:false,reason:"SCAN_FAILED"};}
  finally {try {if(holder) await db.prepare("UPDATE bulk03_control SET holder=NULL WHERE id=1 AND holder=?").bind(holder).run();} finally {if(releaseShared) await releaseShared();}}
}
export async function runScheduledCloudCron(event,env={},fetchFn=fetch){return runScanner("CLOUD",env,fetchFn);}

export default {
  async fetch(request, env, ctx) { return handleWorkerRequest(request, env, ctx, fetch); },
  async scheduled(event, env, ctx) {
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(runScheduledCloudCron(event, env, fetch));
      return;
    }
    return runScheduledCloudCron(event, env, fetch);
  }
};

export function checkScannerVolume(candles,bundle,i,cfg={}) { return evaluateVolumeFilter({...normalizeVolumeFilter(cfg),volume:candles[i]?.volume,volSma20:bundle.volSma20?.[i-1],volEma20:bundle.volEma20?.[i-1]}); }
