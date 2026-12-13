import test from "node:test";
import assert from "node:assert/strict";
import {
  INFRASTRUCTURE, STRATEGIES_26, INDICATOR_COLORS, MARKETS,
  BACKGROUND_TIMEFRAMES, CHART_TIMEFRAMES, SAFETY_LOCKS, assertAccountIsolation
} from "../src/core/constants.mjs";
import {
  getDailySessionStartMs, getAvwap1hAnchorMs, getAvwap4hAnchorMs,
  getCalendarPeriodRange, formatIstTimestamp
} from "../src/core/istTime.mjs";
import { validateCandles } from "../src/core/dataValidator.mjs";
import {
  evaluateMaZone, evaluateVwapAlignment, detectShortAnchorCrossovers5m,
  stepRetestState, computeIndicatorBundle
} from "../src/engine/indicators.mjs";
import { runBacktest } from "../src/engine/backtester.mjs";
import {
  buildEventIdentity, transitionDeliveryState, formatTelegramAlertMessage
} from "../src/execution/executionGuard.mjs";
import { handleWorkerRequest, runScheduledCloudCron } from "../src/worker/index.mjs";
import { executeGitHubScannerGuard } from "../src/github/githubScannerCli.mjs";

function makeSynthetic5mCandles(count = 280, startTs = Date.UTC(2026, 11, 12, 0, 0, 0)) {
  const step = 5 * 60 * 1000;
  const out = [];
  let price = 90000;
  for (let i = 0; i < count; i++) {
    const ts = startTs + i * step;
    const delta = Math.sin(i / 7) * 120 + (i % 5 === 0 ? 60 : -20);
    const open = Number(price.toFixed(2));
    const close = Number((price + delta).toFixed(2));
    const high = Number((Math.max(open, close) + 45).toFixed(2));
    const low = Number((Math.min(open, close) - 45).toFixed(2));
    out.push({ ts, open, high, low, close, volume: 10 + (i % 12) * 2.5 });
    price = close;
  }
  return out;
}

test("1. Infrastructure & ASSTRADES isolation", () => {
  assert.equal(INFRASTRUCTURE.account, "ASSTRADES");
  assert.equal(INFRASTRUCTURE.cloudflareAccountId, "0be91e3375cc677d3efbb96d8f97d4a5");
  assert.equal(INFRASTRUCTURE.workerName, "delta-monitor-background");
  assert.equal(INFRASTRUCTURE.d1Database, "delta-monitor-db");
  assert.equal(INFRASTRUCTURE.d1Id, "229b4a83-0449-4966-acb0-151f47cd6483");
  assert.equal(INFRASTRUCTURE.d1Binding, "DB");
  assert.equal(INFRASTRUCTURE.githubRepo, "asstrades-ship-it/delta-btc-monitor");
  assert.equal(INFRASTRUCTURE.workerUrl, "https://delta-monitor-background.asstrades.workers.dev");
  assert.equal(INFRASTRUCTURE.appUrl, "https://asstrades-ship-it.github.io/delta-btc-monitor/");
  assert.equal(INFRASTRUCTURE.telegramHandle, "@asstradesbot");
  assertAccountIsolation("ASSTRADES");
  assert.throws(() => assertAccountIsolation("SRI MATSYA TRADES"), /ACCOUNT_ISOLATION_DENIED/);
});

test("2 & 3. 26 strategies & indicator palette without EMA20/WMA200", () => {
  assert.equal(STRATEGIES_26.length, 26);
  assert.equal(STRATEGIES_26[0].name, "WMA12 Pure Close Crossover");
  assert.equal(STRATEGIES_26[12].name, "AVWAP 1H Crossover");
  assert.equal(STRATEGIES_26[13].name, "AVWAP 4H Crossover");
  assert.equal(STRATEGIES_26[25].name, "All Combined Strategy");
  assert.equal(INDICATOR_COLORS.WMA12, "#000000");
  assert.equal(INDICATOR_COLORS.WMA144, "#00FFFF");
  assert.equal(INDICATOR_COLORS.EMA21, "#00FF00");
  assert.equal(INDICATOR_COLORS.EMA50, "#008000");
  assert.equal(INDICATOR_COLORS.EMA200, "#FF00FF");
  assert.equal(INDICATOR_COLORS.DAILY_VWAP, "#6A6AFF");
  assert.equal(INDICATOR_COLORS.AVWAP15m, "Yellow");
  assert.equal(INDICATOR_COLORS.AVWAP1H, "Orange");
  assert.equal(INDICATOR_COLORS.AVWAP4H, "Purple");
  assert.equal("EMA20" in INDICATOR_COLORS, false);
  assert.equal("WMA200" in INDICATOR_COLORS, false);
});

test("4 & 5. MA Zone, retest, 05:30 IST VWAP/AVWAP anchors & reset suppression", () => {
  assert.equal(evaluateMaZone(105, 100, 98).state, "STRONG BULLISH");
  assert.equal(evaluateMaZone(95, 100, 98).state, "STRONG BEARISH");
  assert.equal(evaluateMaZone(99, 100, 98).state, "MIXED / WAIT");
  assert.equal(evaluateVwapAlignment(110, 105, 102, 100), "BULLISH");
  assert.equal(evaluateVwapAlignment(90, 95, 98, 100), "BEARISH");
  assert.equal(evaluateVwapAlignment(103, 105, 102, 100), "MIXED");

  assert.equal(stepRetestState(null, { ts: 1000, open: 99, high: 105, low: 98, close: 99.5 }, 100, "LONG").phase, "IDLE");
  const r2 = stepRetestState(null, { ts: 2000, open: 99, high: 102, low: 99, close: 101 }, 100, "LONG");
  assert.equal(r2.phase, "WAIT RETEST");
  const r3 = stepRetestState(r2, { ts: 3000, open: 101, high: 103, low: 100, close: 102 }, 100, "LONG");
  assert.equal(r3.confirmed, true);

  const sampleTs = Date.UTC(2026, 11, 13, 0, 15, 0);
  assert.equal(formatIstTimestamp(getDailySessionStartMs(sampleTs)), "2026-12-13 05:30:00 IST");
  assert.equal(formatIstTimestamp(getAvwap1hAnchorMs(sampleTs)), "2026-12-13 05:30:00 IST");
  assert.equal(formatIstTimestamp(getAvwap4hAnchorMs(sampleTs)), "2026-12-13 05:30:00 IST");

  const candles = makeSynthetic5mCandles(40, Date.UTC(2026, 11, 13, 0, 0, 0));
  const bundle = computeIndicatorBundle(candles);
  assert.ok(Array.isArray(detectShortAnchorCrossovers5m(candles, bundle.avwap15m, bundle.avwap1h, bundle.avwap4h)));
});

test("6. Backtester rules: ₹10,000, 5% risk, Net RR 1:3 & 1:5, D/W/M/Y, CSV", () => {
  const candles = makeSynthetic5mCandles(320, Date.UTC(2026, 11, 12, 0, 0, 0));
  for (const s of STRATEGIES_26) {
    const res = runBacktest({
      strategyId: s.id,
      market: "BTCUSD",
      timeframe: "15m",
      period: "D",
      periodOffset: 0,
      referenceMs: candles[candles.length - 1].ts,
      candles5m: candles,
      initialCapitalInr: 10000,
      riskPercent: 5,
      usdInr: 85,
      netRr: 3,
      compounding: false,
      warmupCandles: 10
    });
    assert.equal(res.initialCapitalInr, 10000);
    assert.equal(res.initialRiskBudgetInr, 500);
    assert.ok(res.csvHistory.startsWith("strategy_id,market,timeframe"));
  }
  const res5 = runBacktest({
    strategyId: "S01",
    referenceMs: candles[candles.length - 1].ts,
    candles5m: candles,
    netRr: 5,
    compounding: true,
    warmupCandles: 10
  });
  assert.equal(res5.netRr, 5);
  assert.throws(() => runBacktest({ strategyId: "S01", candles5m: candles, netRr: 2, warmupCandles: 10 }), /INVALID_NET_RR/);

  const ref = Date.UTC(2026, 11, 13, 1, 0, 0);
  assert.ok(getCalendarPeriodRange("D", ref, 0).startMs < ref);
  assert.ok(getCalendarPeriodRange("W", ref, -1).startMs < getCalendarPeriodRange("W", ref, 0).startMs);
  assert.ok(getCalendarPeriodRange("M", ref, 0).startMs < ref);
  assert.ok(getCalendarPeriodRange("Y", ref, 0).startMs < ref);
});

test("7, 8, 10, 12 & 13. Real data only, markets/TFs, fail-closed execution & safety locks", async () => {
  assert.deepEqual(MARKETS, ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "XAUTUSD", "SLVONUSD", "OILUSD"]);
  assert.deepEqual(BACKGROUND_TIMEFRAMES, ["5m", "15m", "30m", "1h"]);
  assert.equal(CHART_TIMEFRAMES.includes("4h"), true);
  assert.equal(SAFETY_LOCKS.productionScanner, false);
  assert.equal(SAFETY_LOCKS.liveTelegram, false);
  assert.equal(SAFETY_LOCKS.autoOrders, false);
  assert.equal(SAFETY_LOCKS.executionMode, "STOP_ALL");

  const synth = makeSynthetic5mCandles(10, Date.UTC(2026, 11, 12, 0, 0, 0));
  synth[0].synthetic = true;
  const bad = validateCandles(synth, { timeframe: "5m", nowMs: synth[9].ts + 300000, allowSynthetic: false });
  assert.equal(bad.state, "WAIT DATA");

  const ghUnreachable = await executeGitHubScannerGuard({
    env: { REQUESTED_MODE: "GITHUB_ACTIVE", WORKER_URL: "https://unreachable.example.invalid" },
    fetchFn: async () => { throw new Error("NETWORK_DOWN"); }
  });
  assert.equal(ghUnreachable.scanned, false);
  assert.equal(ghUnreachable.mode, "STOP_ALL");

  const unc = transitionDeliveryState("SENDING", "TIMEOUT_OR_AMBIGUOUS");
  assert.equal(unc.nextState, "UNCERTAIN");
  assert.equal(transitionDeliveryState("UNCERTAIN", "CLAIM").allowed, false);
  assert.equal(buildEventIdentity({ market: "BTCUSD", strategy: "S11", timeframe: "15m", eventType: "CROSS_UP", candleTs: 1765500000000 }), "BTCUSD|S11|15m|CROSS_UP|1765500000000");

  const msg = formatTelegramAlertMessage({
    market: "BTCUSD", timeframe: "15m", strategy: "S11",
    candleCloseTs: Date.UTC(2026, 11, 13, 0, 0, 0),
    price: 92000, trend: "BULLISH", maZone: "STRONG BULLISH", vwapAlignment: "BULLISH",
    supportResistance: "AT LEVEL", breakoutRetest: "RETEST OK", prevCandleBreak: "UNAVAILABLE",
    action: "BUY", reason: "CROSSED_ABOVE_DAILY_VWAP", confirmation: "VERIFIED", invalidation: "CLOSE_BELOW_VWAP",
    entry: 92010, sl: 91500, quantity: 10, risk: "₹500", targets: "1:3 @ 93540"
  });
  assert.ok(msg.includes("Support/Resistance: AT LEVEL"));
  assert.ok(msg.includes("Previous Candle Break: UNAVAILABLE"));

  const healthResp = await handleWorkerRequest(new Request("https://delta-monitor-background.asstrades.workers.dev/api/health"), {});
  assert.equal(healthResp.status, 200);
  const cronRes = await runScheduledCloudCron({ cron: "2-59/5 * * * *" }, {});
  assert.equal(cronRes.executed, false);
});
