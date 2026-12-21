export const INFRASTRUCTURE = Object.freeze({
  account: "ASSTRADES",
  cloudflareAccountId: "0be91e3375cc677d3efbb96d8f97d4a5",
  workerName: "delta-monitor-background",
  d1Database: "delta-monitor-db",
  d1Id: "229b4a83-0449-4966-acb0-151f47cd6483",
  d1Binding: "DB",
  githubRepo: "asstrades-ship-it/delta-btc-monitor",
  workerUrl: "https://delta-monitor-background.asstrades.workers.dev",
  appUrl: "https://asstrades-ship-it.github.io/delta-btc-monitor/",
  telegramHandle: "@asstradesbot",
  deltaIndiaApiBase: "https://api.india.delta.exchange",
  forbiddenAccount: "SRI MATSYA TRADES"
});

export const EXECUTION_MODES = Object.freeze({
  CLOUD_ACTIVE: "CLOUD_ACTIVE",
  GITHUB_ACTIVE: "GITHUB_ACTIVE",
  STOP_ALL: "STOP_ALL"
});

export const DELIVERY_STATES = Object.freeze({
  PENDING: "PENDING",
  SENDING: "SENDING",
  SENT: "SENT",
  FAILED: "FAILED",
  UNCERTAIN: "UNCERTAIN"
});

export const LEGACY_ALERT_STATUSES = Object.freeze([
  "pending",
  "sent",
  "failed",
  "uncertain"
]);

export const MARKETS = Object.freeze([
  "BTCUSD",
  "ETHUSD",
  "SOLUSD",
  "XRPUSD",
  "XAUTUSD",
  "SLVONUSD",
  "OILUSD"
]);

export const DEFAULT_MARKET = "BTCUSD";
export const BACKGROUND_TIMEFRAMES = Object.freeze(["5m", "15m", "30m", "1h"]);
export const DEFAULT_BACKGROUND_TIMEFRAME = "15m";
export const CHART_TIMEFRAMES = Object.freeze([
  "1m", "3m", "5m", "15m", "30m", "1h", "2h", "3h", "4h", "6h", "D", "W", "M"
]);
export const BACKTEST_ENTRY_TIMEFRAMES = Object.freeze(["5m", "15m", "30m", "1h"]);
export const CALENDAR_PERIODS = Object.freeze(["D", "W", "M", "Y"]);

export const INDICATOR_COLORS = Object.freeze({
  WMA12: "#000000",
  WMA144: "#00FFFF",
  EMA21: "#00FF00",
  EMA50: "#008000",
  EMA200: "#FF00FF",
  DAILY_VWAP: "#6A6AFF",
  AVWAP15m: "Yellow",
  AVWAP1H: "Orange",
  AVWAP4H: "Purple",
  RSI14: "#334155",
  ADX14: "#0F766E",
  ATR14: "#B45309",
  VOLUME_MA20: "#64748B",
  ORB: "#1D4ED8"
});

export const DEFAULT_INDICATOR_TOGGLES = Object.freeze({
  WMA12: true,
  WMA144: true,
  EMA21: true,
  EMA50: true,
  EMA200: true,
  DAILY_VWAP: true,
  AVWAP15m: true,
  AVWAP1H: true,
  AVWAP4H: true,
  RSI14: true,
  ADX14: true,
  ATR14: true,
  VOLUME_MA20: true,
  ORB: true
});

export const STRATEGIES_26 = Object.freeze([
  { id: "S01", name: "WMA12 Pure Close Crossover", pure: true },
  { id: "S02", name: "EMA21 Pure Close Crossover", pure: true },
  { id: "S03", name: "WMA12 Support and Resistance", pure: true },
  { id: "S04", name: "EMA21 Support and Resistance", pure: true },
  { id: "S05", name: "WMA12 Breakout and Retest", pure: true },
  { id: "S06", name: "EMA21 Breakout and Retest", pure: true },
  { id: "S07", name: "Combined WMA12 + EMA21 MA Zone", pure: true },
  { id: "S08", name: "MA Zone Breakout / Breakdown", pure: true },
  { id: "S09", name: "MA Zone Retest", pure: true },
  { id: "S10", name: "Previous Candle High / Low Close Break", pure: true },
  { id: "S11", name: "Daily VWAP Crossover", pure: true },
  { id: "S12", name: "AVWAP 15m Crossover", pure: true },
  { id: "S13", name: "AVWAP 1H Crossover", pure: true },
  { id: "S14", name: "AVWAP 4H Crossover", pure: true },
  { id: "S15", name: "AVWAP 15m vs 1H Crossover", pure: true },
  { id: "S16", name: "AVWAP 15m vs 4H Crossover", pure: true },
  { id: "S17", name: "AVWAP 1H vs 4H Crossover", pure: true },
  { id: "S18", name: "Combined AVWAP Alignment", pure: true },
  { id: "S19", name: "WMA12 / WMA144 Crossover", pure: true },
  { id: "S20", name: "EMA50 / EMA200 Crossover", pure: true },
  { id: "S21", name: "ORB Breakout", pure: true },
  { id: "S22", name: "ORB Retest", pure: true },
  { id: "S23", name: "MA Zone + Previous Candle Break", pure: false },
  { id: "S24", name: "MA Zone + Retest + Previous Candle Break", pure: false },
  { id: "S25", name: "MA Zone + VWAP Confirmation", pure: false },
  { id: "S26", name: "All Combined Strategy", pure: false }
]);

export const SAFETY_LOCKS = Object.freeze({
  productionScanner: false,
  liveTelegram: false,
  autoOrders: false,
  executionMode: EXECUTION_MODES.STOP_ALL,
  liveStrategyDeliveryEnabled: false,
  backtestAllStrategiesEnabled: true,
  initialCapitalInr: 10000,
  riskPercent: 5,
  initialRiskBudgetInr: 500,
  defaultUsdInr: 85,
  allowedNetRr: Object.freeze([3, 5])
});

export function assertAccountIsolation(account) {
  if (!account || String(account).trim().toUpperCase() !== INFRASTRUCTURE.account) {
    throw new Error(`ACCOUNT_ISOLATION_DENIED: expected ${INFRASTRUCTURE.account}`);
  }
  if (String(account).toUpperCase().includes("MATSYA")) {
    throw new Error("ACCOUNT_ISOLATION_DENIED: SRI MATSYA TRADES access forbidden");
  }
}

export const DEFAULT_VOLUME_FILTER = Object.freeze({enabled:false,maType:"SMA20",multiplier:1});
export const VOLUME_MA_TYPES = Object.freeze(["SMA20","EMA20"]);
export const VOLUME_MULTIPLIERS = Object.freeze([1,1.5,2]);
