// src/github/waitReason.mjs
var labels = {
  WAIT_DATA: "DATA UNAVAILABLE",
  NO_SIGNAL: "NO FRESH ENTRY SIGNAL",
  WAIT_MASTER_TREND_CONFIRMATION: "15M MASTER TREND CONFIRMATION",
  MASTER_TREND_LONG_ONLY: "15M LONG ONLY",
  MASTER_TREND_SHORT_ONLY: "15M SHORT ONLY",
  WAIT_ENABLED_TIMEFRAME_CONFIRMATION: "TIMEFRAME CONFIRMATION",
  LOW_VOLUME: "LOW VOLUME",
  INVALID_STOP: "INVALID STOP LEVEL",
  INVALID_PRODUCT_DATA: "INVALID PRODUCT DATA",
  ACTIVE_TRADE_ORIGINAL_TIMEFRAME: "ACTIVE CYCLE ORIGINAL TIMEFRAME",
  WAIT_FOR_EXIT: "WAIT FOR EXIT",
  WAIT_FOR_RETEST: "WAIT FOR RETEST"
};
var filters = {
  trend1m: "1M CONFIRMATION",
  trend3m: "3M CONFIRMATION",
  trend15m: "15M MASTER TREND",
  trend1h: "1H CONFIRMATION",
  volumeFilter: "VOLUME",
  adxFilter: "ADX",
  vwapFilter: "VWAP",
  rsiFilter: "RSI",
  avwapFilter: "AVWAP",
  cprFilter: "CPR",
  orbFilter: "ORB",
  obstacleFilter: "OBSTACLE"
};
function waitReason(decision, settings = {}) {
  if (decision?.action !== "WAIT") return null;
  const reason = decision.reason ?? "NO_SIGNAL";
  if (decision.plan) {
    if (reason === "WAIT_FOR_EXIT" || decision.plan.managementState === "EXIT_WARNING")
      return "WAIT FOR EXIT";
    if (reason === "HOLD" || reason === "RECOVERY" || reason === "STRONG_LONG" || reason === "STRONG_SHORT")
      return null;
  }
  const failed = Object.entries(decision.checks ?? {}).filter(
    ([key, value]) => Object.hasOwn(filters, key) && settings[key] === true && ["FAIL", "WAIT DATA"].includes(value)
  ).map(
    ([key, value]) => filters[key] + (value === "WAIT DATA" ? " DATA UNAVAILABLE" : "")
  );
  if (failed.length) return failed.join(" / ");
  const reasonFilters = {
    WAIT_MASTER_TREND_CONFIRMATION: "trend15m",
    MASTER_TREND_LONG_ONLY: "trend15m",
    MASTER_TREND_SHORT_ONLY: "trend15m",
    LOW_VOLUME: "volumeFilter"
  };
  if (Object.hasOwn(reasonFilters, reason) && settings[reasonFilters[reason]] === false)
    return "NO FRESH ENTRY SIGNAL";
  if (reason === "WAIT_ENABLED_TIMEFRAME_CONFIRMATION" && !["trend1m", "trend3m", "trend15m", "trend1h"].some((k) => settings[k] === true))
    return "NO FRESH ENTRY SIGNAL";
  return labels[reason] ?? String(reason).replaceAll("_", " ");
}

// src/core/dataValidator.mjs
var RESOLUTION_MS = Object.freeze({
  "1m": 60 * 1e3,
  "3m": 3 * 60 * 1e3,
  "5m": 5 * 60 * 1e3,
  "15m": 15 * 60 * 1e3,
  "30m": 30 * 60 * 1e3,
  "1h": 60 * 60 * 1e3,
  "2h": 2 * 60 * 60 * 1e3,
  "3h": 3 * 60 * 60 * 1e3,
  "4h": 4 * 60 * 60 * 1e3,
  "6h": 6 * 60 * 60 * 1e3,
  "1d": 24 * 60 * 60 * 1e3,
  "D": 24 * 60 * 60 * 1e3,
  "1w": 7 * 24 * 60 * 60 * 1e3,
  "W": 7 * 24 * 60 * 60 * 1e3,
  "1M": 30 * 24 * 60 * 60 * 1e3,
  "M": 30 * 24 * 60 * 60 * 1e3
});
function validateCandles(candles, {
  timeframe = "5m",
  nowMs = Date.now(),
  maxStaleMs = null,
  requireClosed = true,
  allowSynthetic = false
} = {}) {
  const tfMs = RESOLUTION_MS[timeframe];
  if (!tfMs) return { ok: false, state: "WAIT DATA", reason: `UNSUPPORTED_TIMEFRAME:${timeframe}`, candles: [] };
  if (!Array.isArray(candles) || candles.length === 0) return { ok: false, state: "WAIT DATA", reason: "EMPTY_CANDLES", candles: [] };
  const seenTs = /* @__PURE__ */ new Set();
  const normalized = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!c || typeof c !== "object") return { ok: false, state: "WAIT DATA", reason: `MALFORMED_CANDLE_AT_${i}`, candles: [] };
    if (!allowSynthetic && (c.synthetic === true || c.mock === true || c.random === true || c.source === "synthetic" || c.source === "mock")) {
      return { ok: false, state: "WAIT DATA", reason: "SYNTHETIC_OR_MOCK_REJECTED_IN_PROD", candles: [] };
    }
    const ts = Number(c.ts ?? c.time ?? c.timestamp);
    const open = Number(c.open);
    const high = Number(c.high);
    const low = Number(c.low);
    const close = Number(c.close);
    const volume = Number(c.volume);
    if (!Number.isFinite(ts) || ts <= 0) return { ok: false, state: "WAIT DATA", reason: `INVALID_TIMESTAMP_AT_${i}`, candles: [] };
    if (![open, high, low, close, volume].every(Number.isFinite) || open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0) {
      return { ok: false, state: "WAIT DATA", reason: `MALFORMED_OHLCV_AT_${i}`, candles: [] };
    }
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      return { ok: false, state: "WAIT DATA", reason: `INVALID_OHLC_BOUNDS_AT_${i}`, candles: [] };
    }
    if (ts % tfMs !== 0) return { ok: false, state: "WAIT DATA", reason: `MISALIGNED_TIMESTAMP_AT_${i}`, candles: [] };
    if (requireClosed && ts + tfMs > nowMs) return { ok: false, state: "WAIT DATA", reason: `UNCLOSED_OR_FUTURE_CANDLE_AT_${i}`, candles: [] };
    if (seenTs.has(ts)) return { ok: false, state: "WAIT DATA", reason: `DUPLICATE_CANDLE_TS_${ts}`, candles: [] };
    seenTs.add(ts);
    if (i > 0) {
      const prevTs = normalized[i - 1].ts;
      if (ts < prevTs) return { ok: false, state: "WAIT DATA", reason: `UNSORTED_CANDLES_AT_${i}`, candles: [] };
      if (ts - prevTs !== tfMs) return { ok: false, state: "WAIT DATA", reason: `MISSING_GAP_CANDLE_BETWEEN_${prevTs}_AND_${ts}`, candles: [] };
    }
    normalized.push({ ts, open, high, low, close, volume });
  }
  const lastCandle = normalized[normalized.length - 1];
  const staleThreshold = maxStaleMs ?? tfMs * 3;
  if (nowMs - (lastCandle.ts + tfMs) > staleThreshold) {
    return { ok: false, state: "WAIT DATA", reason: "STALE_CANDLE_FEED", candles: [] };
  }
  return { ok: true, state: "OK", reason: "VERIFIED", candles: normalized };
}

// src/core/istTime.mjs
var IST_OFFSET_MS = 5.5 * 60 * 60 * 1e3;
var DAY_MS = 24 * 60 * 60 * 1e3;
var SESSION_START_MINUTES_IST = 5 * 60 + 30;
function toIstDate(epochMs) {
  return new Date(Number(epochMs) + IST_OFFSET_MS);
}
function formatIstTimestamp(epochMs) {
  const d = toIstDate(epochMs);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} IST`;
}
function getDailySessionStartMs(epochMs) {
  return Math.floor(Number(epochMs) / DAY_MS) * DAY_MS;
}
function getAvwap15mAnchorMs(epochMs) {
  const fifteenMinMs = 15 * 60 * 1e3;
  return Math.floor(Number(epochMs) / fifteenMinMs) * fifteenMinMs;
}
function getAvwap1hAnchorMs(epochMs) {
  return Math.floor(Number(epochMs) / 36e5) * 36e5;
}
function getAvwap4hAnchorMs(epochMs) {
  return Math.floor(Number(epochMs) / 144e5) * 144e5;
}
function getCalendarPeriodRange(period, epochMs, offsetPeriods = 0) {
  const p = String(period).toUpperCase();
  const offset = Number(offsetPeriods) || 0;
  const d = toIstDate(epochMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day3 = d.getUTCDate();
  if (p === "D") {
    const start = getDailySessionStartMs(epochMs) + offset * DAY_MS;
    return { period: "D", startMs: start, endMs: start + DAY_MS };
  }
  if (p === "W") {
    const istMidnight = Date.UTC(y, m, day3);
    const dow = new Date(istMidnight).getUTCDay();
    const daysSinceMonday = dow === 0 ? 6 : dow - 1;
    let weekStart = istMidnight - daysSinceMonday * DAY_MS - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1e3;
    if (epochMs < weekStart) weekStart -= 7 * DAY_MS;
    weekStart += offset * 7 * DAY_MS;
    return { period: "W", startMs: weekStart, endMs: weekStart + 7 * DAY_MS };
  }
  if (p === "M") {
    let monthIdx = m;
    const firstOfMonthSessionStart = Date.UTC(y, monthIdx, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1e3;
    if (epochMs < firstOfMonthSessionStart) monthIdx -= 1;
    monthIdx += offset;
    const startMs = Date.UTC(y, monthIdx, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1e3;
    const endMs = Date.UTC(y, monthIdx + 1, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1e3;
    return { period: "M", startMs, endMs };
  }
  if (p === "Y") {
    let yearVal = y;
    const jan1SessionStart = Date.UTC(yearVal, 0, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1e3;
    if (epochMs < jan1SessionStart) yearVal -= 1;
    yearVal += offset;
    const startMs = Date.UTC(yearVal, 0, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1e3;
    const endMs = Date.UTC(yearVal + 1, 0, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1e3;
    return { period: "Y", startMs, endMs };
  }
  throw new Error(`UNSUPPORTED_CALENDAR_PERIOD: ${period}`);
}

// src/github/approvedEvents629.mjs
function classify629Event(message) {
  if (typeof message !== "string") return null;
  message = message.toUpperCase();
  if (/^EMA200 ALIGNMENT LONG\b/.test(message)) return "MA_CROSSOVER";
  if (/^EMA200 ALIGNMENT SHORT\b/.test(message)) return "MA_CROSSUNDER";
  if (/^RETEST_(BUY|SELL)\b/.test(message) || /^(?:VWAP|VWAPC|WMA(?:12|144)[HCL]|EMA21C|EMA(?:50|200)[HCL]) RETEST CONFIRMED (LONG|SHORT)\b/.test(message))
    return "RETEST";
  if (/^TARGET ([123]) REACHED\b/.test(message)) return "TARGET_" + message.match(/^TARGET ([123])/)[1];
  if (/^(WAIT|HOLD|RECOVERY|HISTORICAL|MISSED)\b/.test(message))
    return null;
  if (/^WMA12 CLOSE CROSSOVER (ABOVE|UP|BUY)\b/.test(message) || /^VWAP CROSSOVER ABOVE\b/.test(message) || /^[A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+)+ CROSSED ABOVE\b/.test(message))
    return "MA_CROSSOVER";
  if (/^WMA12 CLOSE CROSSOVER (BELOW|DOWN|SELL)\b/.test(message) || /^VWAP CROSSOVER BELOW\b/.test(message) || /^[A-Z0-9]+(?:\s*\/\s*[A-Z0-9]+)+ CROSSED BELOW\b/.test(message))
    return "MA_CROSSUNDER";
  return null;
}
function approved629Events(events, nowMs) {
  if (!Number.isFinite(nowMs)) return [];
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const event of events ?? []) {
    const action = classify629Event(event.message);
    const span = RESOLUTION_MS[event.frame];
    if (["1m", "3m"].includes(event.frame) && !/^EMA200 ALIGNMENT (LONG|SHORT)\b/i.test(event.message ?? "") && !/^TARGET_[123]$/.test(action ?? "")) continue;
    if (!action || !span || !Number.isSafeInteger(event.close) || event.close % span !== 0 || event.close > nowMs || nowMs - event.close > 6e5)
      continue;
    const eventKey = [
      event.frame,
      event.close - span,
      action
    ].join(":");
    const identity = eventKey + ":" + event.message;
    if (seen.has(identity)) continue;
    seen.add(identity);
    result.push({ ...event, action, eventKey });
  }
  return result.sort((a, b) => a.close - b.close);
}
function targetLevels629(plan) {
  const sign = plan?.side === "BUY" ? 1 : plan?.side === "SELL" ? -1 : 0;
  const { entry, risk, target } = plan ?? {};
  if (!sign || ![entry, risk, target].every(Number.isFinite) || risk <= 0 || entry <= 0 || target <= 0 || sign * (target - entry) <= 0) return [];
  const tolerance = Math.max(1e-8, Math.abs(target) * 1e-12);
  return [1, 2, 3].flatMap((n) => {
    const price = entry + sign * risk * n;
    return price > 0 && sign * (price - target) <= tolerance ? [{ n, price, final: Math.abs(price - target) <= tolerance }] : [];
  });
}
function targetMilestones629({ plan, rows = [], span, decision }) {
  if (!Number.isSafeInteger(span) || span <= 0 || !Number.isSafeInteger(plan?.closed) || !Number.isFinite(plan?.stop)) return [];
  const start = rows.findIndex((c) => c.ts === plan.closed);
  if (start < 0) return [];
  const sign = plan.side === "BUY" ? 1 : -1, levels = targetLevels629(plan);
  if (!levels.length) return [];
  const hit = /* @__PURE__ */ new Set(), out = [];
  const terminal = ["SL", "EXIT", "TARGET"].includes(decision?.action) ? decision.closed : null;
  for (let i = start; i < rows.length; i++) {
    const c = rows[i], at = c.ts + span;
    if (c.ts !== plan.closed + (i - start) * span || ![c.high, c.low].every(Number.isFinite) || c.high < c.low) return [];
    if (Number.isFinite(terminal) && at > terminal) break;
    if ((sign > 0 ? c.low <= plan.stop : c.high >= plan.stop) || at === terminal && decision.action === "SL") break;
    for (const level of levels) {
      if (hit.has(level.n) || !(sign > 0 ? c.high >= level.price : c.low <= level.price)) continue;
      if (level.final && !(at === terminal && decision.action === "TARGET")) continue;
      hit.add(level.n);
      out.push({ ...level, closedAt: at });
    }
    if (at === terminal) break;
  }
  return out;
}
function activeTargetEvents629({ decision, previous, rows, settings, nowMs }) {
  const plan = decision?.completedPlan ?? decision?.plan, span = RESOLUTION_MS[plan?.frame];
  if (!plan || !previous || plan.market !== previous.market || plan.side !== previous.side || plan.closed !== previous.closed || !span || /^WAIT.DATA/.test(decision.reason ?? "")) return [];
  const close = Math.floor(nowMs / span) * span;
  const cursor = previous.managementClosed ?? previous.closed;
  return targetMilestones629({ plan, rows, span, decision }).filter((m) => m.closedAt === close && m.closedAt > cursor).map((m) => ({
    frame: plan.frame,
    close: m.closedAt,
    message: "TARGET " + m.n + " REACHED | " + plan.side + " | NOT A NEW ENTRY\nOriginal " + plan.side + " candle close: " + formatIstTimestamp(plan.closed) + "\nEntry: " + plan.entry.toFixed(2) + " | T" + m.n + ": " + m.price.toFixed(2) + " | SL: " + plan.stop.toFixed(2) + " | Final target: " + plan.target.toFixed(2)
  }));
}
var fastAlignmentMa629 = Object.freeze(["WMA12H", "WMA12C", "WMA12L", "WMA144H", "WMA144C", "WMA144L", "EMA21C", "EMA50H", "EMA50C", "EMA50L"]);
function ema200Trend629({ overlays, indicators = [...fastAlignmentMa629, "EMA200C"], index = -1, length } = {}) {
  const keys3 = fastAlignmentMa629.filter((k) => indicators.includes(k));
  if (!keys3.length || !indicators.includes("EMA200C")) return "WAIT DATA";
  const series = (k) => overlays?.[k]?.values;
  const ref = series("EMA200C"), ma = keys3.map(series);
  if (!ref?.length || ma.some((a) => !a?.length || a.length !== ref.length) || Number.isSafeInteger(length) && ref.length !== length) return "WAIT DATA";
  const base = ref.at(index), values = ma.map((a) => a.at(index));
  if (!Number.isFinite(base) || !values.every(Number.isFinite)) return "WAIT DATA";
  return values.every((v) => v > base) ? "LONG" : values.every((v) => v < base) ? "SHORT" : "MIXED";
}
function fastAlignmentEvent629({ frame, rows, overlays, indicators, index, span, nowMs }) {
  if (!["1m", "3m"].includes(frame) || !Number.isSafeInteger(index) || index < 1 || rows?.length <= index || span !== RESOLUTION_MS[frame]) return null;
  const keys3 = fastAlignmentMa629.filter((k) => indicators?.includes(k));
  if (!keys3.length || !indicators?.includes("EMA200C")) return null;
  const current = rows[index], prior = rows[index - 1], close = current.ts + span;
  if (current.ts !== prior.ts + span || close > nowMs || nowMs - close > 3e5) return null;
  const side = (i) => ema200Trend629({ overlays, indicators, index: i, length: rows.length });
  const prev = side(index - 1), next = side(index);
  if (prev === "WAIT DATA" || !["LONG", "SHORT"].includes(next) || next === prev) return null;
  return { frame, close, message: "EMA200 ALIGNMENT " + next + " | " + keys3.length + "/" + keys3.length + " selected MAs " + (next === "LONG" ? "ABOVE" : "BELOW") + " EMA200 CLOSE " + overlays.EMA200C.values[index].toFixed(2) + " | NOT A NEW ENTRY" };
}

// src/github/chartStatus629.mjs
var ENTRY_COLORS_629 = { BUY: [0, 0, 255], SELL: [255, 0, 0], WAIT: [255, 215, 0], MIXED: [126, 34, 206], HOLD: [0, 128, 0], SL: [255, 0, 0], EXIT: [234, 88, 12], RUNNING: [0, 128, 0], TARGET: [0, 128, 0], T1: [0, 128, 0], T2: [0, 128, 0], T3: [0, 128, 0] };
var fmt = (x) => Number.isFinite(x) ? x.toFixed(2) : "-";
var entryType = (side, reason) => side === "BUY" ? reason === "WMA12_HIGH_BREAKOUT" ? "STRONG LONG" : "LONG" : reason === "WMA12_LOW_BREAKDOWN" ? "STRONG SHORT" : "SHORT";
function chartEntryReason629(side, reason) {
  if (side === "BUY") {
    if (reason === "CONFIRMED_RETEST_NO_FRESH_CROSSOVER")
      return "WMA12 HIGH BUY RETEST CONFIRMED";
    if (reason === "WMA12_HIGH_BREAKOUT")
      return "WMA12 HIGH BUY BREAKOUT";
    if (reason === "WMA12_CLOSE_LONG")
      return "WMA12 CLOSE BUY CROSSOVER";
  }
  if (side === "SELL") {
    if (reason === "CONFIRMED_RETEST_NO_FRESH_CROSSOVER")
      return "WMA12 LOW SELL RETEST CONFIRMED";
    if (reason === "WMA12_LOW_BREAKDOWN")
      return "WMA12 LOW SELL BREAKDOWN";
    if (reason === "WMA12_CLOSE_SHORT")
      return "WMA12 CLOSE SELL CROSSUNDER";
  }
  return null;
}
function chartStatus629({ frame, selected, decision, primary, settings, bar, rows = [], span, lastClose = 0, eligible = true }) {
  const at = bar.ts + span;
  const actual = selected ? decision : primary;
  let signal = actual?.action ?? "WAIT";
  if (!selected && (!eligible || !["BUY", "SELL"].includes(signal))) signal = "WAIT";
  const plan = selected ? decision?.completedPlan ?? decision?.plan : ["BUY", "SELL"].includes(signal) ? primary?.plan : null;
  if (selected && signal === "WAIT" && decision?.plan && decision.reason !== "WAIT_DATA" && !String(decision.reason).startsWith("WAIT DATA")) signal = "HOLD";
  const type = plan?.entryType?.replaceAll("_", " ") ?? (plan ? entryType(plan.side, plan.reason) : null);
  let reason = null;
  if (signal === "WAIT") {
    if (!eligible) reason = "ENTRY OR FRAME DISABLED";
    else if (primary?.reason === "NO_PRIMARY_ENTRY" && (!selected || ["NO_SIGNAL", "NO_PRIMARY_ENTRY"].includes(decision?.reason))) reason = "NO FRESH ENTRY SIGNAL";
    else if (selected && decision?.reason === "NO_SIGNAL" && ["BUY", "SELL"].includes(primary?.action)) reason = "NO NEW AUTHORIZED ENTRY";
    else if (String(actual?.reason).startsWith("WAIT DATA")) reason = actual.reason;
    else reason = waitReason(actual, settings) ?? "NO FRESH ENTRY SIGNAL";
  }
  if (signal === "HOLD" && decision?.plan?.managementState === "EXIT_WARNING") reason = "WAIT FOR EXIT";
  const marker = plan && ["BUY", "SELL"].includes(plan.side) && Number.isFinite(plan.entry) && Number.isSafeInteger(plan.closed) ? { side: plan.side, price: plan.entry, closedAt: plan.closed, fresh: plan.closed > lastClose, authorized: selected, completed: true } : null;
  const holdSide = signal === "HOLD" ? plan?.side : null;
  const terminal = selected && ["SL", "TARGET", "EXIT"].includes(signal) && Number.isSafeInteger(decision.closed) ? { side: signal, closeSide: plan?.side, price: decision.price, closedAt: decision.closed, fresh: decision.closed > lastClose } : null;
  const statusText = [selected ? "ENTRY FRAME" : "CHART ONLY", type, reason ?? (signal === "HOLD" ? "ACTIVE CYCLE" : null)].filter(Boolean).join(" / ");
  const terminalAction = ["SL", "TARGET", "EXIT"].includes(signal);
  const tradePrice = terminalAction ? decision?.price : bar.close;
  const points = selected && plan && ["BUY", "SELL"].includes(plan.side) && Number.isFinite(plan.entry) && Number.isFinite(tradePrice) ? (tradePrice - plan.entry) * (plan.side === "BUY" ? 1 : -1) : null;
  const levels = selected ? targetLevels629(plan) : [];
  const hits = selected ? targetMilestones629({ plan, rows, span, decision }) : [];
  const milestoneMarkers = hits.filter((m) => !m.final).map((m) => ({ side: "T" + m.n, price: m.price, closedAt: m.closedAt }));
  const milestoneMarker = milestoneMarkers[0] ?? null;
  const tradeLevels = selected && plan && !terminalAction ? [["ENTRY", plan.entry], ...levels.filter((m) => !m.final).map((m) => ["T" + m.n, m.price]), ["TARGET", plan.target], ["SL", plan.stop]].filter(([, value]) => Number.isFinite(value)) : [];
  const levelText = plan ? "ENTRY " + fmt(plan.entry) + "  SL " + fmt(plan.stop) + levels.filter((m) => !m.final).map((m) => "  T" + m.n + " " + fmt(m.price)).join("") + "  TARGET " + fmt(plan.target) + (points === null ? "" : "  PTS " + (points >= 0 ? "+" : "") + fmt(points)) : "";
  const entryReasonText = selected && plan?.side === signal ? chartEntryReason629(signal, plan.reason) : null;
  return { entryReasonText, signal, holdSide, entryType: type, waitReason: reason, statusText, signalMarker: marker, terminalMarker: terminal, milestoneMarker, milestoneMarkers, levelText, tradeLevels, points, entryAuthorized: selected && ["BUY", "SELL"].includes(signal), signalScope: selected ? "ENTRY" : "CHART_ONLY", signalFresh: !!marker?.fresh };
}
function chartMaTrend629(overlays, indicators) {
  return ema200Trend629({ overlays, indicators });
}
function chartCrosses629(rows, overlays, span, latest = []) {
  const out = [...latest];
  for (const [name, key] of [["WMA12 CLOSE", "WMA12C"], ["WMA12 HIGH", "WMA12H"], ["WMA12 LOW", "WMA12L"], ["VWAP", "VWAPC"]]) {
    const series = overlays[key]?.values ?? (key === "VWAPC" ? overlays.VWAP_STANDARD?.values : null);
    if (!series || series.length !== rows.length) continue;
    for (let i = rows.length - 1; i >= 1; i--) {
      const a = series[i - 1], b = series[i], p = rows[i - 1], c = rows[i];
      if (![a, b, p.close, c.close].every(Number.isFinite)) continue;
      if (key === "VWAPC" && Math.floor(p.ts / 864e5) !== Math.floor(c.ts / 864e5)) continue;
      const direction = p.close <= a && c.close > b ? "ABOVE" : p.close >= a && c.close < b ? "BELOW" : null;
      if (direction) {
        out.push({ pair: "PRICE/" + name, direction, closedAt: c.ts + span, price: c.close, value: b, difference: c.close - b, fresh: i === rows.length - 1 });
        break;
      }
    }
  }
  return out.sort((a, b) => b.closedAt - a.closedAt);
}
function exactMarkerIndex629(rows, span, closedAt) {
  if (!Number.isFinite(span) || !Number.isSafeInteger(closedAt)) return -1;
  return rows.findIndex((c) => Number.isSafeInteger(c.ts) && c.ts + span === closedAt);
}
function chartNoteLines629(retest, breakout) {
  const words = [retest, breakout].filter(Boolean).join(" | ").trim().split(/\s+/).filter(Boolean);
  const rows = [];
  for (const word of words) {
    const last = rows.at(-1);
    if (last && last.length + 1 + word.length <= 74) rows[rows.length - 1] = last + " " + word;
    else {
      for (let i = 0; i < word.length; i += 74) rows.push(word.slice(i, i + 74));
    }
  }
  if (rows.length > 2) rows[1] = rows[1].slice(0, 71) + "...";
  return rows.slice(0, 2);
}
function displaySignal629(p) {
  const signal = p?.signal ?? "WAIT";
  const text = signal === "HOLD" ? p.holdSide === "SELL" ? "HS HOLD" : p.holdSide === "BUY" ? "HB HOLD" : "HOLD" : signal;
  const color = ENTRY_COLORS_629[signal] ?? ENTRY_COLORS_629.WAIT;
  return { text, color };
}
function directionColor629(direction) {
  return ENTRY_COLORS_629[direction === "LONG" ? "BUY" : direction === "SHORT" ? "SELL" : direction === "MIXED" ? "MIXED" : "WAIT"];
}
function statusEmoji629(status) {
  return { BUY: "\u{1F535}", LONG: "\u{1F535}", SELL: "\u{1F534}", SHORT: "\u{1F534}", HOLD: "\u{1F7E2}", RUNNING: "\u{1F7E2}", WAIT: "\u{1F7E1}", "WAIT DATA": "\u{1F7E1}", MIXED: "\u{1F7E3}", TARGET: "\u{1F7E9}", TARGET_1: "\u{1F7E9}", TARGET_2: "\u{1F7E9}", TARGET_3: "\u{1F7E9}", SL: "\u{1F6D1}", EXIT: "\u{1F7E0}", RETEST: "\u{1F504}", MA_CROSSOVER: "\u{1F535} \u2197", MA_CROSSUNDER: "\u{1F534} \u2198" }[status] ?? "\u26AA";
}
function drawChartMarkers629({ p, rows, span, X, Y, rect, label, top, plotHeight, plotWidth }) {
  const purple = [126, 34, 206], white = [255, 255, 255];
  const crosses = /* @__PURE__ */ new Set();
  for (const event of p.crosses ?? []) {
    const i = exactMarkerIndex629(rows, span, event.closedAt);
    if (i < 0 || crosses.has(i)) continue;
    crosses.add(i);
    const x = X(i), y = Math.max(top + 4, Y(rows[i].high) - 5);
    if (!String(event.pair ?? "").startsWith("PRICE/") && ["ABOVE", "BELOW"].includes(event.direction)) {
      const up = event.direction === "ABOVE", color = up ? ENTRY_COLORS_629.BUY : ENTRY_COLORS_629.SELL, tag = up ? "CO" : "CU";
      const tx = Math.max(8, Math.min(plotWidth - 16, x - 8));
      rect(tx, y - 4, 16, 10, color);
      label(tx + 2, y - 3, tag, white, 1);
    } else {
      rect(x - 3, y - 2, 7, 3, purple);
      rect(x, y - 5, 1, 9, purple);
    }
  }
  for (const at of new Set(p.retestMarkers ?? [])) {
    const i = exactMarkerIndex629(rows, span, at);
    if (i < 0) continue;
    const x = X(i), y = Math.max(top + 2, Math.min(top + plotHeight - 10, Y(rows[i].low) + 6));
    const tx = Math.max(8, Math.min(plotWidth - 16, x - 8));
    rect(tx, y, 16, 10, ENTRY_COLORS_629.WAIT);
    label(tx + 2, y + 1, "RT", [23, 41, 72], 1);
  }
  const milestoneByCandle = /* @__PURE__ */ new Map();
  for (const m of p.milestoneMarkers ?? (p.milestoneMarker ? [p.milestoneMarker] : [])) {
    if (!milestoneByCandle.has(m.closedAt)) milestoneByCandle.set(m.closedAt, { ...m });
    else milestoneByCandle.get(m.closedAt).side += "/" + m.side;
  }
  for (const marker of [p.signalMarker, ...milestoneByCandle.values(), p.terminalMarker]) {
    if (!marker) continue;
    const i = exactMarkerIndex629(rows, span, marker.closedAt);
    if (i < 0) continue;
    const x = X(i), y = Math.max(top + 2, Math.min(top + plotHeight - 10, Y(rows[i].close)));
    const color = ENTRY_COLORS_629[marker.side] ?? (/^T[123](?:\/T[123])*$/.test(marker.side) ? ENTRY_COLORS_629.T1 : purple);
    rect(x - 6, y - 6, 13, 2, color);
    rect(x - 6, y + 5, 13, 2, color);
    rect(x - 6, y - 4, 2, 9, color);
    rect(x + 5, y - 4, 2, 9, color);
    const tag = marker.authorized === false ? marker.side === "BUY" ? "B?" : "S?" : { BUY: "B", SELL: "S", TARGET: "TG", T1: "T1", EXIT: "EX", SL: "SL" }[marker.side] ?? marker.side, tx = Math.max(8, Math.min(plotWidth - tag.length * 6 - 6, x - 10)), ty = Math.max(top, y - (p.terminalMarker?.closedAt === marker.closedAt && /^T[123]/.test(marker.side) ? 29 : 17));
    rect(tx, ty, tag.length * 6 + 4, 10, color);
    label(tx + 2, ty + 1, tag, white, 1);
    if (marker.closeSide === "BUY" || marker.closeSide === "SELL") {
      const closeTag = marker.closeSide === "BUY" ? "CB" : "CS", cx = Math.max(8, Math.min(plotWidth - 18, tx + tag.length * 6 + 6));
      const closeY = Math.min(top + plotHeight - 10, ty + 11);
      rect(cx, closeY, 16, 10, ENTRY_COLORS_629[marker.closeSide]);
      label(cx + 2, closeY + 1, closeTag, white, 1);
    }
  }
}

// src/worker/production-entry.legacy.mjs
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
function deliveryLedger(db, provider = "GITHUB") {
  if (!["GITHUB", "CLOUD"].includes(provider)) throw Error("INVALID_PROVIDER");
  return {
    async claim(event, tf, now = Date.now()) {
      if (!["telegram", "push"].includes(event.channel) || typeof event.id !== "string" || !MARKETS.some((m) => event.id.startsWith("ASSTRADES-V10:" + m + ":")) || event.id.length > 512 || !["5m", "15m"].includes(tf)) throw Error("INVALID_EVENT");
      const r = await db.prepare("INSERT OR IGNORE INTO v10_delivery_ledger(account,event_id,channel,state,updated_at) SELECT 'ASSTRADES',?,?,'CLAIMED',? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?").bind(event.id, event.channel, now, provider + "_ACTIVE", tf).run();
      return r.meta?.changes === 1;
    },
    async finish(event, success, now = Date.now()) {
      const r = await db.prepare("UPDATE v10_delivery_ledger SET state=?,updated_at=? WHERE account='ASSTRADES' AND event_id=? AND channel=? AND state='CLAIMED'").bind(success ? "SENT" : "FAILED", now, event.id, event.channel).run();
      return r.meta?.changes === 1;
    }
  };
}
__name(deliveryLedger, "deliveryLedger");
async function deliverResearchEvents({ events, tf, ledger, senders, approved: approved2 = false }) {
  if (approved2 !== true) throw Error("DELIVERY_NOT_APPROVED");
  const results = [];
  for (const event of events) {
    const send = senders[event.channel];
    if (typeof send !== "function") continue;
    if (!await ledger.claim(event, tf)) {
      results.push({ channel: event.channel, status: "SKIPPED" });
      continue;
    }
    let success = false, errorCode;
    try {
      await send(event);
      success = true;
    } catch (e) {
      const status = Number(e?.statusCode);
      errorCode = Number.isInteger(status) && status >= 400 && status <= 599 ? "HTTP_" + status : ["PUSH_REDIRECT", "PUSH_EXPIRED", "PUSH_ENCRYPTION", "VAPID_PAIR_INVALID", "PUSH_NETWORK", "PUSH_TIMEOUT", "INVALID_PUSH_KEYS", "PUSH_TOO_LARGE", "INVALID_PUSH_ENDPOINT", "TELEGRAM_DESTINATION_MISMATCH", "INVALID_PUSH_EVENT", "INVALID_EVENT", "BOT_ISOLATION", "INVALID_MESSAGE", "TELEGRAM_HTTP_FAILURE", "TELEGRAM_REJECTED"].includes(e?.message) ? e.message : "TRANSPORT_ERROR";
    }
    await ledger.finish(event, success);
    results.push({ channel: event.channel, status: success ? "SENT" : "FAILED", ...!success ? { errorCode } : {} });
  }
  return results;
}
__name(deliverResearchEvents, "deliverResearchEvents");
async function deliveryApi(request, env) {
  const reply = /* @__PURE__ */ __name((body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } }), "reply");
  if (request.method !== "POST") return reply({ ok: false }, 405);
  if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return reply({ ok: false }, 401);
  if (!env.CONTROL_DB) return reply({ ok: false }, 503);
  try {
    const raw = await request.text();
    if (raw.length > 2048) return reply({ ok: false }, 413);
    const b = JSON.parse(raw), match = typeof b.id === "string" && b.id.match(/^ASSTRADES-V10:BTCUSD:(5m|15m):(\d+):(BUY|SELL|WAIT|MIXED|CHOPPY|EXIT|TARGET|SL):(telegram|push)$/);
    if (!match || match[4] !== b.channel) return reply({ ok: false }, 400);
    const event = { id: b.id, channel: b.channel }, ledger = deliveryLedger(env.CONTROL_DB), path = new URL(request.url).pathname;
    if (path.endsWith("/claim")) {
      if (b.tf !== match[1] || Math.abs(Date.now() - Number(match[2])) > 36e5) return reply({ ok: false }, 400);
      return reply({ ok: true, claimed: await ledger.claim(event, b.tf) });
    }
    if (path.endsWith("/finish") && typeof b.success === "boolean") return reply({ ok: true, finished: await ledger.finish(event, b.success) });
    return reply({ ok: false }, 400);
  } catch {
    return reply({ ok: false }, 400);
  }
}
__name(deliveryApi, "deliveryApi");
function alertLabel(value) {
  return String(value).replace(/\bRESEARCH ONLY\b/gi, "SIGNAL ONLY").replace(/\bRESEARCH\s*/gi, "").replace(/ • $/gm, "").replace(/ +—/g, " \u2014");
}
function telegramClient({ botToken, chatId, fetchFn = fetch, renderChart }) {
  const api = "https://api.telegram.org/bot" + encodeURIComponent(String(botToken).trim()) + "/";
  async function call(method, body) {
    const multipart = body instanceof FormData;
    let response, data;
    try {
      response = await fetchFn(api + method, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(15e3),
        ...multipart ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      });
      data = await response.json();
    } catch {
      throw Object.assign(Error("TELEGRAM_HTTP_FAILURE"), { uncertain: method !== "getMe", retry: method === "getMe" });
    }
    if (!response.ok || data?.ok !== true) {
      const code = Number(data?.error_code ?? response.status);
      const rateLimited = code === 429, serverFailure = code >= 500;
      throw Object.assign(Error(response.ok ? "TELEGRAM_REJECTED" : "TELEGRAM_HTTP_FAILURE"), {
        uncertain: method !== "getMe" && (!data || data?.ok !== false || serverFailure),
        retry: rateLimited || method === "getMe" && serverFailure,
        delay: Math.max(0, Number(data?.parameters?.retry_after) || 0) * 1e3
      });
    }
    if (method !== "getMe" && data.result?.chat?.id != null) {
      const chat = data.result.chat;
      const matches = String(chatId).startsWith("@") ? ("@" + chat.username).toLowerCase() === String(chatId).toLowerCase() : String(chat.id) === String(chatId);
      if (!matches) throw Object.assign(Error("TELEGRAM_DESTINATION_MISMATCH"), { uncertain: true });
    }
    return data.result;
  }
  __name(call, "call");
  return {
    async verify() {
      if (!botToken?.trim() || !chatId) throw Object.assign(Error("NOT_CONFIGURED"), { retry: true });
      const bot = await call("getMe", {});
      if (bot?.username?.toLowerCase() !== "asstradesbot") throw Error("BOT_ISOLATION");
    },
    text: /* @__PURE__ */ __name((message) => call("sendMessage", { chat_id: chatId, text: alertLabel(message) }), "text"),
    async photo(frame) {
      const png = await renderChart(frame);
      const form = new FormData();
      form.set("chat_id", String(chatId));
      form.set("caption", alertLabel(frame.caption ?? "629 " + (frame.market ?? "BTCUSD") + " | Candle chart"));
      form.set("photo", new Blob([png], { type: "image/png" }), "btc-chart.png");
      return call("sendPhoto", form);
    }
  };
}
__name(telegramClient, "telegramClient");
function confirmed(msg, photo = false) {
  return Number.isSafeInteger(msg?.message_id) && msg.message_id > 0 && (!photo || msg.photo?.some((p) => p.file_id && p.width > 0 && p.height > 0));
}
__name(confirmed, "confirmed");
var IST_OFFSET_MS2 = 5.5 * 60 * 60 * 1e3;
var DAY_MS2 = 24 * 60 * 60 * 1e3;
var SESSION_START_MINUTES_IST2 = 5 * 60 + 30;
function toIstDate2(epochMs) {
  return new Date(Number(epochMs) + IST_OFFSET_MS2);
}
__name(toIstDate2, "toIstDate");
function formatIstTimestamp2(epochMs) {
  const d = toIstDate2(epochMs);
  const pad = /* @__PURE__ */ __name((n) => String(n).padStart(2, "0"), "pad");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} IST`;
}
__name(formatIstTimestamp2, "formatIstTimestamp");
function getDailySessionStartMs2(epochMs) {
  return Math.floor(Number(epochMs) / DAY_MS2) * DAY_MS2;
}
__name(getDailySessionStartMs2, "getDailySessionStartMs");
function getAvwap15mAnchorMs2(epochMs) {
  const fifteenMinMs = 15 * 60 * 1e3;
  return Math.floor(Number(epochMs) / fifteenMinMs) * fifteenMinMs;
}
__name(getAvwap15mAnchorMs2, "getAvwap15mAnchorMs");
function getAvwap1hAnchorMs2(epochMs) {
  return Math.floor(Number(epochMs) / 36e5) * 36e5;
}
__name(getAvwap1hAnchorMs2, "getAvwap1hAnchorMs");
function getAvwap4hAnchorMs2(epochMs) {
  return Math.floor(Number(epochMs) / 144e5) * 144e5;
}
__name(getAvwap4hAnchorMs2, "getAvwap4hAnchorMs");
function getCalendarPeriodRange2(period, epochMs, offsetPeriods = 0) {
  const p = String(period).toUpperCase();
  const offset = Number(offsetPeriods) || 0;
  const d = toIstDate2(epochMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day22 = d.getUTCDate();
  if (p === "D") {
    const start = getDailySessionStartMs2(epochMs) + offset * DAY_MS2;
    return { period: "D", startMs: start, endMs: start + DAY_MS2 };
  }
  if (p === "W") {
    const istMidnight = Date.UTC(y, m, day22);
    const dow = new Date(istMidnight).getUTCDay();
    const daysSinceMonday = dow === 0 ? 6 : dow - 1;
    let weekStart = istMidnight - daysSinceMonday * DAY_MS2 - IST_OFFSET_MS2 + SESSION_START_MINUTES_IST2 * 60 * 1e3;
    if (epochMs < weekStart) weekStart -= 7 * DAY_MS2;
    weekStart += offset * 7 * DAY_MS2;
    return { period: "W", startMs: weekStart, endMs: weekStart + 7 * DAY_MS2 };
  }
  if (p === "M") {
    let monthIdx = m;
    const firstOfMonthSessionStart = Date.UTC(y, monthIdx, 1) - IST_OFFSET_MS2 + SESSION_START_MINUTES_IST2 * 60 * 1e3;
    if (epochMs < firstOfMonthSessionStart) monthIdx -= 1;
    monthIdx += offset;
    const startMs = Date.UTC(y, monthIdx, 1) - IST_OFFSET_MS2 + SESSION_START_MINUTES_IST2 * 60 * 1e3;
    const endMs = Date.UTC(y, monthIdx + 1, 1) - IST_OFFSET_MS2 + SESSION_START_MINUTES_IST2 * 60 * 1e3;
    return { period: "M", startMs, endMs };
  }
  if (p === "Y") {
    let yearVal = y;
    const jan1SessionStart = Date.UTC(yearVal, 0, 1) - IST_OFFSET_MS2 + SESSION_START_MINUTES_IST2 * 60 * 1e3;
    if (epochMs < jan1SessionStart) yearVal -= 1;
    yearVal += offset;
    const startMs = Date.UTC(yearVal, 0, 1) - IST_OFFSET_MS2 + SESSION_START_MINUTES_IST2 * 60 * 1e3;
    const endMs = Date.UTC(yearVal + 1, 0, 1) - IST_OFFSET_MS2 + SESSION_START_MINUTES_IST2 * 60 * 1e3;
    return { period: "Y", startMs, endMs };
  }
  throw new Error(`UNSUPPORTED_CALENDAR_PERIOD: ${period}`);
}
__name(getCalendarPeriodRange2, "getCalendarPeriodRange");
function calcWma(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || period <= 0 || values.length < period) return out;
  const denom = period * (period + 1) / 2;
  for (let i = period - 1; i < values.length; i++) {
    let weightedSum = 0;
    for (let j = 0; j < period; j++) weightedSum += values[i - period + 1 + j] * (j + 1);
    out[i] = weightedSum / denom;
  }
  return out;
}
__name(calcWma, "calcWma");
function calcEma(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
__name(calcEma, "calcEma");
function calcRsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gainSum = 0, lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? avgGain === 0 ? 50 : 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? Math.abs(diff) : 0)) / period;
    out[i] = avgLoss === 0 ? avgGain === 0 ? 50 : 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}
__name(calcRsi, "calcRsi");
function calcAtr(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length < period + 1) return out;
  const trs = new Array(candles.length).fill(null);
  for (let i = 1; i < candles.length; i++) {
    trs[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += trs[i];
  let atr = sum / period;
  out[period] = atr;
  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = atr;
  }
  return out;
}
__name(calcAtr, "calcAtr");
function calcAdx(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length < period * 2) return out;
  const plusDm = new Array(candles.length).fill(0);
  const minusDm = new Array(candles.length).fill(0);
  const tr = new Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }
  let smoothTr = 0, smoothPlus = 0, smoothMinus = 0;
  for (let i = 1; i <= period; i++) {
    smoothTr += tr[i];
    smoothPlus += plusDm[i];
    smoothMinus += minusDm[i];
  }
  const dx = new Array(candles.length).fill(null);
  const computeDx = /* @__PURE__ */ __name((sTr, sP, sM) => {
    if (sTr === 0) return 0;
    const pdi = 100 * sP / sTr;
    const mdi = 100 * sM / sTr;
    return pdi + mdi === 0 ? 0 : 100 * Math.abs(pdi - mdi) / (pdi + mdi);
  }, "computeDx");
  dx[period] = computeDx(smoothTr, smoothPlus, smoothMinus);
  for (let i = period + 1; i < candles.length; i++) {
    smoothTr = smoothTr - smoothTr / period + tr[i];
    smoothPlus = smoothPlus - smoothPlus / period + plusDm[i];
    smoothMinus = smoothMinus - smoothMinus / period + minusDm[i];
    dx[i] = computeDx(smoothTr, smoothPlus, smoothMinus);
  }
  let adxSum = 0;
  for (let i = period; i < period * 2; i++) adxSum += dx[i];
  let adx = adxSum / period;
  out[period * 2 - 1] = adx;
  for (let i = period * 2; i < candles.length; i++) {
    adx = (adx * (period - 1) + dx[i]) / period;
    out[i] = adx;
  }
  return out;
}
__name(calcAdx, "calcAdx");
function calcAnchoredVwapSeries(candles5m, anchorFn) {
  const out = new Array(candles5m.length).fill(null);
  let currentAnchor = null;
  let cumPv = 0;
  let cumVol = 0;
  for (let i = 0; i < candles5m.length; i++) {
    const c = candles5m[i];
    const anchor = anchorFn(c.ts);
    if (anchor !== currentAnchor) {
      currentAnchor = anchor;
      cumPv = 0;
      cumVol = 0;
    }
    const typical = (c.high + c.low + c.close) / 3;
    cumPv += typical * c.volume;
    cumVol += c.volume;
    out[i] = cumVol > 0 ? cumPv / cumVol : null;
  }
  return out;
}
__name(calcAnchoredVwapSeries, "calcAnchoredVwapSeries");
function evaluateMaZone(close, wma12, ema21, { trendFilterEnabled = true } = {}) {
  if (!Number.isFinite(close) || !Number.isFinite(wma12) || !Number.isFinite(ema21)) {
    return { state: "UNAVAILABLE", allowedSide: "NONE", upper: null, lower: null };
  }
  const upper = Math.max(wma12, ema21);
  const lower = Math.min(wma12, ema21);
  if (close > upper) return { state: "STRONG BULLISH", allowedSide: trendFilterEnabled ? "LONG" : "BOTH", upper, lower };
  if (close < lower) return { state: "STRONG BEARISH", allowedSide: trendFilterEnabled ? "SHORT" : "BOTH", upper, lower };
  return { state: "MIXED / WAIT", allowedSide: trendFilterEnabled ? "WAIT" : "BOTH", upper, lower };
}
__name(evaluateMaZone, "evaluateMaZone");
function evaluateVwapAlignment(price, avwap15m, avwap1h, avwap4h) {
  if (![price, avwap15m, avwap1h, avwap4h].every(Number.isFinite)) return "UNAVAILABLE";
  if (price > avwap15m && avwap15m > avwap1h && avwap1h > avwap4h) return "BULLISH";
  if (price < avwap15m && avwap15m < avwap1h && avwap1h < avwap4h) return "BEARISH";
  return "MIXED";
}
__name(evaluateVwapAlignment, "evaluateVwapAlignment");
function stepRetestState(prevState, candle, level, side) {
  const state = prevState || { phase: "IDLE", direction: side || null, breakCandleTs: null };
  if (!Number.isFinite(level)) return { phase: "IDLE", direction: null, breakCandleTs: null, confirmed: false };
  if (state.phase === "IDLE") {
    if (side !== "SHORT" && candle.close > level) return { phase: "WAIT RETEST", direction: "LONG", breakCandleTs: candle.ts, confirmed: false };
    if (side !== "LONG" && candle.close < level) return { phase: "WAIT RETEST", direction: "SHORT", breakCandleTs: candle.ts, confirmed: false };
    return { phase: "IDLE", direction: null, breakCandleTs: null, confirmed: false };
  }
  if (state.phase === "WAIT RETEST") {
    if (state.direction === "LONG") {
      if (candle.close < level) return { phase: "FAILED", direction: "LONG", breakCandleTs: state.breakCandleTs, confirmed: false };
      if (candle.low <= level && candle.close > level) return { phase: "RETEST OK", direction: "LONG", breakCandleTs: state.breakCandleTs, confirmed: true };
      return state;
    }
    if (state.direction === "SHORT") {
      if (candle.close > level) return { phase: "FAILED", direction: "SHORT", breakCandleTs: state.breakCandleTs, confirmed: false };
      if (candle.high >= level && candle.close < level) return { phase: "RETEST OK", direction: "SHORT", breakCandleTs: state.breakCandleTs, confirmed: true };
      return state;
    }
  }
  return { phase: "IDLE", direction: null, breakCandleTs: null, confirmed: false };
}
__name(stepRetestState, "stepRetestState");
function computeIndicatorBundle(candles5m, { projectAnchors = false } = {}) {
  const closes = candles5m.map((c) => c.close);
  const volumes = candles5m.map((c) => c.volume);
  const wma12 = calcWma(closes, 12);
  const wma144 = calcWma(closes, 144);
  const ema21 = calcEma(closes, 21);
  const ema50 = calcEma(closes, 50);
  const ema200 = calcEma(closes, 200);
  const dailyVwap = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getDailySessionStartMs2);
  const avwap15m = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getAvwap15mAnchorMs2);
  const avwap30m = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, (t) => Math.floor(t / 18e5) * 18e5);
  const avwap1h = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getAvwap1hAnchorMs2);
  const avwap4h = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getAvwap4hAnchorMs2);
  const rsi14 = calcRsi(closes, 14);
  const adx14 = calcAdx(candles5m, 14);
  const atr14 = calcAtr(candles5m, 14);
  const volEma20 = calcEma(volumes, 20);
  const volSma20 = calcSma(volumes, 20);
  const volMa20 = volEma20;
  const orbByIndex = new Array(candles5m.length).fill(null);
  const span = candles5m[1]?.ts - candles5m[0]?.ts;
  let session = null, high = -Infinity, low = Infinity, first = 0;
  for (let i = 0; i < candles5m.length; i++) {
    const c = candles5m[i], start = getDailySessionStartMs2(c.ts);
    if (start !== session) {
      session = start;
      high = -Infinity;
      low = Infinity;
      first = i;
    }
    if (c.ts < start + 36e5) {
      high = Math.max(high, c.high);
      low = Math.min(low, c.low);
    } else if (span > 0 && span <= 36e5 && candles5m[first].ts === start && i - first >= 36e5 / span) orbByIndex[i] = { high, low };
  }
  return { wma12, wma144, ema21, ema50, ema200, dailyVwap, avwap15m, avwap30m, avwap1h, avwap4h, rsi14, adx14, atr14, volMa20, volSma20, volEma20, orbByIndex };
}
__name(computeIndicatorBundle, "computeIndicatorBundle");
function calcSma(values, period) {
  const out = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}
__name(calcSma, "calcSma");
var extraLines = {
  AVWAP15M: ["avwap15m", "#FFD700"],
  AVWAP30M: ["avwap30m", "#2563EB"],
  AVWAP1H: ["avwap1h", "#FFA500"],
  AVWAP4H: ["avwap4h", "#800080"]
};
function studyLines(bundle) {
  return Object.fromEntries(Object.entries(extraLines).map(([k, [field, color]]) => [k, { values: bundle[field], color, style: "solid" }]));
}
__name(studyLines, "studyLines");
function advanceRetests(states, bar, b, i) {
  for (const line of ["wma12", "ema21"]) {
    const level = b[line][i];
    if (Number.isFinite(level)) states[line] = stepRetestState(states[line], bar, level, states[line]?.direction || (bar.close > level ? "LONG" : "SHORT"));
  }
}
__name(advanceRetests, "advanceRetests");
function confirmedRetest(id, states) {
  const lines = id === "S05" ? ["wma12"] : id === "S06" ? ["ema21"] : id === "S24" ? ["wma12", "ema21"] : [];
  return lines.map((k) => states[k]).find((r) => r?.confirmed);
}
__name(confirmedRetest, "confirmedRetest");
function consensus(signals) {
  const active22 = signals.filter((s) => s.action === "BUY" || s.action === "SELL");
  const sides = new Set(active22.map((s) => s.action));
  return { action: sides.size === 1 ? active22[0].action : "WAIT", reason: sides.size > 1 ? "CONFLICT" : active22.map((s) => s.reason).join(" / ") || "NO_SIGNAL" };
}
__name(consensus, "consensus");
function quietTime(settings, ms) {
  if (!settings?.night) return false;
  const time = formatIstTimestamp2(ms).slice(11, 16);
  const { nightStart: a, nightEnd: b } = settings;
  return a < b ? time >= a && time < b : time >= a || time < b;
}
__name(quietTime, "quietTime");
var day = 864e5;
function complete(rows, from, to, span) {
  const bars = (rows ?? []).filter((c) => c.ts >= from && c.ts < to);
  if (!bars.length || bars.length * span !== to - from || bars.some((bar, i) => bar.ts !== from + i * span)) return null;
  const high = Math.max(...bars.map((c) => c.high)), low = Math.min(...bars.map((c) => c.low));
  return { open: bars[0].open, high, low, close: bars.at(-1).close, mid: (high + low) / 2 };
}
__name(complete, "complete");
function sessionStudies(histories, now) {
  const cpr = {};
  let previous;
  for (const period of ["D", "W", "M", "Y"]) {
    const { startMs, endMs } = getCalendarPeriodRange2(period, now, -1);
    const bar = complete(histories["1d"], startMs, endMs, day);
    if (period === "D") previous = bar;
    if (!bar) {
      cpr[period] = null;
      continue;
    }
    const pivot = (bar.high + bar.low + bar.close) / 3, other = 2 * pivot - bar.mid;
    cpr[period] = { bottom: Math.min(bar.mid, other), pivot, top: Math.max(bar.mid, other) };
  }
  const boundary = Math.floor(now / 144e5) * 144e5;
  const four = complete(histories["4h"], boundary - 144e5, boundary, 144e5);
  const start = getCalendarPeriodRange2("D", now).startMs;
  const orb = now >= start + 36e5 ? complete(histories["1h"], start, start + 36e5, 36e5) : null;
  const fib = previous ? Object.fromEntries([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((r) => [r, previous.high - r * (previous.high - previous.low)])) : null;
  return { previous, four, orb, cpr, fib };
}
__name(sessionStudies, "sessionStudies");
function studyText(data) {
  const f = /* @__PURE__ */ __name((v) => Number.isFinite(v) ? Number(v.toPrecision(7)).toString() : "\u2014", "f");
  const format = /* @__PURE__ */ __name((obj) => obj ? Object.entries(obj).map(([k, v]) => k + " " + f(v)).join(" \xB7 ") : "WAIT DATA", "format");
  return [
    ...Object.entries(data.cpr).map(([k, v]) => "CPR " + k + " \xB7 " + format(v)),
    "Previous day \xB7 " + format(data.previous),
    "4H \xB7 " + format(data.four),
    "Opening hour \xB7 " + format(data.orb),
    "Previous day Fibonacci \xB7 " + format(data.fib)
  ].join("\n");
}
__name(studyText, "studyText");
async function annualHistory(daily, market, now, fetchFn = fetch) {
  const { startMs } = getCalendarPeriodRange2("Y", now, -1);
  const to = daily?.[0]?.ts;
  if (!to || to <= startMs || to - startMs > 500 * day) return daily;
  const url = new URL("https://api.india.delta.exchange/v2/history/candles");
  url.search = new URLSearchParams({ symbol: market, resolution: "1d", start: String(startMs / 1e3), end: String(to / 1e3) });
  const r = await fetchFn(url.href, { signal: AbortSignal.timeout(12e3) });
  if (!r.ok) return daily;
  const data = await r.json();
  if (!data.success || !Array.isArray(data.result)) return daily;
  const prefix = data.result.map((c) => ({ ts: Number(c.time) * 1e3, open: +c.open, high: +c.high, low: +c.low, close: +c.close })).filter((c) => c.ts >= startMs && c.ts < to && [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0) && c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close)).sort((a, b) => a.ts - b.ts);
  return complete(prefix, startMs, to, day) ? prefix.concat(daily) : daily;
}
__name(annualHistory, "annualHistory");
var levelImages = ["CPR D", "CPR W", "CPR M", "CPR Y", "FIBONACCI", "ORB", "PRIOR DAY", "4H OHLC", "SUPPORT RANGE"];
function levelStudy(name, data, range) {
  if (name.startsWith("CPR ")) return data.cpr[name.at(-1)];
  return { FIBONACCI: data.fib, ORB: data.orb, "PRIOR DAY": data.previous, "4H OHLC": data.four, "SUPPORT RANGE": range }[name];
}
__name(levelStudy, "levelStudy");
var INFRASTRUCTURE = Object.freeze({
  account: "ASSTRADES",
  cloudflareAccountId: "0be91e3375cc677d3efbb96d8f97d4a5",
  workerName: "629",
  d1Database: "delta-monitor-db",
  d1Id: "229b4a83-0449-4966-acb0-151f47cd6483",
  d1Binding: "DB",
  githubRepo: "asstrades-ship-it/629",
  workerUrl: "https://629.asstrades.workers.dev",
  appUrl: "https://asstrades-ship-it.github.io/629/",
  telegramHandle: "@asstradesbot",
  deltaIndiaApiBase: "https://api.india.delta.exchange",
  forbiddenAccount: "SRI MATSYA TRADES"
});
var EXECUTION_MODES = Object.freeze({
  CLOUD_ACTIVE: "CLOUD_ACTIVE",
  GITHUB_ACTIVE: "GITHUB_ACTIVE",
  STOP_ALL: "STOP_ALL"
});
var DELIVERY_STATES = Object.freeze({
  PENDING: "PENDING",
  SENDING: "SENDING",
  SENT: "SENT",
  FAILED: "FAILED",
  UNCERTAIN: "UNCERTAIN"
});
var LEGACY_ALERT_STATUSES = Object.freeze([
  "pending",
  "sent",
  "failed",
  "uncertain"
]);
var MARKETS = Object.freeze([
  "BTCUSD",
  "ETHUSD",
  "SOLUSD",
  "XRPUSD",
  "XAUTUSD",
  "SLVONUSD",
  "OILUSD"
]);
var BACKGROUND_TIMEFRAMES = Object.freeze(["5m", "15m", "30m", "1h"]);
var CHART_TIMEFRAMES = Object.freeze([
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "3h",
  "4h",
  "6h",
  "D",
  "W",
  "M"
]);
var BACKTEST_ENTRY_TIMEFRAMES = Object.freeze(["5m", "15m", "30m", "1h"]);
var CALENDAR_PERIODS = Object.freeze(["D", "W", "M", "Y"]);
var INDICATOR_COLORS = Object.freeze({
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
var DEFAULT_INDICATOR_TOGGLES = Object.freeze({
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
var STRATEGIES_26 = Object.freeze([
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
var SAFETY_LOCKS = Object.freeze({
  productionScanner: false,
  liveTelegram: false,
  autoOrders: false,
  executionMode: EXECUTION_MODES.STOP_ALL,
  liveStrategyDeliveryEnabled: false,
  backtestAllStrategiesEnabled: true,
  initialCapitalInr: 1e4,
  riskPercent: 5,
  initialRiskBudgetInr: 500,
  defaultUsdInr: 85,
  allowedNetRr: Object.freeze([3, 5])
});
var DEFAULT_VOLUME_FILTER = Object.freeze({ enabled: false, maType: "SMA20", multiplier: 1 });
var VOLUME_MA_TYPES = Object.freeze(["SMA20", "EMA20"]);
var VOLUME_MULTIPLIERS = Object.freeze([1, 1.5, 2]);
function normalizeVolumeFilter(cfg = {}) {
  const { enabled, maType, multiplier } = { ...DEFAULT_VOLUME_FILTER, ...cfg };
  if (typeof enabled !== "boolean" || !VOLUME_MA_TYPES.includes(maType) || !VOLUME_MULTIPLIERS.includes(multiplier)) throw Error("INVALID_VOLUME_SETTINGS");
  return { enabled, maType, multiplier };
}
__name(normalizeVolumeFilter, "normalizeVolumeFilter");
function evaluateVolumeFilter({ volume, volSma20, volEma20, ...cfg }) {
  const { enabled, maType, multiplier } = normalizeVolumeFilter(cfg);
  const baseline = maType === "SMA20" ? volSma20 : volEma20;
  const valid = Number.isFinite(volume) && volume >= 0 && Number.isFinite(baseline) && baseline > 0;
  const pass = !enabled || valid && volume >= baseline * multiplier;
  return { pass, passed: pass, state: !enabled ? "DISABLED" : !valid ? "WAIT_DATA" : pass ? "PASS" : "LOW_VOLUME", baseline: valid ? baseline : null };
}
__name(evaluateVolumeFilter, "evaluateVolumeFilter");
function evaluateStrategySignal(strategyId, ctx) {
  const id = String(strategyId).toUpperCase();
  if (!STRATEGIES_26.some((s) => s.id === id)) throw new Error(`UNKNOWN_STRATEGY_ID:${strategyId}`);
  const { i, candles, wma12, wma144, ema21, ema50, ema200, dailyVwap, avwap15m, avwap1h, avwap4h, orb, retestState } = ctx;
  if (i < 1) return { action: "WAIT", reason: "INSUFFICIENT_HISTORY" };
  const curr = candles[i], prev = candles[i - 1];
  const close = curr.close, prevClose = prev.close;
  const w12 = wma12[i], w12Prev = wma12[i - 1];
  const e21 = ema21[i], e21Prev = ema21[i - 1];
  const w144 = wma144[i], w144Prev = wma144[i - 1];
  const e50 = ema50[i], e50Prev = ema50[i - 1];
  const e200 = ema200[i], e200Prev = ema200[i - 1];
  const dv = dailyVwap[i], dvPrev = dailyVwap[i - 1];
  const a15 = avwap15m[i], a15Prev = avwap15m[i - 1];
  const a1h = avwap1h[i], a1hPrev = avwap1h[i - 1];
  const a4h = avwap4h[i], a4hPrev = avwap4h[i - 1];
  const crossUp = /* @__PURE__ */ __name((aP, bP, aC, bC) => [aP, bP, aC, bC].every(Number.isFinite) && aP <= bP && aC > bC, "crossUp");
  const crossDown = /* @__PURE__ */ __name((aP, bP, aC, bC) => [aP, bP, aC, bC].every(Number.isFinite) && aP >= bP && aC < bC, "crossDown");
  const anchor = { S11: 864e5, S12: 9e5, S13: 36e5, S14: 144e5, S15: 9e5, S16: 9e5, S17: 36e5 }[id];
  if (anchor && Math.floor(prev.ts / anchor) !== Math.floor(curr.ts / anchor)) return { action: "WAIT", reason: "ANCHOR_RESET" };
  switch (id) {
    case "S01":
      return crossUp(prevClose, w12Prev, close, w12) ? { action: "BUY", reason: "CLOSE_CROSSED_ABOVE_WMA12" } : crossDown(prevClose, w12Prev, close, w12) ? { action: "SELL", reason: "CLOSE_CROSSED_BELOW_WMA12" } : { action: "WAIT", reason: "NO_WMA12_CLOSE_CROSS" };
    case "S02":
      return crossUp(prevClose, e21Prev, close, e21) ? { action: "BUY", reason: "CLOSE_CROSSED_ABOVE_EMA21" } : crossDown(prevClose, e21Prev, close, e21) ? { action: "SELL", reason: "CLOSE_CROSSED_BELOW_EMA21" } : { action: "WAIT", reason: "NO_EMA21_CLOSE_CROSS" };
    case "S03":
      return !Number.isFinite(w12) ? { action: "WAIT", reason: "UNAVAILABLE_WMA12" } : curr.low <= w12 && close > w12 ? { action: "BUY", reason: "WMA12_SUPPORT_BOUNCE" } : curr.high >= w12 && close < w12 ? { action: "SELL", reason: "WMA12_RESISTANCE_REJECTION" } : { action: "WAIT", reason: "NO_WMA12_SR_TEST" };
    case "S04":
      return !Number.isFinite(e21) ? { action: "WAIT", reason: "UNAVAILABLE_EMA21" } : curr.low <= e21 && close > e21 ? { action: "BUY", reason: "EMA21_SUPPORT_BOUNCE" } : curr.high >= e21 && close < e21 ? { action: "SELL", reason: "EMA21_RESISTANCE_REJECTION" } : { action: "WAIT", reason: "NO_EMA21_SR_TEST" };
    case "S05":
      return retestState?.confirmed && retestState.direction === "LONG" ? { action: "BUY", reason: "WMA12_RETEST_OK_LONG" } : retestState?.confirmed && retestState.direction === "SHORT" ? { action: "SELL", reason: "WMA12_RETEST_OK_SHORT" } : { action: "WAIT", reason: retestState?.phase || "WAIT_WMA12_RETEST" };
    case "S06":
      return retestState?.confirmed && retestState.direction === "LONG" ? { action: "BUY", reason: "EMA21_RETEST_OK_LONG" } : retestState?.confirmed && retestState.direction === "SHORT" ? { action: "SELL", reason: "EMA21_RETEST_OK_SHORT" } : { action: "WAIT", reason: retestState?.phase || "WAIT_EMA21_RETEST" };
    case "S07": {
      const z = evaluateMaZone(close, w12, e21);
      return z.state === "STRONG BULLISH" ? { action: "BUY", reason: "MA_ZONE_STRONG_BULLISH" } : z.state === "STRONG BEARISH" ? { action: "SELL", reason: "MA_ZONE_STRONG_BEARISH" } : { action: "WAIT", reason: z.state };
    }
    case "S08": {
      const zp = evaluateMaZone(prevClose, w12Prev, e21Prev), zc = evaluateMaZone(close, w12, e21);
      return zp.state !== "STRONG BULLISH" && zc.state === "STRONG BULLISH" ? { action: "BUY", reason: "MA_ZONE_BREAKOUT" } : zp.state !== "STRONG BEARISH" && zc.state === "STRONG BEARISH" ? { action: "SELL", reason: "MA_ZONE_BREAKDOWN" } : { action: "WAIT", reason: "NO_MA_ZONE_BREAK" };
    }
    case "S09": {
      const z = evaluateMaZone(close, w12, e21);
      return z.upper !== null && curr.low <= z.upper && close > z.upper ? { action: "BUY", reason: "MA_ZONE_UPPER_RETEST" } : z.lower !== null && curr.high >= z.lower && close < z.lower ? { action: "SELL", reason: "MA_ZONE_LOWER_RETEST" } : { action: "WAIT", reason: "NO_MA_ZONE_RETEST" };
    }
    case "S10":
      return prevClose <= prev.high && close > prev.high ? { action: "BUY", reason: "CLOSE_BROKE_PREV_HIGH" } : prevClose >= prev.low && close < prev.low ? { action: "SELL", reason: "CLOSE_BROKE_PREV_LOW" } : { action: "WAIT", reason: "NO_PREV_HL_BREAK" };
    case "S11":
      return crossUp(prevClose, dvPrev, close, dv) ? { action: "BUY", reason: "CROSSED_ABOVE_DAILY_VWAP" } : crossDown(prevClose, dvPrev, close, dv) ? { action: "SELL", reason: "CROSSED_BELOW_DAILY_VWAP" } : { action: "WAIT", reason: "NO_DAILY_VWAP_CROSS" };
    case "S12":
      return crossUp(prevClose, a15Prev, close, a15) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP15M" } : crossDown(prevClose, a15Prev, close, a15) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP15M" } : { action: "WAIT", reason: "NO_AVWAP15M_CROSS" };
    case "S13":
      return crossUp(prevClose, a1hPrev, close, a1h) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP1H" } : crossDown(prevClose, a1hPrev, close, a1h) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP1H" } : { action: "WAIT", reason: "NO_AVWAP1H_CROSS" };
    case "S14":
      return crossUp(prevClose, a4hPrev, close, a4h) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP4H" } : crossDown(prevClose, a4hPrev, close, a4h) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP4H_CROSS" };
    case "S15":
      return crossUp(a15Prev, a1hPrev, a15, a1h) ? { action: "BUY", reason: "AVWAP15M_CROSSED_ABOVE_AVWAP1H" } : crossDown(a15Prev, a1hPrev, a15, a1h) ? { action: "SELL", reason: "AVWAP15M_CROSSED_BELOW_AVWAP1H" } : { action: "WAIT", reason: "NO_AVWAP15M_1H_CROSS" };
    case "S16":
      return crossUp(a15Prev, a4hPrev, a15, a4h) ? { action: "BUY", reason: "AVWAP15M_CROSSED_ABOVE_AVWAP4H" } : crossDown(a15Prev, a4hPrev, a15, a4h) ? { action: "SELL", reason: "AVWAP15M_CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP15M_4H_CROSS" };
    case "S17":
      return crossUp(a1hPrev, a4hPrev, a1h, a4h) ? { action: "BUY", reason: "AVWAP1H_CROSSED_ABOVE_AVWAP4H" } : crossDown(a1hPrev, a4hPrev, a1h, a4h) ? { action: "SELL", reason: "AVWAP1H_CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP1H_4H_CROSS" };
    case "S18": {
      const al = evaluateVwapAlignment(close, a15, a1h, a4h);
      return al === "BULLISH" ? { action: "BUY", reason: "AVWAP_STACK_BULLISH" } : al === "BEARISH" ? { action: "SELL", reason: "AVWAP_STACK_BEARISH" } : { action: "WAIT", reason: `AVWAP_${al}` };
    }
    case "S19":
      return crossUp(w12Prev, w144Prev, w12, w144) ? { action: "BUY", reason: "WMA12_CROSSED_ABOVE_WMA144" } : crossDown(w12Prev, w144Prev, w12, w144) ? { action: "SELL", reason: "WMA12_CROSSED_BELOW_WMA144" } : { action: "WAIT", reason: "NO_WMA12_144_CROSS" };
    case "S20":
      return crossUp(e50Prev, e200Prev, e50, e200) ? { action: "BUY", reason: "EMA50_CROSSED_ABOVE_EMA200" } : crossDown(e50Prev, e200Prev, e50, e200) ? { action: "SELL", reason: "EMA50_CROSSED_BELOW_EMA200" } : { action: "WAIT", reason: "NO_EMA50_200_CROSS" };
    case "S21":
      return !orb ? { action: "WAIT", reason: "ORB_UNAVAILABLE" } : prevClose <= orb.high && close > orb.high ? { action: "BUY", reason: "ORB_HIGH_BREAKOUT" } : prevClose >= orb.low && close < orb.low ? { action: "SELL", reason: "ORB_LOW_BREAKDOWN" } : { action: "WAIT", reason: "NO_ORB_BREAKOUT" };
    case "S22":
      return !orb ? { action: "WAIT", reason: "ORB_UNAVAILABLE" } : curr.low <= orb.high && close > orb.high ? { action: "BUY", reason: "ORB_HIGH_RETEST_HOLD" } : curr.high >= orb.low && close < orb.low ? { action: "SELL", reason: "ORB_LOW_RETEST_HOLD" } : { action: "WAIT", reason: "NO_ORB_RETEST" };
    case "S23": {
      const z = evaluateMaZone(close, w12, e21);
      return z.state === "STRONG BULLISH" && close > prev.high ? { action: "BUY", reason: "MA_ZONE_BULL_AND_PREV_HIGH" } : z.state === "STRONG BEARISH" && close < prev.low ? { action: "SELL", reason: "MA_ZONE_BEAR_AND_PREV_LOW" } : { action: "WAIT", reason: "NO_MA_ZONE_PREV_BREAK" };
    }
    case "S24": {
      const z = evaluateMaZone(close, w12, e21);
      return z.state === "STRONG BULLISH" && retestState?.confirmed && retestState.direction === "LONG" && close > prev.high ? { action: "BUY", reason: "MA_ZONE_RETEST_PREV_HIGH" } : z.state === "STRONG BEARISH" && retestState?.confirmed && retestState.direction === "SHORT" && close < prev.low ? { action: "SELL", reason: "MA_ZONE_RETEST_PREV_LOW" } : { action: "WAIT", reason: "NO_MA_ZONE_RETEST_PREV_BREAK" };
    }
    case "S25": {
      const z = evaluateMaZone(close, w12, e21), al = evaluateVwapAlignment(close, a15, a1h, a4h);
      return z.state === "STRONG BULLISH" && al === "BULLISH" ? { action: "BUY", reason: "MA_ZONE_AND_AVWAP_BULLISH" } : z.state === "STRONG BEARISH" && al === "BEARISH" ? { action: "SELL", reason: "MA_ZONE_AND_AVWAP_BEARISH" } : { action: "WAIT", reason: "MA_ZONE_VWAP_MISMATCH" };
    }
    case "S26": {
      const z = evaluateMaZone(close, w12, e21), al = evaluateVwapAlignment(close, a15, a1h, a4h);
      return z.state === "STRONG BULLISH" && al === "BULLISH" && Number.isFinite(e200) && close > e200 ? { action: "BUY", reason: "ALL_COMBINED_BULLISH" } : z.state === "STRONG BEARISH" && al === "BEARISH" && Number.isFinite(e200) && close < e200 ? { action: "SELL", reason: "ALL_COMBINED_BEARISH" } : { action: "WAIT", reason: "ALL_COMBINED_NOT_ALIGNED" };
    }
    default:
      return { action: "WAIT", reason: "UNHANDLED" };
  }
}
__name(evaluateStrategySignal, "evaluateStrategySignal");
function strategyEvents(rows, b, s, first, emit = () => {
}, capture) {
  const retests = {};
  let final;
  const needsRetest = s.strategies.some((id) => ["S05", "S06", "S24"].includes(id));
  for (let i = needsRetest ? 0 : Math.max(0, Math.min(first, rows.length - 1)); i < rows.length; i++) {
    if (needsRetest) advanceRetests(retests, rows[i], b, i);
    if (i < first && i !== rows.length - 1) continue;
    const volume = evaluateVolumeFilter({
      enabled: !!s.volumeFilter,
      maType: s.volumeMA,
      multiplier: s.multiplier,
      volume: rows[i].volume,
      volSma20: b.volSma20[i - 1],
      volEma20: b.volEma20[i - 1]
    });
    const signals = s.strategies.map((id) => ({ id, ...evaluateStrategySignal(id, { ...b, candles: rows, i, orb: b.orbByIndex[i], retestState: confirmedRetest(id, retests) }) }));
    if (i === rows.length - 1) capture?.(signals);
    final = volume.pass ? consensus(signals) : { action: "WAIT", reason: volume.state };
    if (i >= first && final.action !== "WAIT") for (const signal of signals) {
      if (signal.action === final.action) emit(i, signal.id + " " + signal.reason);
    }
  }
  return final;
}
__name(strategyEvents, "strategyEvents");
function roundToTick(price, tickSize = 0.5) {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return price;
  return Math.round(price / tickSize) * tickSize;
}
__name(roundToTick, "roundToTick");
function sizeNetTrade({ side, entry, stop, budget, capital, spec, fx, rr, fundingHours = 24 }) {
  const d = side === "LONG" ? 1 : -1, f = spec.feeRate || 0, slip = spec.slippagePct || 0, tick = spec.tickSize, unit = spec.contractSizeUsd * fx;
  const stopFill = roundToTick(stop * (1 - d * slip), tick);
  const funding = entry * (spec.fundingRatePer8h || 0) * fundingHours / 8;
  const loss = (d * (entry - stopFill) + f * (entry + stopFill) + funding) * unit;
  if (!(loss > 0 && unit > 0 && tick > 0 && budget > 0 && capital > 0)) return null;
  const lot = spec.lotSize || 1;
  const margin = entry * unit * ((spec.marginRate || 0.05) + f);
  const qty = Math.floor(Math.min(budget / loss, capital / margin) / lot) * lot;
  if (!(qty >= lot)) return null;
  const targetFill = (rr * loss / unit + d * entry + f * entry + funding) / (d - f);
  const raw = targetFill / (1 - d * slip);
  const target = (d === 1 ? Math.ceil(raw / tick) : Math.floor(raw / tick)) * tick;
  if (!(target > 0 && d * (target - entry) > 0)) return null;
  return { qty, target, plannedRiskInr: loss * qty };
}
__name(sizeNetTrade, "sizeNetTrade");
var RESOLUTION_MS2 = Object.freeze({
  "1m": 60 * 1e3,
  "3m": 3 * 60 * 1e3,
  "5m": 5 * 60 * 1e3,
  "15m": 15 * 60 * 1e3,
  "30m": 30 * 60 * 1e3,
  "1h": 60 * 60 * 1e3,
  "2h": 2 * 60 * 60 * 1e3,
  "3h": 3 * 60 * 60 * 1e3,
  "4h": 4 * 60 * 60 * 1e3,
  "6h": 6 * 60 * 60 * 1e3,
  "1d": 24 * 60 * 60 * 1e3,
  "D": 24 * 60 * 60 * 1e3,
  "1w": 7 * 24 * 60 * 60 * 1e3,
  "W": 7 * 24 * 60 * 60 * 1e3,
  "1M": 30 * 24 * 60 * 60 * 1e3,
  "M": 30 * 24 * 60 * 60 * 1e3
});
function validateCandles2(candles, {
  timeframe = "5m",
  nowMs = Date.now(),
  maxStaleMs = null,
  requireClosed = true,
  allowSynthetic = false
} = {}) {
  const tfMs = RESOLUTION_MS2[timeframe];
  if (!tfMs) return { ok: false, state: "WAIT DATA", reason: `UNSUPPORTED_TIMEFRAME:${timeframe}`, candles: [] };
  if (!Array.isArray(candles) || candles.length === 0) return { ok: false, state: "WAIT DATA", reason: "EMPTY_CANDLES", candles: [] };
  const seenTs = /* @__PURE__ */ new Set();
  const normalized = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!c || typeof c !== "object") return { ok: false, state: "WAIT DATA", reason: `MALFORMED_CANDLE_AT_${i}`, candles: [] };
    if (!allowSynthetic && (c.synthetic === true || c.mock === true || c.random === true || c.source === "synthetic" || c.source === "mock")) {
      return { ok: false, state: "WAIT DATA", reason: "SYNTHETIC_OR_MOCK_REJECTED_IN_PROD", candles: [] };
    }
    const ts = Number(c.ts ?? c.time ?? c.timestamp);
    const open = Number(c.open);
    const high = Number(c.high);
    const low = Number(c.low);
    const close = Number(c.close);
    const volume = Number(c.volume);
    if (!Number.isFinite(ts) || ts <= 0) return { ok: false, state: "WAIT DATA", reason: `INVALID_TIMESTAMP_AT_${i}`, candles: [] };
    if (![open, high, low, close, volume].every(Number.isFinite) || open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0) {
      return { ok: false, state: "WAIT DATA", reason: `MALFORMED_OHLCV_AT_${i}`, candles: [] };
    }
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      return { ok: false, state: "WAIT DATA", reason: `INVALID_OHLC_BOUNDS_AT_${i}`, candles: [] };
    }
    if (ts % tfMs !== 0) return { ok: false, state: "WAIT DATA", reason: `MISALIGNED_TIMESTAMP_AT_${i}`, candles: [] };
    if (requireClosed && ts + tfMs > nowMs) return { ok: false, state: "WAIT DATA", reason: `UNCLOSED_OR_FUTURE_CANDLE_AT_${i}`, candles: [] };
    if (seenTs.has(ts)) return { ok: false, state: "WAIT DATA", reason: `DUPLICATE_CANDLE_TS_${ts}`, candles: [] };
    seenTs.add(ts);
    if (i > 0) {
      const prevTs = normalized[i - 1].ts;
      if (ts < prevTs) return { ok: false, state: "WAIT DATA", reason: `UNSORTED_CANDLES_AT_${i}`, candles: [] };
      if (ts - prevTs !== tfMs) return { ok: false, state: "WAIT DATA", reason: `MISSING_GAP_CANDLE_BETWEEN_${prevTs}_AND_${ts}`, candles: [] };
    }
    normalized.push({ ts, open, high, low, close, volume });
  }
  const lastCandle = normalized[normalized.length - 1];
  const staleThreshold = maxStaleMs ?? tfMs * 3;
  if (nowMs - (lastCandle.ts + tfMs) > staleThreshold) {
    return { ok: false, state: "WAIT DATA", reason: "STALE_CANDLE_FEED", candles: [] };
  }
  return { ok: true, state: "OK", reason: "VERIFIED", candles: normalized };
}
__name(validateCandles2, "validateCandles");
function product09(market, p) {
  const n = (x) => typeof x === "number" || typeof x === "string" && /^\d+(\.\d+)?$/.test(x) ? Number(x) : NaN;
  const reject = (detail) => ({ ok: false, market, reason: "INVALID_PRODUCT_DATA", detail });
  if (!MARKETS.includes(market) || p?.symbol !== market || p.contract_type !== "perpetual_futures" || p.state !== "live" || p.trading_status !== "operational" || p.notional_type !== "vanilla" || p.is_quanto !== false || p.product_specs?.only_reduce_only_orders_allowed !== false || p.underlying_asset?.symbol !== market.slice(0, -3) || p.contract_unit_currency !== p.underlying_asset.symbol || p.quoting_asset?.symbol !== "USD" || p.settling_asset?.symbol !== "USD")
    return reject("UNSUPPORTED_OR_INACTIVE_PRODUCT");
  const value = n(p.contract_value), tick = n(p.tick_size), fee = n(p.taker_commission_rate), maker = n(p.maker_commission_rate);
  const initial = n(p.initial_margin) / 100, maintenance = n(p.maintenance_margin) / 100;
  const leverage = n(p.default_leverage), limit = n(p.position_size_limit), notional = n(p.position_notional_limit);
  const tier = n(p.max_leverage_notional), interval2 = n(p.product_specs.rate_exchange_interval), annual = n(p.annualized_funding);
  if (![value, tick, fee, initial, maintenance, leverage, limit, notional, tier, interval2].every((v) => Number.isFinite(v) && v > 0) || !Number.isFinite(maker) || maker < 0 || maker >= 1 || fee >= 1 || !Number.isFinite(annual) || annual < 0 || maintenance >= initial || initial > 1 || leverage < 1 || initial * leverage > 1.000001 || !Number.isSafeInteger(limit) || 86400 % interval2 !== 0) return reject("INVALID_MARGIN_FEE_OR_CONTRACT");
  const lotSize = n(p.lot_size ?? p.quantity_step), minimum = n(p.minimum_order_size ?? p.min_order_size);
  const precision = n(p.quantity_precision ?? 0);
  if (!Number.isSafeInteger(lotSize) || lotSize < 1 || !Number.isSafeInteger(minimum) || minimum < 1 || minimum % lotSize || minimum > limit || precision !== 0) return reject("MISSING_OR_INVALID_LOT_OR_MINIMUM");
  return {
    ok: true,
    market,
    unit: p.contract_unit_currency,
    contractSizeUsd: value,
    tickSize: tick,
    lotSize,
    minimum,
    quantityPrecision: precision,
    positionLimit: limit,
    notionalLimit: Math.min(tier, notional),
    marginRate: Math.max(0.05, initial, 1 / leverage),
    maximumLeverage: 1 / initial,
    feeRate: fee,
    makerRate: maker,
    slippagePct: 2e-4,
    fundingIntervalSeconds: interval2,
    fundingRatePer8h: annual / 100 / 365 / 3
  };
}
function sizeAlertTrade(input) {
  const { entry, stop, side, rr, spec } = input;
  const d = side === "LONG" ? 1 : -1, tick = spec.tickSize, feeRate = spec.feeRate * 1.18;
  if (!(d * (entry - stop) > 0 && stop > 0 && entry > 0 && rr > 0)) return null;
  const result = sizeNetTrade({ ...input, spec: { ...spec, feeRate } });
  if (!result) return null;
  const net = (trigger) => {
    const fill = Math.round(trigger * (1 - d * spec.slippagePct) / tick) * tick;
    return d * (fill - entry) - feeRate * (entry + fill) - entry * spec.fundingRatePer8h * 3;
  };
  const loss = -net(stop);
  if (!(loss > 0)) return null;
  let target = result.target;
  if (net(target) < rr * loss) target = Math.round(target / tick + d) * tick;
  if (!(target > 0 && net(target) >= rr * loss)) return null;
  const cap = Math.min(spec.positionLimit ?? Infinity, (spec.notionalLimit ?? Infinity) / (entry * spec.contractSizeUsd));
  const qty = Math.min(result.qty, Math.floor(cap / spec.lotSize) * spec.lotSize);
  if (!Number.isSafeInteger(qty) || qty < (spec.minimum ?? spec.lotSize)) return null;
  return { qty, target, plannedRiskInr: loss * qty * spec.contractSizeUsd * input.fx, estimatedNetRR: net(target) / loss };
}
var legacyBtc09 = { lotSize: 1, tickSize: 0.5, contractSizeUsd: 1e-3, marginRate: 0.05, feeRate: 5e-4, slippagePct: 2e-4, fundingRatePer8h: 1e-4 };
function alertSizing(side, entry, stop, rr, spec = legacyBtc09) {
  const long = side === "BUY";
  return sizeAlertTrade({ side: long ? "LONG" : "SHORT", entry, stop, budget: 500, capital: 1e4, spec, fx: 85, rr });
}
function reportPlan({ market, product, previous, rows, frame, signal, atr, rr, signalOnly = false, nowMs = Date.now() }) {
  const bar = rows?.at(-1);
  if (!bar) return { action: "WAIT", reason: "WAIT_DATA", plan: previous ?? null };
  const span = RESOLUTION_MS2[frame], closed = bar.ts + span;
  if (!Number.isFinite(nowMs) || !span || closed > nowMs || rows.some((c, i) => !Number.isSafeInteger(c.ts) || c.ts % span !== 0 || i > 0 && c.ts !== rows[i - 1].ts + span))
    return { action: "WAIT", reason: "WAIT_DATA", plan: previous ?? null };
  if (previous && previous.frame !== frame)
    return { action: "WAIT", reason: "ACTIVE_TRADE_ORIGINAL_TIMEFRAME", plan: previous };
  if (previous?.frame === frame) {
    if (closed <= previous.closed) return { action: "WAIT", reason: "HOLD", plan: previous };
    const long2 = previous.side === "BUY";
    const wma12At = (i) => {
      const window = rows.slice(i - 11, i + 1);
      if (window.length !== 12 || !window.every((c) => Number.isFinite(c.close))) return NaN;
      return window.reduce((sum, c, j) => sum + c.close * (j + 1), 0) / 78;
    };
    const terminalDecision = () => {
      for (let i = 0; i < rows.length; i++) {
        const c = rows[i];
        if (c.ts < previous.closed) continue;
        const at = c.ts + span;
        if (long2 ? c.low <= previous.stop : c.high >= previous.stop)
          return { action: "SL", price: previous.stop, closed: at, completedPlan: previous };
        if (long2 ? c.high >= previous.target : c.low <= previous.target)
          return { action: "TARGET", price: previous.target, closed: at, completedPlan: previous };
        if (i < 12) continue;
        const a = wma12At(i - 1), b = wma12At(i);
        const p = rows[i - 1];
        const crossed = long2 ? p.close >= a && c.close < b : p.close <= a && c.close > b;
        if (Number.isFinite(a) && Number.isFinite(b) && crossed)
          return { action: "EXIT", reason: "WMA12_CLOSE_EXIT", price: c.close, closed: at, completedPlan: previous };
      }
      if (signal && signal.action !== "WAIT" && signal.action !== previous.side) return { action: "EXIT", price: bar.close, closed, completedPlan: previous };
      return null;
    };
    const terminal = terminalDecision();
    const managementEvents = [];
    let state = previous.managementState ?? "NORMAL";
    let cursor = previous.managementClosed ?? previous.closed;
    const wmaAt = (i, key2) => {
      const w = rows.slice(i - 11, i + 1);
      if (w.length !== 12 || !w.every((c) => Number.isFinite(c[key2]))) return NaN;
      return w.reduce((sum, c, j) => sum + c[key2] * (j + 1), 0) / 78;
    };
    const key = long2 ? "high" : "low";
    for (let i = 12; i < rows.length; i++) {
      const c = rows[i], at = c.ts + span;
      if (terminal && at >= terminal.closed) break;
      if (at <= cursor || c.ts < previous.closed) continue;
      const a = wmaAt(i - 1, key), b = wmaAt(i, key);
      if (!Number.isFinite(a) || !Number.isFinite(b)) break;
      const wasStrong = long2 ? rows[i - 1].close > a : rows[i - 1].close < a;
      const isStrong = long2 ? c.close > b : c.close < b;
      let event = null;
      if (isStrong && state === "EXIT_WARNING") {
        state = "STRONG";
        event = "RECOVERY";
      } else if (isStrong && !wasStrong && state !== "STRONG") {
        state = "STRONG";
        event = long2 ? "STRONG_LONG" : "STRONG_SHORT";
      } else if (!isStrong && wasStrong && state === "STRONG") {
        state = "EXIT_WARNING";
        event = "WAIT_FOR_EXIT";
      } else if (isStrong && state === "NORMAL") {
        state = "STRONG";
      }
      cursor = at;
      if (event) managementEvents.push({
        type: event,
        frame,
        closed: at,
        price: c.close,
        managementState: state
      });
    }
    if (terminal) {
      return managementEvents.length ? { ...terminal, managementEvents } : terminal;
    }
    if (cursor > (previous.managementClosed ?? previous.closed)) {
      const event = managementEvents.at(-1)?.type ?? null;
      return {
        action: "WAIT",
        reason: state === "EXIT_WARNING" ? "WAIT_FOR_EXIT" : event ?? "HOLD",
        managementEvent: event,
        managementEvents,
        plan: { ...previous, managementState: state, managementClosed: cursor }
      };
    }
    return { action: "WAIT", reason: "HOLD", plan: previous };
  }
  if (closed !== Math.floor(nowMs / span) * span) return { action: "WAIT", reason: "WAIT_DATA" };
  if (!signal || signal.action === "WAIT") return { action: "WAIT", reason: signal?.reason ?? "NO_SIGNAL" };
  if (signalOnly) {
    if (!["BUY", "SELL"].includes(signal.action)) return { action: "WAIT", reason: "NO_SIGNAL" };
    const entry2 = bar.close, long2 = signal.action === "BUY", risk = 1.5 * atr, sign = long2 ? 1 : -1;
    const stop2 = entry2 - sign * risk, target = entry2 + sign * risk * rr;
    if (!Number.isFinite(risk) || risk <= 0 || !Number.isFinite(entry2) || entry2 <= 0 || stop2 <= 0 || target <= 0)
      return { action: "WAIT", reason: "INVALID_STOP" };
    const strong = long2 ? signal.reason === "WMA12_HIGH_BREAKOUT" : signal.reason === "WMA12_LOW_BREAKDOWN";
    const entryType2 = strong ? long2 ? "STRONG_LONG" : "STRONG_SHORT" : long2 ? "LONG" : "SHORT";
    return {
      action: signal.action,
      entryType: entryType2,
      plan: {
        side: signal.action,
        entry: entry2,
        stop: stop2,
        target,
        risk,
        signalOnly: true,
        rr,
        frame,
        closed,
        market,
        reason: signal.reason,
        entryType: entryType2,
        managementState: strong ? "STRONG" : "NORMAL",
        managementClosed: closed
      }
    };
  }
  const spec = market === void 0 ? legacyBtc09 : product;
  if (market !== void 0 && (!spec?.ok || spec.market !== market)) return { action: "WAIT", reason: "INVALID_PRODUCT_DATA" };
  if (!["BUY", "SELL"].includes(signal.action)) return { action: "WAIT", reason: "NO_SIGNAL" };
  const entry = bar.close, long = signal.action === "BUY", tick = spec.tickSize;
  const stop = Number((Math.round((entry + (long ? -1 : 1) * 1.5 * atr) / tick) * tick).toPrecision(14));
  const distance = long ? entry - stop : stop - entry;
  if (!Number.isFinite(atr) || atr <= 0 || !Number.isFinite(entry) || entry <= 0 || !Number.isFinite(stop) || stop <= 0 || !Number.isFinite(distance) || distance <= 0) return { action: "WAIT", reason: "INVALID_STOP" };
  const sizing = alertSizing(signal.action, entry, stop, rr, spec);
  if (!sizing) return { action: "WAIT", reason: "RISK_LIMIT" };
  return { action: signal.action, plan: { side: signal.action, entry, stop, target: sizing.target, rr, frame, closed, ...market ? { market, spec, qty: sizing.qty, plannedRiskInr: sizing.plannedRiskInr, estimatedNetRR: sizing.estimatedNetRR } : {} } };
}
function reportParts({ market = "BTCUSD", strategies, decision, charts, events = [], frame, nowMs, details, delivery, page }) {
  const { action } = decision;
  const plan = decision.completedPlan ?? decision.plan;
  const actionable = ["BUY", "SELL", "EXIT", "SL", "TARGET"].includes(action);
  const stamp = formatIstTimestamp2(decision.closed ?? (actionable ? plan?.closed : null) ?? nowMs);
  const side = plan?.side === "BUY" ? "\u{1F535} BUY / LONG" : plan?.side === "SELL" ? "\u{1F534} SELL / SHORT" : "";
  const label = action === "BUY" || action === "SELL" ? side : action;
  const ids = strategies?.join("+") || "WMA12 HIGH/LOW";
  const names = page?.strategy ?? "";
  const title = "629 " + market + " \u2022 " + frame + " \u2022 " + label + " \u2022 " + ids + (names && names !== ids && names.length <= 160 ? " / " + names : "");
  const photos = charts.map((c) => {
    const heading = String(c.caption ?? "").split("\n")[0].replace(" \u2022 Research", "").slice(0, 100);
    let caption = [title, stamp, heading].filter(Boolean).join("\n");
    const reasons = page?.reasons ?? (actionable ? [decision.reason] : []);
    const unique2 = [...new Set(reasons.filter(Boolean))];
    for (const [i, reason] of unique2.entries()) {
      const line = (i ? "\n\u2022 " : "\nWAIT \u2014 ") + reason;
      if (caption.length + line.length > 970) {
        caption += "\n+" + (unique2.length - i) + " more";
        break;
      }
      caption += line;
    }
    return { ...c, caption };
  });
  if (!actionable) {
    const infoEvents = [...events].filter((e) => e.message.startsWith("WMA12 CLOSE CROSSOVER") || /crossed (?:ABOVE|BELOW)\b| → |^BREAKOUT\b|^BREAKDOWN\b|^FAILED_|^RETEST_(?:BUY|SELL)\b|^S\d+ .*RETEST/.test(e.message)).sort((a, b) => a.close - b.close);
    const wmaCross = infoEvents.some((e) => /WMA12 CLOSE CROSSOVER/.test(e.message));
    const periodic = !!delivery && (delivery.directionChanged || delivery.periodicDue);
    const selectedPhotos = wmaCross || periodic ? photos : [];
    const messages = infoEvents.length ? [[
      "AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL",
      "629 " + market + " \u2022 " + frame + " \u2022 INFORMATION ONLY",
      ...infoEvents.map((e) => e.frame + " " + formatIstTimestamp2(e.close) + " \u2022 " + e.message)
    ].join("\n").slice(0, 3900)] : [];
    const eventClose2 = infoEvents.at(-1)?.close;
    const eventKey2 = Number.isSafeInteger(eventClose2) ? [frame, eventClose2 - RESOLUTION_MS2[frame], "INFO"].join(":") : void 0;
    const silent = !messages.length && !selectedPhotos.length;
    return { messages, charts: selectedPhotos, fallback: "", silent, eventKey: eventKey2, eventClose: eventClose2 };
  }
  const alertHeading = ["BUY", "SELL"].includes(action) ? "SIGNAL ALERT \u2014 FRESH " + action + " \u2014 AUTO ORDERS OFF" : "TRADE MANAGEMENT ALERT \u2014 " + action + " \u2014 NOT A NEW ENTRY \u2014 AUTO ORDERS OFF";
  const lines = [alertHeading, title, "Candle close: " + stamp];
  if (decision.completedPlan) {
    lines.push(side + " \u2022 " + action + " level: " + decision.price.toFixed(2));
    lines.push("Entry candle close: " + formatIstTimestamp2(plan.closed));
  } else lines.push("ENTRY CONFIRMED");
  if (plan) lines.push(
    "Entry: " + plan.entry.toFixed(2),
    "SL: " + plan.stop.toFixed(2),
    "Target: " + plan.target.toFixed(2),
    "Estimated net RR: 1:" + plan.rr
  );
  lines.push("Auto orders OFF");
  const updates = [];
  for (const event of [...events].sort((a, b) => a.close - b.close)) {
    const target = /BREAK|BROKE|RETEST|TARGET|EXIT|\bSL\b/.test(event.message) ? lines : updates;
    target.push(event.frame + " " + formatIstTimestamp2(event.close) + " " + event.message);
  }
  const context = updates.join("\n");
  const eventClose = decision.closed ?? plan?.closed;
  const eventKey = Number.isSafeInteger(eventClose) ? [frame, eventClose - RESOLUTION_MS2[frame], ...decision.completedPlan ? [action] : []].join(":") : void 0;
  return { eventKey, messages: [lines.join("\n").slice(0, 3900)], charts: charts.map((c, i) => ({
    ...c,
    caption: [title, "Event close: " + stamp, context.slice(i * 650, (i + 1) * 650), c.caption].filter(Boolean).join("\n").slice(0, 1e3)
  })), fallback: "", silent: false };
}
var STATUS_TFS = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "1d"];
function timeframeStatus(candles, tf, nowMs = Date.now()) {
  const span = RESOLUTION_MS2[tf];
  if (!STATUS_TFS.includes(tf)) return null;
  const v = validateCandles2(candles, { timeframe: tf, nowMs });
  if (!v.ok || v.candles.length < 200 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) return null;
  return statusAt(v.candles, tf, computeIndicatorBundle(v.candles), v.candles.length - 1);
}
__name(timeframeStatus, "timeframeStatus");
function statusAt(rows, tf, b, i) {
  if (i < 199) return null;
  const c = rows[i], adx = b.adx14[i], wma = b.wma12[i], ema = b.ema21[i];
  if (![adx, wma, ema].every(Number.isFinite)) return null;
  const zone = evaluateMaZone(c.close, wma, ema);
  return { tf, ts: c.ts, price: c.close, adx, wma12: wma, ema21: ema, status: adx < 20 ? "CHOPPY" : zone.allowedSide === "LONG" ? "BULLISH" : zone.allowedSide === "SHORT" ? "BEARISH" : "MIXED" };
}
__name(statusAt, "statusAt");
function statusTransition(market, previous, current) {
  if (!current || !previous || previous.tf !== current.tf || current.ts <= previous.ts || current.status === previous.status) return null;
  return { id: [market, current.tf, current.ts, current.status].join(":"), market, ...current, previousStatus: previous.status, entryAuthorized: false };
}
__name(statusTransition, "statusTransition");
var MA_PAIRS = [["wma12", "wma144"], ["wma12", "ema21"], ["wma12", "ema50"], ["wma12", "ema200"], ["wma12", "dailyVwap"], ["ema21", "ema50"], ["ema21", "ema200"], ["ema50", "ema200"]];
function maCrossovers(market, tf, candles, nowMs = Date.now(), reference) {
  if (!STATUS_TFS.includes(tf)) return [];
  const v = validateCandles2(candles, { timeframe: tf, nowMs }), span = RESOLUTION_MS2[tf];
  if (!v.ok || v.candles.length < 201 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) return [];
  reference ??= commonVwap(tf === "5m" ? v.candles : [], nowMs);
  const b = applyCommonVwap(computeIndicatorBundle(v.candles), reference, v.candles, span, nowMs);
  return crossoversAt(market, tf, v.candles, b, v.candles.length - 1);
}
__name(maCrossovers, "maCrossovers");
function latestMaCrosses(rows, b, span) {
  const latest = [];
  for (const [a, z] of MA_PAIRS) {
    const left = b[a], right = b[z];
    for (let i = rows.length - 1; i >= 200; i--) {
      const x = left[i - 1], y = right[i - 1], u = left[i], w = right[i];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(u) || !Number.isFinite(w)) continue;
      const direction = x <= y && u > w ? "ABOVE" : x >= y && u < w ? "BELOW" : null;
      if (!direction) continue;
      if (z === "dailyVwap" && Math.floor(rows[i].ts / 864e5) !== Math.floor(rows[i - 1].ts / 864e5)) continue;
      latest.push({ pair: a + "/" + z, direction, closedAt: rows[i].ts + span, fresh: i === rows.length - 1 });
      break;
    }
  }
  return latest.sort((a, b2) => b2.closedAt - a.closedAt);
}
function crossoversAt(market, tf, rows, b, i) {
  if (i < 200) return [];
  const c = rows[i], p = rows[i - 1];
  return MA_PAIRS.flatMap(([a, z]) => {
    if (z === "dailyVwap" && Math.floor(c.ts / 864e5) !== Math.floor(p.ts / 864e5)) return [];
    const x = b[a][i - 1], y = b[z][i - 1], u = b[a][i], w = b[z][i];
    if (![x, y, u, w].every(Number.isFinite)) return [];
    const direction = x <= y && u > w ? "ABOVE" : x >= y && u < w ? "BELOW" : null;
    return direction ? [{ id: [market, tf, c.ts, a, z, direction].join(":"), market, tf, ts: c.ts, price: c.close, pair: [a, z], values: [u, w], direction, entryAuthorized: false }] : [];
  });
}
__name(crossoversAt, "crossoversAt");
function hlcOverlays(candles, b = computeIndicatorBundle(candles)) {
  const out = {};
  for (const [name, fn, n, key, color] of [["WMA12", calcWma, 12, "wma12", "#000000"], ["WMA144", calcWma, 144, "wma144", "#00FFFF"], ["EMA21", calcEma, 21, "ema21", "#00FF00"], ["EMA50", calcEma, 50, "ema50", "#008000"], ["EMA200", calcEma, 200, "ema200", "#FF00FF"]]) {
    for (const [suffix, source, style] of [["H", "high", "solid"], ["C", "close", "solid"], ["L", "low", "solid"]]) out[name + suffix] = { values: suffix === "C" && b[key] ? b[key] : fn(candles.map((c) => c[source]), n), color, style };
  }
  for (const [suffix, source, style] of [["H", "high", "solid"], ["C", "close", "solid"], ["L", "low", "solid"]]) {
    let day22 = null, pv = 0, v = 0;
    const values = candles.map((c) => {
      const d = getDailySessionStartMs2(c.ts);
      if (d !== day22) {
        day22 = d;
        pv = 0;
        v = 0;
      }
      pv += c[source] * c.volume;
      v += c.volume;
      return v > 0 ? pv / v : null;
    });
    out["VWAP" + suffix] = { values, color: "#6A6AFF", style };
  }
  out.VWAP_STANDARD = { values: b.dailyVwap, color: "#6A6AFF", style: "solid" };
  return out;
}
__name(hlcOverlays, "hlcOverlays");
function overlayPreferences(overlays, saved = {}) {
  return Object.fromEntries(Object.entries(overlays).map(([key, v]) => {
    const p = saved[key] ?? {};
    return [key, { ...v, enabled: typeof p.enabled === "boolean" ? p.enabled : /^(WMA12[HCL]|EMA21C|EMA50C|WMA144[HCL]|EMA200C|VWAPC)$/.test(key), width: Number.isInteger(p.width) && p.width >= 1 && p.width <= 5 ? p.width : 2, style: ["solid", "dashed", "dotted"].includes(p.style) ? p.style : v.style }];
  }));
}
__name(overlayPreferences, "overlayPreferences");
function waitRange({ status, candles, ma, tf }) {
  if (!["CHOPPY", "MIXED"].includes(status) || !candles?.length) return null;
  const c = candles.at(-1), values = Object.values(ma ?? {}).filter((x) => Number.isFinite(x) && x > 0);
  const recent = candles.slice(-12);
  if (status === "MIXED" && values.length < 2 || status === "CHOPPY" && recent.length < 12) return null;
  const high = status === "MIXED" ? Math.max(...values) : Math.max(...recent.map((x) => x.high));
  const low = status === "MIXED" ? Math.min(...values) : Math.min(...recent.map((x) => x.low));
  if (![high, low, c.close].every(Number.isFinite) || high <= low || low <= 0 || c.close <= 0) return null;
  return { tf, ts: c.ts, lastTs: c.ts, status, phase: "WAIT", high, low, price: c.close, width: high - low, widthPct: 100 * (high - low) / c.close, reason: status === "MIXED" ? "MA cluster disagreement" : "ADX choppy; last 12 completed candles", ma: { ...ma } };
}
__name(waitRange, "waitRange");
function stepWaitRange(saved, c) {
  if (!saved || !c || c.ts <= saved.lastTs || !["WAIT", "BREAKOUT", "BREAKDOWN"].includes(saved.phase)) return { state: saved, event: null };
  const s = { ...saved, lastTs: c.ts, price: c.close };
  let phase = s.phase;
  if (phase === "WAIT") phase = c.close > s.high ? "BREAKOUT" : c.close < s.low ? "BREAKDOWN" : "WAIT";
  else if (phase === "BREAKOUT") phase = c.close <= s.high ? "FAILED_BREAKOUT" : c.low <= s.high ? "RETEST_BUY" : phase;
  else if (phase === "BREAKDOWN") phase = c.close >= s.low ? "FAILED_BREAKDOWN" : c.high >= s.low ? "RETEST_SELL" : phase;
  s.phase = phase;
  return { state: s, event: phase === saved.phase ? null : { id: [s.tf, s.ts, c.ts, phase].join(":"), phase, price: c.close, high: s.high, low: s.low, entryAuthorized: false } };
}
__name(stepWaitRange, "stepWaitRange");
function formatWaitRange(r) {
  if (!r) return "WAIT RANGE: unavailable";
  const f = /* @__PURE__ */ __name((x) => x.toFixed(2), "f");
  return [r.tf + " " + r.status + " | " + r.reason, "Range H " + f(r.high) + " / L " + f(r.low) + " | Width " + f(r.width) + " (" + f(r.widthPct) + "%)", "Close above " + f(r.high) + " \u2192 BUY watch + retest", "Close below " + f(r.low) + " \u2192 SELL watch + retest", "Inside range \u2192 WAIT"].join("\n");
}
__name(formatWaitRange, "formatWaitRange");
function volumeStrength(candles, { tf, nowMs = Date.now() } = {}) {
  const duration = { "1m": 6e4, "3m": 18e4, "6h": 216e5, "1d": 864e5, "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5, "2h": 72e5, "4h": 144e5 }[tf];
  if (!duration || !Array.isArray(candles)) return { status: "WAIT_DATA" };
  const closed = candles.filter((c) => Number.isFinite(c.ts) && c.ts + duration <= nowMs).slice(-21);
  if (closed.length !== 21 || closed.some((c, i) => !Number.isFinite(c.volume) || c.volume < 0 || i > 0 && c.ts - closed[i - 1].ts !== duration)) return { status: "WAIT_DATA" };
  const avg = closed.slice(0, 20).reduce((s, c) => s + c.volume, 0) / 20;
  if (avg <= 0) return { status: "WAIT_DATA" };
  const ratio = closed[20].volume / avg;
  return { status: "OK", tf, candleTs: closed[20].ts, ratio, averageVolume: avg, strength: ratio < 0.8 ? "WEAK" : ratio < 1.2 ? "NORMAL" : ratio < 1.5 ? "STRONG" : "VERY_STRONG", informationalOnly: true };
}
__name(volumeStrength, "volumeStrength");
var keys = ["WMA12C", "WMA144C", "EMA21C", "EMA50C", "EMA200C", "VWAPC"];
var groups = [["5m", "15m", "1h"]];
var allLines = ["VWAP_STANDARD", ...Object.keys(extraLines), ...keys, ...["WMA12", "WMA144", "EMA21", "EMA50", "EMA200", "VWAP"].flatMap((k) => [k + "H", k + "L"]), "VWAPC"];
var selectedIndicators = ["WMA12H", "WMA12C", "WMA12L", "EMA21C", "EMA50C", "WMA144H", "WMA144C", "WMA144L", "EMA200C", "VWAPC"];
var fmt2 = /* @__PURE__ */ __name((x) => Number.isFinite(x) ? x.toFixed(2) : "\u2014", "fmt");
function monitorSettings(raw) {
  const defaults = { ...entryDefaults, markets: ["BTCUSD"], layout: "grid", signalTf: "5m", night: false, nightStart: "22:00", nightEnd: "06:00", rr: 3, volumeFilter: false, volumeMA: "SMA20", multiplier: 1, images: [], strategies: [], details: true, alertFrames: STATUS_TFS, frames: STATUS_TFS, summary: false, widths: {}, colors: {}, styles: {}, every5mStatus: false, buyEntry: true, sellEntry: true, indicators: selectedIndicators, alerts: ["status", "cross", "break", "retest"], charts: true, master: true, volume: false, atr: false, levels: false };
  const input = raw === void 0 ? {} : JSON.parse(raw);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("INVALID_SETTINGS");
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(defaults, key)) throw Error("INVALID_SETTINGS");
    const enums = { layout: ["grid", "vertical"], signalTf: STATUS_TFS, rr: [3, 5], volumeMA: ["SMA20", "EMA20"], multiplier: [1, 1.5, 2] };
    if (Object.hasOwn(enums, key)) {
      if (!enums[key].includes(value)) throw Error("INVALID_SETTINGS");
      continue;
    }
    if (key === "nightStart" || key === "nightEnd") {
      if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error("INVALID_SETTINGS");
      continue;
    }
    if (key === "colors" || key === "styles") {
      const valid = (x) => typeof x === "string" && (key === "colors" ? /^#[0-9a-f]{6}$/i.test(x) : ["solid", "dashed", "dotted"].includes(x));
      if (!value || typeof value !== "object" || Array.isArray(value) || Object.entries(value).some(([name, x]) => !allLines.includes(name) || !valid(x)))
        throw Error("INVALID_SETTINGS");
      continue;
    }
    if (key === "widths") {
      if (!value || typeof value !== "object" || Array.isArray(value) || Object.entries(value).some(([name, n]) => !allLines.includes(name) || !Number.isInteger(n) || n < 1 || n > 6)) throw Error("INVALID_SETTINGS");
      continue;
    }
    const choices = key === "markets" ? MARKETS : key === "images" ? [...allLines, ...levelImages, "RSI14", "ADX14", "ATR14", "VOLUME"] : key === "indicators" ? allLines : key === "strategies" ? STRATEGIES_26.map((s) => s.id) : key === "frames" ? STATUS_TFS : defaults[key];
    if (Array.isArray(choices)) {
      if (!Array.isArray(value) || new Set(value).size !== value.length || value.some((v) => !choices.includes(v)) || key === "frames" && (!value.length || value.length > 10)) throw Error("INVALID_SETTINGS");
    } else if (typeof value !== "boolean") throw Error("INVALID_SETTINGS");
  }
  const config = { ...defaults, ...input };
  if (config.night && config.nightStart === config.nightEnd) throw Error("INVALID_SETTINGS");
  return config;
}
__name(monitorSettings, "monitorSettings");
function replayRange(candles, tf, b, overlays, onEvent) {
  let state, event;
  for (let i = 199; i < candles.length; i++) {
    const c = candles[i];
    event = null;
    if (state && ["WAIT", "BREAKOUT", "BREAKDOWN"].includes(state.phase)) {
      ({ state, event } = stepWaitRange(state, c));
      if (event) onEvent?.(i, event);
      continue;
    }
    const zone = evaluateMaZone(c.close, b.wma12[i], b.ema21[i]);
    const status = b.adx14[i] < 20 ? "CHOPPY" : zone.allowedSide === "WAIT" ? "MIXED" : null;
    if (!status) {
      state = null;
      continue;
    }
    const ma = Object.fromEntries(keys.map((k) => [k, overlays[k].values[i]]));
    state = waitRange({ status, candles: candles.slice(i - 11, i + 1), ma, tf });
  }
  return { state, event };
}
__name(replayRange, "replayRange");
var fastFrames = ["1m", "3m"];
var fiveMinutes = 3e5;
var anchors = { VWAP_STANDARD: getDailySessionStartMs2, AVWAP15M: getAvwap15mAnchorMs2, AVWAP30M: (t) => Math.floor(t / 18e5) * 18e5, AVWAP1H: getAvwap1hAnchorMs2, AVWAP4H: getAvwap4hAnchorMs2 };
function commonVwap(rows, nowMs) {
  const states = {}, out = /* @__PURE__ */ new Map();
  for (const c of [...rows].sort((a, b) => a.ts - b.ts)) {
    if (!Number.isFinite(c.ts) || c.ts % fiveMinutes || c.ts + fiveMinutes > nowMs) continue;
    const values = {};
    for (const [key, anchorFn] of Object.entries(anchors)) {
      const anchor = anchorFn(c.ts);
      let s = states[key];
      if (!s || s.anchor !== anchor) s = states[key] = { anchor, next: anchor, pv: 0, vol: 0, valid: true };
      if (c.ts !== s.next || ![c.high, c.low, c.close, c.volume].every(Number.isFinite) || c.volume < 0) s.valid = false;
      s.next = c.ts + fiveMinutes;
      s.pv += (c.high + c.low + c.close) / 3 * c.volume;
      s.vol += c.volume;
      values[key] = s.valid && s.vol > 0 ? s.pv / s.vol : null;
    }
    out.set(c.ts + fiveMinutes, values);
  }
  return out;
}
function projectCommonVwap(reference, rows, span, nowMs = Infinity) {
  return Object.fromEntries(Object.entries(anchors).map(([key, anchor]) => [key, rows.map((c) => {
    const end = c.ts + span, closed = Math.floor(end / fiveMinutes) * fiveMinutes;
    if (end > nowMs || anchor(closed - fiveMinutes) !== anchor(end - 1)) return null;
    return reference.get(closed)?.[key] ?? null;
  })]));
}
function applyCommonVwap(bundle, reference, rows, span, nowMs) {
  const series = projectCommonVwap(reference, rows, span, nowMs);
  for (const [key, values] of Object.entries(series)) {
    bundle[key === "VWAP_STANDARD" ? "dailyVwap" : key.toLowerCase()] = values;
  }
  return bundle;
}
var defaultObstacleRR = 3;
function progress629(decision, saved, rows, frame, strategy) {
  const plan = decision.completedPlan ?? decision.plan;
  if (!plan || plan.frame !== frame) return saved?.frame === frame ? saved : null;
  const { side, entry, stop, closed } = plan, sign = side === "BUY" ? 1 : -1, span = RESOLUTION_MS2[frame];
  const same = saved?.closed === closed && saved.frame === frame && saved.side === side && saved.entry === entry;
  const state = same ? { ...saved } : { side, entry, stop, closed, frame, strategy, through: closed, best: 0 };
  if (!rows.length && !same) state.incomplete = true;
  state.rr = plan.rr;
  state.targets = [1, 2, 3, 5].map((rr) => {
    const old = same && saved.targets?.find((t) => t.rr === rr);
    const risk = plan.signalOnly && Number.isFinite(plan.risk) ? plan.risk : NaN;
    const price = rr === plan.rr ? plan.target : old?.price ?? (Number.isFinite(risk) && risk > 0 ? entry + sign * risk * rr : plan.spec || !plan.market || plan.market === "BTCUSD" ? alertSizing(side, entry, stop, rr, plan.spec)?.target : void 0);
    return { rr, price, ...old?.hitAt ? { hitAt: old.hitAt } : {}, hit: old?.hit || Number.isFinite(price) && state.best >= sign * (price - entry) };
  });
  const end = decision.closed ?? Infinity;
  for (const bar of rows) {
    const at = bar.ts + span;
    if (bar.ts < state.through || at > end) continue;
    if (bar.ts !== state.through) state.incomplete = true;
    if (at === end && decision.action === "SL") break;
    const extreme = at === end && decision.action === "TARGET" ? decision.price : sign > 0 ? bar.high : bar.low;
    state.best = Math.max(state.best, sign * (extreme - entry));
    for (const t of state.targets) if (!t.hit && Number.isFinite(t.price) && state.best >= sign * (t.price - entry)) {
      t.hit = true;
      t.hitAt = at;
    }
    state.through = at;
  }
  if (decision.completedPlan) state.exit = { action: decision.action, price: decision.price, closed: decision.closed };
  return state;
}
function waitReasons629(decision, ctx) {
  if (decision.action !== "WAIT") return [];
  const labels2 = {
    MIXED: "Mixed trend",
    "MIXED / WAIT": "Mixed trend",
    CHOPPY: "Choppy market",
    NO_MA_ZONE_BREAK: "MA zone breakout pending",
    NO_MA_ZONE_RETEST: "MA zone retest pending",
    NO_ORB_BREAKOUT: "ORB breakout pending",
    NO_ORB_RETEST: "ORB retest pending",
    NO_WMA12_CLOSE_CROSS: "No fresh WMA12 close crossover",
    NO_EMA21_CLOSE_CROSS: "No fresh EMA21 close crossover",
    NO_FRESH_CROSSOVER: "No fresh crossover",
    WAIT_TREND_CONFIRMATION: "Trend confirmation pending",
    LOW_VOLUME: "Volume filter - low volume",
    WAIT_DATA: "Data unavailable",
    "WAIT DATA": "Data unavailable",
    WAIT_OBSTACLE: "Obstacle before required RR",
    NO_SIGNAL: "No signal",
    HOLD: "Position open",
    CONFLICT: "Conflicting signals",
    RISK_LIMIT: "Risk limit",
    INVALID_STOP: "INVALID_STOP"
  };
  const reasons = /* @__PURE__ */ new Set();
  const add = (code) => {
    if (code) reasons.add(labels2[code] ?? code.replaceAll("_", " "));
  };
  add(decision.reason);
  if (!ctx) {
    add("WAIT_DATA");
    return [...reasons];
  }
  if (!ctx.evaluated || decision.plan) return [...reasons];
  const { base, volume, signals, range, plan } = ctx;
  for (const level of decision.obstacles ?? []) add(level);
  for (const [key, state] of Object.entries(decision.checks ?? {})) {
    if (state === "FAIL" && key.startsWith("trend")) add(key.slice(5) + " trend confirmation pending");
    if (state === "WAIT DATA" && decision.reason === "WAIT_DATA") add(key + " data unavailable");
    if (state === "FAIL" && ["rsiFilter", "adxFilter", "vwapFilter", "avwapFilter", "cprFilter", "orbFilter"].includes(key))
      add("WAIT_" + key.slice(0, -6).toUpperCase());
  }
  if (!volume.pass) add(volume.state);
  for (const signal of signals) if (signal.action === "WAIT") add(signal.reason);
  if (base) {
    if (base.decision === "WAIT") add(base.reason);
    if (["MIXED", "CHOPPY", "WAIT DATA"].includes(base.market)) add(base.market);
    if (["BUY", "SELL"].includes(base.candidate) && base.market !== (base.candidate === "BUY" ? "BULLISH" : "BEARISH")) add("WAIT_TREND_CONFIRMATION");
    if (plan?.missing?.length) add("WAIT_DATA");
    if (plan?.status === "WAIT_OBSTACLE" || plan?.status === "WAIT_DATA" && plan.nearestObstacle?.rr < defaultObstacleRR) {
      add("WAIT_OBSTACLE");
      const kind = plan.side === "BUY" ? "Resistance" : "Support";
      for (const level of plan.targets) {
        if (level.rr >= defaultObstacleRR || !Number.isFinite(level.price)) continue;
        add(level.tf + " " + level.indicator + " " + kind + " " + level.price.toFixed(2));
      }
    }
  }
  if (range?.phase === "WAIT" && base) add("Breakout pending");
  if (base && ["BREAKOUT", "BREAKDOWN"].includes(range?.phase)) add("Retest pending");
  return [...reasons];
}
function alertPage629(decision, ctx, saved, settings) {
  const frame = settings.signalTf;
  const names = settings.strategies.map((id) => STRATEGIES_26.find((x) => x.id === id)?.name ?? id);
  const strategy = names.length ? names.join(" + ") : "WMA12 HIGH/LOW";
  const trade = progress629(decision, saved, ctx?.rows ?? [], frame, strategy);
  const active3 = decision.plan?.frame === frame;
  const fresh = ["BUY", "SELL"].includes(decision.action);
  const current = ctx?.bar.close;
  const candidate = decision.completedPlan ? null : ctx?.plan;
  const side = active3 ? decision.plan.side : candidate?.side;
  const potential = active3 ? decision.plan.entry : candidate?.entry;
  const stop = active3 ? decision.plan.stop : candidate?.sl;
  const next = active3 ? trade.targets.find((t) => !t.hit && t.rr <= decision.plan.rr) : candidate?.fixed?.find((t) => t.rr === settings.rr);
  const sign = side === "BUY" ? 1 : -1;
  const remaining = sign * (current - stop) > 0 && sign * (next?.price - current) > 0 ? (next.price - current) / (current - stop) : null;
  return {
    frame,
    strategy,
    ids: settings.strategies,
    trade,
    active: active3,
    fresh,
    current,
    action: decision.action,
    closed: ctx?.closed,
    reasons: waitReasons629(decision, ctx),
    opportunity: !ctx ? "WAIT DATA" : fresh ? (saved?.exit && saved.side === side && saved.frame === frame && saved.strategy === strategy ? "RE-ENTRY " : "FRESH ") + side : active3 ? "HOLD" : decision.completedPlan ? decision.action : "WAIT",
    confirmation: fresh ? "CONFIRMED" : active3 ? "OPEN" : decision.completedPlan ? "CLOSED" : ctx?.range?.phase ?? "WAIT",
    watch: ctx?.range?.phase === "WAIT" ? [ctx.range.low, ctx.range.high] : null,
    potential,
    stop,
    next,
    remaining,
    volume: ctx?.volumeStrength,
    adx: ctx?.adx,
    rsi: ctx?.rsi,
    support: Number.isFinite(ctx?.support) ? ctx.support : null,
    resistance: Number.isFinite(ctx?.resistance) ? ctx.resistance : null
  };
}
function entryPrices629(trade) {
  return [
    "Entry: " + trade.entry + " \u2022 " + formatIstTimestamp2(trade.closed),
    "Original SL: " + trade.stop,
    ...trade.targets.map((t) => "T" + t.rr + ": " + (Number.isFinite(t.price) ? t.price : "N/A"))
  ];
}
function scheduledReport629({ market = "BTCUSD", page, decision, previousAlert, charts, events, settings, tf, nowMs }) {
  const { frame, trade } = page;
  const { action, completedPlan, plan } = decision;
  const span = RESOLUTION_MS2[tf], slot = Math.floor(nowMs / span) * span;
  const entry = page.fresh && plan?.closed === page.closed && page.closed > slot - span && page.closed <= nowMs;
  const terminal = completedPlan && ["SL", "TARGET", "EXIT"].includes(action);
  const lines = [];
  let eventClose, headline;
  if (entry || terminal) {
    eventClose = decision.closed ?? plan.closed;
    headline = entry ? (page.opportunity.startsWith("RE-ENTRY") ? "CONFIRMED RE-ENTRY " : "FRESH ") + action : action === "SL" ? "STOP LOSS HIT" : action === "EXIT" ? "STRATEGY EXIT" : "TARGET HIT";
    lines.push(headline + (terminal ? " \u2022 " + completedPlan.side + " @ " + decision.price : "") + " \u2022 " + formatIstTimestamp2(eventClose));
    if (entry && decision.warning) lines.push("15m master trend warning \u2022 " + decision.warning);
  }
  if ((plan || terminal) && trade && trade.closed === (completedPlan ?? plan).closed) {
    const same = previousAlert?.closed === trade.closed && previousAlert.side === trade.side && previousAlert.frame === frame && previousAlert.entry === trade.entry;
    for (const t of trade.targets) {
      if (!t.hitAt || !same && t.hitAt <= slot - span || same && previousAlert.targets?.some((old) => old.rr === t.rr && old.hit)) continue;
      const label = "T" + t.rr + " HIT";
      headline ??= label;
      eventClose ??= slot;
      lines.push(label + " @ " + t.price + " \u2022 " + formatIstTimestamp2(t.hitAt));
    }
  }
  const retests = /* @__PURE__ */ new Map();
  if (settings.alerts.includes("retest")) for (const e of events) {
    if (e.close <= slot - span || e.close > nowMs || !settings.alertFrames.includes(e.frame)) continue;
    const match = /^RETEST_(BUY|SELL)\b|^(S\d+) [A-Z0-9_]*RETEST/.exec(e.message);
    if (!match) continue;
    const key = e.frame + " " + formatIstTimestamp2(e.close).slice(11, 16);
    if (!retests.has(key)) retests.set(key, /* @__PURE__ */ new Set());
    retests.get(key).add(match[1] ?? match[2]);
  }
  if (retests.size) {
    headline ??= action + " \u2022 CONFIRMED RETEST \u2022 INFORMATION ONLY";
    eventClose ??= slot;
    lines.push((entry ? "" : "INFORMATION ONLY \u2014 NOT ENTRY \u2022 ") + "CONFIRMED RETEST IST \u2022 " + [...retests].map(([k, v]) => k + " " + [...v].join("/")).join(", "));
  }
  const information = events.filter((e) => e.close > slot - span && e.close <= nowMs && (/^(?:ASSTRADES PRO \||WMA12 CLOSE CROSSOVER|BREAKOUT\b|BREAKDOWN\b|FAILED_)/.test(e.message) || /crossed (?:ABOVE|BELOW)\b| → /.test(e.message)) && !/^RETEST_(BUY|SELL)\b|RETEST_/.test(e.message));
  for (const e of information) {
    if (e.message.startsWith("WMA12 CLOSE CROSSOVER") || !lines.some((line) => line === e.message))
      lines.push("INFORMATION ONLY \u2014 " + e.frame + " \u2022 " + formatIstTimestamp2(e.close) + " \u2022 " + e.message);
  }
  const targetHit = lines.some((line) => /\bT[1-5] HIT\b/.test(line));
  const wmaCrossEvent = information.some((e) => /WMA12 CLOSE CROSSOVER/.test(e.message));
  const messages = [], photos = [];
  const grid3 = settings.charts && charts.find((c) => !c.mtfEvent && c.panels?.some((p) => groups[0].includes(p.tf)));
  if (grid3 && (settings.every5mStatus !== false || entry || terminal || targetHit || wmaCrossEvent || retests.size > 0)) {
    const heading = ["629 " + market, headline ?? action, formatIstTimestamp2(slot)].join(" \u2022 ");
    photos.push({ ...grid3, caption: (heading + "\n" + grid3.caption).slice(0, 1024) });
  }
  const mtfEvent = charts.find((c) => c.mtfEvent);
  if (mtfEvent && (entry || terminal || targetHit || wmaCrossEvent)) {
    const heading = ["629 " + market, "MTF EVENT", headline ?? "WMA12 CLOSE CROSSOVER", formatIstTimestamp2(slot)].join(" \u2022 ");
    photos.push({ ...mtfEvent, caption: (heading + "\n" + mtfEvent.caption).slice(0, 1024) });
  }
  if (!lines.length) {
    return {
      eventOnly: true,
      photoOnly: true,
      silent: !photos.length,
      messages,
      charts: photos,
      eventKey: tf + ":" + (slot - span) + ":PAGE1",
      eventClose: slot,
      fallback: ""
    };
  }
  const body = lines.join("\n");
  const summary = charts.find((c) => Array.isArray(c.summary));
  const closes = summary?.summary.map((p) => p.tf + " " + (Number.isFinite(p.closedAt) && Number.isFinite(p.close) ? p.close + " " + formatIstTimestamp2(p.closedAt).slice(5, 16) : "WAIT DATA " + (p.reason ?? ""))).join(" \u2022 ");
  const caption = ["629 " + market + " \u2022 " + frame, body, page.strategy, closes && "Candle closes IST \u2022 " + closes].filter(Boolean).join("\n");
  if (summary) photos.push({ ...summary, caption: caption.slice(0, 1024) });
  if (entry || terminal || targetHit) {
    const p = completedPlan ?? plan;
    const alertHeading = entry ? "SIGNAL ALERT \u2014 FRESH " + action + " \u2014 AUTO ORDERS OFF" : "TRADE MANAGEMENT ALERT \u2014 " + action + " \u2014 NOT A NEW ENTRY \u2014 AUTO ORDERS OFF";
    messages.push([
      alertHeading,
      "629 " + market + " \u2022 " + frame,
      ...lines,
      p.side === "BUY" ? "BUY / LONG" : "SELL / SHORT",
      page.strategy,
      ...entryPrices629(trade),
      ...action === "SL" ? [
        "Exit price: " + decision.price,
        "Final points: " + ((decision.price - p.entry) * (p.side === "BUY" ? 1 : -1)).toFixed(2)
      ] : [],
      "Exit target: T" + p.rr + " \u2022 Estimated net RR: 1:" + p.rr,
      "Auto orders OFF"
    ].join("\n"));
  } else if (information.length) {
    messages.push(["AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL", "629 " + market + " \u2022 MTF closed-candle events \u2022 INFORMATION ONLY", ...lines, "No entry authorized by these informational events."].join("\n"));
  }
  const eventKey = entry || terminal ? [frame, eventClose - RESOLUTION_MS2[frame], ...terminal ? [action] : []].join(":") : [tf, slot - span, "UPDATE"].join(":");
  return { eventOnly: true, silent: false, eventKey, eventClose, headline, body, messages, charts: photos, fallback: "" };
}
function telegramMonitor({ dataReasons = {}, market = "BTCUSD", automatic = false, alertLevels = [], previousAlert, histories, changes, nowMs, bundles, overlaysByFrame, vwapReference = commonVwap(histories["5m"] ?? [], nowMs), tf, settings: s, lastCloses = {}, previousPlan, baseDecision }) {
  let selectedEntry;
  if (previousPlan && STATUS_TFS.includes(previousPlan.frame)) {
    s = { ...s, signalTf: previousPlan.frame };
  }
  const marketPrice2 = (v) => Number.isFinite(v) ? v.toFixed(["XRPUSD", "SOLUSD"].includes(market) ? 4 : 2) : "WAIT DATA";
  const panels = [], summaryPanels = [], charts = [], lines = ["629 " + market + " \u2022 completed candles"], events = [];
  const session = sessionStudies({ ...histories, "1d": histories.annual ?? histories["1d"] }, nowMs);
  let pageContext;
  let decision = { action: "WAIT", reason: "WAIT_DATA", plan: previousPlan ?? null };
  const fastCloses = { ...lastCloses };
  const fresh = /* @__PURE__ */ __name((frame, ts) => ts + RESOLUTION_MS2[frame] > Math.floor(nowMs / RESOLUTION_MS2[tf]) * RESOLUTION_MS2[tf] - RESOLUTION_MS2[tf], "fresh");
  function change(e) {
    if (!e || !s.alertFrames.includes(e.tf) || !s.alerts.includes(e.pair ? "cross" : "status") || e.ts + RESOLUTION_MS2[e.tf] <= (lastCloses[e.tf] ?? 0)) return;
    const message = formatMtfEvent({ ...e, market: e.market ?? market });
    events.push({ frame: e.tf, close: e.ts + RESOLUTION_MS2[e.tf], message });
  }
  __name(change, "change");
  for (const e of changes) if (!fastFrames.includes(e.tf) && fresh(e.tf, e.ts)) change(e);
  for (const frame of /* @__PURE__ */ new Set([...s.frames, ...fastFrames, s.signalTf, ...s.alertFrames, ...s.summary ? STATUS_TFS : [], ...s.charts ? STATUS_TFS : []])) {
    const visible = s.frames.includes(frame) || s.charts, span = RESOLUTION_MS2[frame];
    const source = histories[frame];
    const rows = source?.at(-1)?.ts + span <= nowMs ? source : source?.filter((c2) => c2.ts + span <= nowMs);
    const issue = dataReasons[frame] ?? historyWait09(rows, span, Math.floor(nowMs / span) * span);
    if (issue) {
      dataReasons[frame] = issue;
      if (frame === s.signalTf) decision.reason = "WAIT DATA \u2014 " + issue;
      if (s.summary) summaryPanels.push({ tf: frame, missing: true, reason: issue });
      if (visible || automatic && s.charts) {
        lines.push(frame + " WAIT DATA \u2014 " + issue);
        panels.push({ tf: frame, missing: true, reason: issue });
      }
      continue;
    }
    const c = rows.at(-1), b = bundles?.get(frame) ?? applyCommonVwap(computeIndicatorBundle(rows), vwapReference, rows, span, nowMs);
    let first = fresh(frame, c.ts) && c.ts + span > (lastCloses[frame] ?? 0) ? rows.length - 1 : rows.length;
    if (fastFrames.includes(frame)) {
      const after = lastCloses[frame] ?? c.ts;
      const start = rows.findIndex((row) => row.ts + span > after);
      first = start < 0 ? rows.length : Math.max(200, start);
      if (start >= 0 && start < 200) {
        console.warn("ASSTRADES_REPLAY_HISTORY_LIMIT", frame);
        lines.push(frame + " \u2022 Incomplete history before indicator warmup");
      }
      for (let i = first; i < rows.length; i++) {
        change(statusTransition(market, statusAt(rows, frame, b, i - 1), statusAt(rows, frame, b, i)));
        for (const e of crossoversAt(market, frame, rows, b, i)) change(e);
      }
      fastCloses[frame] = Math.max(after, c.ts + span);
    }
    if (!visible && frame !== s.signalTf && !s.alertFrames.includes(frame) && !s.summary && !(automatic && s.charts)) continue;
    const o = { ...overlaysByFrame?.get(frame) ?? hlcOverlays(rows, b), ...studyLines(b) };
    const emit = /* @__PURE__ */ __name((i, message) => {
      const close2 = rows[i].ts + span;
      if (close2 > (lastCloses[frame] ?? 0)) events.push({ frame, close: close2, message });
    }, "emit");
    const enabled = s.alertFrames.includes(frame);
    const { state } = replayRange(rows, frame, b, o, (i, event) => {
      if (enabled && i >= first && s.alerts.includes(event.phase.startsWith("RETEST") ? "retest" : "break"))
        emit(i, event.phase + " " + fmt2(event.low) + " \u2013 " + fmt2(event.high) + " \u2022 close " + fmt2(rows[i].close) + " \u2022 " + s.indicators.map((k) => k + " " + fmt2(o[k]?.values[i])).join(" / "));
    });
    let signals = [];
    const selected = enabled && s.strategies.length ? strategyEvents(rows, b, s, first, emit, (list) => {
      signals = list;
    }) : null;
    const price = (k) => o[k].values.at(-1);
    const displaySeries = { VWAP_STANDARD: b.dailyVwap, AVWAP15M: b.avwap15m, AVWAP30M: b.avwap30m, AVWAP1H: b.avwap1h, AVWAP4H: b.avwap4h };
    const displayPrice = (k) => (displaySeries[k] ?? o[k]?.values)?.at(-1);
    const lineValues = s.indicators.map((indicator) => ({ indicator, price: displayPrice(indicator) })).filter((x) => Number.isFinite(x.price));
    const values = lineValues.map((x) => x.price);
    const above = values.filter((v) => c.close > v).length, below = values.filter((v) => c.close < v).length;
    const nearestSupports = lineValues.filter((x) => x.price < c.close).sort((a, b2) => b2.price - a.price).slice(0, 3);
    const nearestResistances = lineValues.filter((x) => x.price > c.close).sort((a, b2) => a.price - b2.price).slice(0, 3);
    const support = state?.low ?? nearestSupports[0]?.price ?? Math.max(...values.filter((v) => v < c.close));
    const resistance = state?.high ?? nearestResistances[0]?.price ?? Math.min(...values.filter((v) => v > c.close));
    let framePrimary;
    if (frame === s.signalTf) {
      const volumeGate = evaluateVolumeFilter({
        enabled: s.volumeFilter,
        maType: s.volumeMA,
        multiplier: s.multiplier,
        volume: c.volume,
        volSma20: b.volSma20.at(-2),
        volEma20: b.volEma20.at(-2)
      });
      const primary = selectedEntry ?? primaryEntry({ histories, tf: frame, nowMs, rr: s.rr, settings: s, bundle: b, overlays: o, bundles });
      framePrimary = primary;
      const permitted = primary.action === "BUY" ? s.buyEntry : primary.action === "SELL" ? s.sellEntry : true;
      const signal = enabled && permitted ? primary : null;
      decision = reportPlan({ market, rows, frame, nowMs, signal: first < rows.length && c.ts + span > (lastCloses[frame] ?? 0) ? signal : null, previous: previousPlan, atr: b.atr14.at(-1), rr: s.rr, signalOnly: true });
      decision.masterTrend = primary.masterTrend;
      decision.warning = primary.warning;
      if (primary.closeCrossover && s.alertFrames.includes(frame) && s.alerts.includes("cross") && first < rows.length)
        events.push({ frame, close: c.ts + span, message: "WMA12 CLOSE CROSSOVER " + primary.closeCrossover + " \u2022 information only \u2022 close " + fmt2(c.close) + " \u2022 WMA12C " + fmt2(o.WMA12C.values.at(-1)) });
      if (c.ts + span === Math.floor(nowMs / span) * span) fastCloses[frame] = c.ts + span;
      decision.checks = primary.checks;
      decision.rawCandidate = primary.rawCandidate;
      decision.obstacles = primary.obstacles;
      const closed = c.ts + span;
      if (closed === Math.floor(nowMs / span) * span) {
        const evaluated = first < rows.length && !!signal;
        const base = null;
        const plan = base?.captionPlan?.ts === c.ts && base.captionPlan.tf === frame ? base.captionPlan : null;
        const prices = [...values, state?.low, state?.high, ...alertLevels.map((x) => x.price)].filter(Number.isFinite);
        pageContext = {
          bar: c,
          closed,
          rows,
          range: state,
          signals,
          evaluated,
          base,
          plan,
          volume: volumeGate,
          volumeStrength: volumeStrength(rows, { tf: frame, nowMs }),
          adx: b.adx14.at(-1),
          rsi: b.rsi14.at(-1),
          support: Math.max(...prices.filter((v) => v < c.close)),
          resistance: Math.min(...prices.filter((v) => v > c.close))
        };
      }
      for (const name of automatic ? [] : s.images) {
        if (levelImages.includes(name)) {
          const values2 = levelStudy(name, session, { support, resistance });
          const entries = Object.entries(values2 ?? {}).filter(([, v]) => Number.isFinite(v));
          const description = entries.map(([key, v]) => key + " " + fmt2(v)).join(" \xB7 ") || "WAIT DATA";
          charts.push({
            tf: frame,
            study: name,
            candles: rows.slice(-60),
            closedAt: c.ts + span,
            levels: entries.map(([, v]) => v),
            missing: !entries.length,
            caption: name + " \u2022 " + frame + " \u2022 " + formatIstTimestamp2(c.ts + span) + "\n" + description
          });
          continue;
        }
        const series = { RSI14: b.rsi14, ADX14: b.adx14, ATR14: b.atr14, VOLUME: s.volumeMA === "SMA20" ? b.volSma20 : b.volEma20 }[name];
        const overlay = o[name];
        charts.push({
          tf: frame,
          candles: rows.slice(-60),
          closedAt: c.ts + span,
          volume: name === "VOLUME",
          study: name,
          plot: series?.slice(-60),
          caption: name + " \u2022 " + frame + " \u2022 " + formatIstTimestamp2(c.ts + span),
          overlays: overlay ? { [name]: { ...overlay, values: (displaySeries[name] ?? overlay.values).slice(-60), color: s.colors?.[name] ?? overlay.color, style: s.styles?.[name] ?? "solid", width: Math.min(5, s.widths[name] ?? 2) } } : {}
        });
      }
    }
    if (!visible && !s.summary) continue;
    const displayValues = [...keys, "AVWAP1H", "AVWAP4H"].map(displayPrice).filter(Number.isFinite);
    const displayAbove = displayValues.filter((v) => c.close > v).length, displayBelow = displayValues.filter((v) => c.close < v).length;
    const displayDirection = displayValues.length !== 8 ? "WAIT DATA" : displayAbove === 8 ? "LONG" : displayBelow === 8 ? "SHORT" : "MIXED";
    if (displayDirection === "WAIT DATA") {
      const missing = [["dailyVwap", 1440], ["avwap1h", 60], ["avwap4h", 240]].find(([k]) => !Number.isFinite(b[k]?.at(-1)));
      dataReasons[frame] = missing ? anchorWait09(histories["5m"], c.ts + span, missing[1]) ?? "INSUFFICIENT ANCHOR HISTORY" : "INSUFFICIENT INDICATOR WARM-UP";
      lines.push(frame + " WAIT DATA \u2014 " + dataReasons[frame]);
    }
    framePrimary ??= primaryEntry({ histories, tf: frame, nowMs: c.ts + span, rr: s.rr, settings: s, bundle: b, overlays: o });
    const eligible = enabled && (framePrimary.action === "BUY" ? s.buyEntry : framePrimary.action === "SELL" ? s.sellEntry : true);
    const display = chartStatus629({ frame, selected: frame === s.signalTf, decision, primary: framePrimary, settings: s, bar: c, span, lastClose: lastCloses[frame] ?? 0, eligible });
    const maTrend = chartMaTrend629(o);
    const latestCross = chartCrosses629(rows, o, span, latestMaCrosses(rows, b, span));
    const priceCrossText = latestCross.filter((e) => Number.isFinite(e.price) && Number.isFinite(e.value)).map((e) => (e.fresh ? "NEW " : "OLD ") + e.pair + " " + e.direction + " " + formatIstTimestamp2(e.closedAt) + " PRICE " + fmt2(e.price) + " LINE " + fmt2(e.value) + " DIFF " + fmt2(e.difference)).join(" | ");
    const directionOf = (events2) => !events2.length ? "N/A" : events2.every((e) => e.direction === "ABOVE") ? "BULL" : events2.every((e) => e.direction === "BELOW") ? "BEAR" : "MIXED";
    const crossDirection = directionOf(latestCross);
    const freshDirection = directionOf(latestCross.filter((e) => e.fresh));
    const historicalDirection = directionOf(latestCross.filter((e) => !e.fresh));
    if (s.summary) summaryPanels.push({ freshDirection, historicalDirection, crossDirection, freshCount: latestCross.filter((e) => e.fresh).length, plan: frame === s.signalTf ? decision.completedPlan ?? (["BUY", "SELL"].includes(decision.action) ? decision.plan : null) : null, eventPrice: frame === s.signalTf ? decision.price : null, tf: frame, closedAt: c.ts + span, close: c.close, above: displayAbove, below: displayBelow, total: displayValues.length, direction: displayDirection, ...display, maTrend, atr: s.atr ? b.atr14.at(-1) : null, phase: s.levels ? state?.phase : null, maValues: lineValues.map(({ indicator, price: price2 }) => ({ name: indicator, source: indicator.endsWith("H") ? "high" : indicator.endsWith("L") ? "low" : "close", price: price2 })), maSupport: nearestSupports[0] ? { name: nearestSupports[0].indicator, value: nearestSupports[0].price } : null, maResistance: nearestResistances[0] ? { name: nearestResistances[0].indicator, value: nearestResistances[0].price } : null, maStates: [...keys, "AVWAP1H", "AVWAP4H"].map((k) => {
      const v = displayPrice(k);
      return !Number.isFinite(v) ? "MISSING" : c.close > v ? "ABOVE" : c.close < v ? "BELOW" : "EQUAL";
    }) });
    if (!visible && !(automatic && s.charts)) continue;
    const volume = volumeStrength(rows, { tf: frame, nowMs });
    const baseline = (s.volumeMA === "SMA20" ? b.volSma20 : b.volEma20).at(-2);
    const sourceLabel = (name) => name.endsWith("H") ? "High source" : name.endsWith("L") ? "Low source" : name === "VWAPC" ? "Close-source daily VWAP" : "Close source";
    const details = [
      frame + " \u2022 " + formatIstTimestamp2(c.ts + RESOLUTION_MS2[frame]) + " \u2022 " + marketPrice2(c.close),
      "MA TREND: " + maTrend,
      "SIGNAL: " + display.signal + " / " + display.statusText,
      display.levelText,
      priceCrossText,
      s.master && "Master MA \u2022 price above " + displayAbove + " / below " + displayBelow + " of " + displayValues.length,
      s.indicators.map((k) => k + " [" + sourceLabel(k) + "] " + fmt2(displayPrice(k)) + (Number.isFinite(displayPrice(k)) ? c.close > displayPrice(k) ? " \u2191" : c.close < displayPrice(k) ? " \u2193" : " =" : "")).join(" \xB7 "),
      s.volume && "Volume " + fmt2(c.volume) + " " + (volume.status === "OK" ? fmt2(volume.ratio) + "\xD7 " + volume.strength : ""),
      "RSI14 " + fmt2(b.rsi14.at(-1)) + " \xB7 ADX14 " + fmt2(b.adx14.at(-1)) + " \xB7 " + s.volumeMA + " " + fmt2(baseline) + " \xD7 " + s.multiplier,
      s.atr && "ATR14 " + fmt2(b.atr14.at(-1)),
      s.levels && "Nearest three supports " + nearestSupports.map((x) => x.indicator + " " + fmt2(x.price) + " " + sourceLabel(x.indicator)).join(" / ") + " | nearest three resistances " + nearestResistances.map((x) => x.indicator + " " + fmt2(x.price) + " " + sourceLabel(x.indicator)).join(" / "),
      s.levels && "Support " + fmt2(support) + " / Resistance " + fmt2(resistance) + " \u2022 " + (state?.phase ?? "MA levels")
    ].filter(Boolean).join("\n");
    lines.push(details);
    if (frame === s.signalTf && decision.warning) lines.push("15m MASTER TREND WARNING \u2022 " + decision.warning);
    if (automatic && !s.charts) continue;
    panels.push({
      crosses: latestCross,
      detail: details,
      direction: maTrend,
      ...display,
      tf: frame,
      closedAt: c.ts + RESOLUTION_MS2[frame],
      close: c.close,
      above: displayAbove,
      below: displayBelow,
      total: displayValues.length,
      atr: s.atr ? b.atr14.at(-1) : null,
      phase: s.levels ? state?.phase : null,
      candles: rows.slice(-60),
      volume: s.volume,
      volumeLine: s.volume ? (s.volumeMA === "SMA20" ? b.volSma20 : b.volEma20).slice(-60) : void 0,
      volumeMA: s.volumeMA,
      volumeStrength: volume.status === "OK" ? volume.strength : null,
      volumeRatio: volume.status === "OK" ? volume.ratio : null,
      levels: s.levels ? [support, resistance].filter(Number.isFinite) : [],
      overlays: Object.fromEntries(s.indicators.filter((k) => o[k] && o[k].enabled !== false).map((k) => [k, { enabled: true, color: s.colors?.[k] ?? o[k].color, style: s.styles?.[k] ?? "solid", width: Math.min(5, s.widths[k] ?? 2), values: (displaySeries[k] ?? o[k].values).slice(-60) }]))
    });
  }
  if (s.charts) for (const group of [STATUS_TFS]) {
    const selected = group.map((t) => panels.find((p) => p.tf === t)).filter(Boolean);
    if (selected.length) charts.push({ panels: selected, compact: s.layout === "grid", caption: selected.map((p) => p.tf).join(" / ") + " \u2022 Closed candles IST\n" + selected.map((p) => p.missing ? p.tf + " WAIT DATA \u2014 " + dataReasons[p.tf] : p.tf + " \u2022 " + formatIstTimestamp2(p.closedAt) + " \u2022 " + marketPrice2(p.close) + " \u2022 MA " + p.above + "/" + p.below + (s.atr ? " \u2022 ATR " + fmt2(p.atr) : "") + " \u2022 " + (p.phase ?? "MA levels")).join("\n") });
  }
  const wmaCrossEvent = events.some((e) => /WMA12 CLOSE CROSSOVER/.test(e.message));
  const mtfEvent = !!decision.plan || pageContext?.evaluated && ["BUY", "SELL"].includes(decision.action) || ["SL", "TARGET", "EXIT"].includes(decision.action) || wmaCrossEvent;
  if (automatic && s.charts && mtfEvent) {
    const eventPanels = STATUS_TFS.map((frame) => panels.find((p) => p.tf === frame) ?? { tf: frame, missing: true });
    charts.push({ panels: eventPanels, compact: true, mtfEvent: true, caption: "629 " + market + " \u2022 MTF event \u2022 " + eventPanels.map((p) => p.tf).join(" / ") });
  }
  for (const grid3 of charts.filter((x) => x.panels)) {
    const notes = grid3.panels.filter((x) => !x.missing && dataReasons[x.tf]).map((x) => x.tf + " WAIT DATA \u2014 " + dataReasons[x.tf]);
    if (decision.reason === "INVALID_PRODUCT_DATA") notes.unshift("WAIT \u2014 INVALID PRODUCT DATA");
    if (notes.length) grid3.caption = (grid3.caption + "\n" + notes.join("\n")).slice(0, 1024);
  }
  const studies = studyText(session);
  const page = alertPage629(decision, pageContext, previousAlert, s);
  const retestEvent = events.some((e) => /\bRETEST\b|RETEST_/.test(e.message));
  if (s.summary && (s.manualStatus || ["BUY", "SELL", "EXIT", "SL", "TARGET"].includes(decision.action) || retestEvent || wmaCrossEvent)) charts.push({ page, summary: STATUS_TFS.map((tf2) => summaryPanels.find((p) => p.tf === tf2) ?? { tf: tf2, missing: true }), caption: "Master Summary\n" + studies });
  for (const chart of charts) {
    chart.market = market;
    const prefix = "629 " + market;
    if (!(chart.caption ?? "").startsWith(prefix)) {
      chart.caption = prefix + "\n" + (chart.caption ?? "");
    }
  }
  const close = histories[s.signalTf]?.findLast((c) => c.ts + RESOLUTION_MS2[s.signalTf] <= nowMs)?.ts + RESOLUTION_MS2[s.signalTf];
  const report = automatic ? scheduledReport629({ market, page, decision, previousAlert, charts, events, settings: s, tf, nowMs }) : reportParts({ market, page, strategies: s.strategies, decision, charts, events, frame: s.signalTf, nowMs: Number.isFinite(close) ? close : nowMs, details: lines.join("\n") });
  const triggers = events.sort((a, b) => a.close - b.close).map((e) => e.frame + " " + formatIstTimestamp2(e.close) + " \u2022 " + e.message);
  const fastEvents = events.filter((e) => fastFrames.includes(e.frame));
  const latest = fastEvents.at(-1);
  const fastSummary = latest ? fastEvents.length + " fast candle event(s) \u2022 " + latest.frame + " " + formatIstTimestamp2(latest.close) + " \u2022 " + latest.message : null;
  return { dataReasons, alertState: page.trade, report, decision, muted: quietTime(s, nowMs), charts, fastCloses, fastSummary, details: s.details, triggered: triggers.length > 0, text: [...s.strategies.length ? [s.strategies.join(" + ")] : [], s.signalTf + " \u2022 " + decision.action + " \u2022 " + (decision.reason ?? decision.price ?? ""), ...triggers, ...lines].join("\n\n") };
}
__name(telegramMonitor, "telegramMonitor");
function normalizeBackgroundSettings(input = {}) {
  const mode = input.mode ?? "STOP";
  if (!["STOP", "GITHUB_ACTIVE", "CLOUD_ACTIVE"].includes(mode)) throw Error("INVALID_MODE");
  const tf = input.tf ?? "15m";
  if (!["5m", "15m"].includes(tf)) throw Error("INVALID_TF");
  return { account: "ASSTRADES", mode, tf, researchOnly: true, autoOrders: false, liveDelivery: false };
}
__name(normalizeBackgroundSettings, "normalizeBackgroundSettings");
function backgroundSlot(settings, provider, nowMs = Date.now()) {
  const s = normalizeBackgroundSettings(settings);
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw Error("INVALID_TIME");
  if (s.mode === "STOP" || s.mode !== provider + "_ACTIVE") return null;
  const interval2 = s.tf === "5m" ? 3e5 : 9e5;
  return { account: s.account, tf: s.tf, slot: Math.floor(nowMs / interval2) * interval2 };
}
__name(backgroundSlot, "backgroundSlot");
function normalizeNotificationSettings(input = {}) {
  for (const k of ["automatic", "mobile", "telegram"]) if (input[k] !== void 0 && typeof input[k] !== "boolean") throw Error("INVALID_NOTIFICATION_SETTING");
  return { account: "ASSTRADES", automatic: input.automatic === true, mobile: input.mobile === true, telegram: input.telegram === true };
}
__name(normalizeNotificationSettings, "normalizeNotificationSettings");
function notificationChannels(settings, preferences, provider = "GITHUB") {
  if (!["GITHUB", "CLOUD"].includes(provider)) return { mobile: false, telegram: false };
  const p = normalizeNotificationSettings(preferences);
  const active22 = settings?.account === "ASSTRADES" && settings.mode === provider + "_ACTIVE" && settings.autoOrders === false && settings.researchOnly === true && settings.liveDelivery === false && p.automatic;
  return { mobile: !!(active22 && p.mobile), telegram: !!(active22 && p.telegram) };
}
__name(notificationChannels, "notificationChannels");
function backgroundStore(db) {
  if (!db || typeof db.prepare !== "function") throw Error("DB_REQUIRED");
  return {
    async readNotifications() {
      const r = await db.prepare("SELECT automatic,mobile,telegram FROM v12_notification_settings WHERE account='ASSTRADES'").first();
      return normalizeNotificationSettings({ automatic: r?.automatic === 1, mobile: r?.mobile === 1, telegram: r?.telegram === 1 });
    },
    async saveNotifications(input) {
      const s = normalizeNotificationSettings(input);
      await db.prepare("INSERT INTO v12_notification_settings(account,automatic,mobile,telegram) VALUES('ASSTRADES',?,?,?) ON CONFLICT(account) DO UPDATE SET automatic=excluded.automatic,mobile=excluded.mobile,telegram=excluded.telegram").bind(+s.automatic, +s.mobile, +s.telegram).run();
      return s;
    },
    async read() {
      const r = await db.prepare("SELECT mode,tf FROM v10_background_settings WHERE account='ASSTRADES'").first();
      return normalizeBackgroundSettings(r ?? {});
    },
    async save(input, now = Date.now()) {
      const s = normalizeBackgroundSettings(input);
      await db.prepare("UPDATE v10_background_settings SET mode=?,tf=?,updated_at=? WHERE account='ASSTRADES'").bind(s.mode, s.tf, now).run();
      return s;
    },
    async claim(provider, now = Date.now()) {
      const s = await this.read(), slot = backgroundSlot(s, provider, now);
      if (!slot) return false;
      const r = await db.prepare("INSERT OR IGNORE INTO v10_background_claims(account,tf,slot,provider) SELECT account,tf,?,? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?").bind(slot.slot, provider, s.mode, s.tf).run();
      return r.success === true && r.meta?.changes === 1;
    },
    async claimEvent(id, now = Date.now()) {
      if (typeof id !== "string" || !id.length || id.length > 512) throw Error("INVALID_EVENT");
      const r = await db.prepare("INSERT OR IGNORE INTO v10_background_events(account,event_id,created_at) VALUES ('ASSTRADES',?,?)").bind(id, now).run();
      return r.success === true && r.meta?.changes === 1;
    }
  };
}
__name(backgroundStore, "backgroundStore");
async function readMonitor(env) {
  let row;
  try {
    row = await env.CONTROL_DB.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").first();
  } catch (e) {
    if (!String(e.message).includes("no such table: v15_monitor_settings")) throw e;
  }
  return monitorSettings(row?.payload ?? env.ASSTRADES_ALERT_SETTINGS);
}
__name(readMonitor, "readMonitor");
async function monitorApi(request, env) {
  const reply = /* @__PURE__ */ __name((data, status = 200) => Response.json(data, { status }), "reply");
  const db = env.CONTROL_DB;
  if (!db) return reply({ ok: false }, 503);
  if (request.method === "POST") {
    const raw = await request.text();
    if (raw.length > 8192) return reply({ ok: false }, 413);
    let settings, telegram2, mobile2, interval2;
    try {
      const input = JSON.parse(raw);
      interval2 = input.interval;
      if (interval2 !== void 0 && !["5m", "15m"].includes(interval2)) throw Error();
      telegram2 = input.telegram;
      mobile2 = input.mobile;
      if (mobile2 !== void 0 && typeof mobile2 !== "boolean") throw Error();
      if (typeof telegram2 !== "boolean" || !input.settings) throw Error();
      settings = monitorSettings(JSON.stringify(input.settings));
      const prior = await readMonitor(env);
      for (const key of Object.keys(prior)) if (!Object.hasOwn(input.settings, key)) settings[key] = prior[key];
    } catch {
      return reply({ ok: false }, 400);
    }
    await db.batch([
      db.prepare("INSERT INTO v15_monitor_settings(account,payload) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET payload=excluded.payload").bind(JSON.stringify(settings)),
      db.prepare("INSERT INTO v12_notification_settings(account,telegram) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET telegram=excluded.telegram").bind(+telegram2),
      ...interval2 === void 0 ? [] : [db.prepare("UPDATE v10_background_settings SET tf=?,updated_at=? WHERE account='ASSTRADES' AND tf<>?").bind(interval2, Date.now(), interval2)],
      ...mobile2 === void 0 ? [] : [db.prepare("UPDATE v12_notification_settings SET mobile=? WHERE account='ASSTRADES'").bind(+mobile2)]
    ]);
  } else if (request.method !== "GET") return reply({ ok: false }, 405);
  const { telegram, mobile } = await backgroundStore(db).readNotifications();
  return reply({ ok: true, interval: (await backgroundStore(db).read()).tf, settings: await readMonitor(env), telegram, mobile });
}
__name(monitorApi, "monitorApi");
var ttl = 30 * 6e4;
var active = "EXISTS(SELECT 1 FROM v10_background_settings b JOIN v12_notification_settings n ON n.account=b.account WHERE b.account='ASSTRADES' AND b.mode='CLOUD_ACTIVE' AND b.tf=v16_telegram_outbox.tf AND n.automatic=1 AND n.telegram=1)";
async function hasOutbox(db) {
  return !!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='v16_telegram_outbox'").first();
}
function matchesTelegramMarket(market, report) {
  if (!MARKETS.includes(market)) return false;
  const labelled = (text) => {
    if (typeof text !== "string") return false;
    const symbols = text.toUpperCase().match(/\b[A-Z0-9]+USD\b/g) ?? [];
    return symbols.length > 0 && symbols.every((symbol) => symbol === market);
  };
  return Array.isArray(report?.messages) && report.messages.every(labelled) && Array.isArray(report.charts) && report.charts.every((c) => c?.market === market && labelled(c.caption));
}
function enqueue(db, s, report) {
  if (!matchesTelegramMarket(s.market, report)) throw Error("MARKET_MISMATCH");
  const key = report.eventKey ?? s.tf + ":" + s.candleTs;
  const id = "ASSTRADES-V10:" + s.market + ":" + key + ":report";
  return db.prepare(`INSERT INTO v16_telegram_outbox(account,id,tf,created,due,state,payload)
 SELECT 'ASSTRADES',?,?,?,?,'READY',? FROM v10_latest_snapshot
 WHERE account='ASSTRADES' AND market=? AND tf=? AND generated_at=?
 ON CONFLICT(id) DO NOTHING`).bind(id, s.tf, s.generatedAt, s.generatedAt, JSON.stringify(report), s.market, s.tf, s.generatedAt);
}
async function drain(db, transport, now = Date.now(), env = {}) {
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const result = (status) => ({ channel: "telegram", status });
  await run("DELETE FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('DONE','FAILED') AND created<?", now - 864e5);
  await run("UPDATE v16_telegram_outbox SET state='UNCERTAIN',payload='' WHERE account='ASSTRADES' AND state='SENDING' AND due<?", now - 12e4);
  await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND state='READY' AND created<?", now - ttl);
  const settings = await readMonitor({ ...env, CONTROL_DB: db });
  if (quietTime(settings, now)) return result("MUTED");
  if (!settings.markets.length) return result("MUTED");
  const allowed = settings.markets.map(() => "id LIKE ?").join(" OR ");
  const row = await db.prepare(`SELECT * FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state='READY'
  AND due<=? AND (${allowed}) AND ${active} ORDER BY created LIMIT 1`).bind(now, ...settings.markets.map((m) => "ASSTRADES-V10:" + m + ":%")).first();
  if (!row) return result("EMPTY");
  const { id } = row;
  const job = JSON.parse(row.payload), client = telegramClient(transport);
  if (!matchesTelegramMarket(id.split(":")[1], job)) return result("MARKET_MISMATCH");
  const parts = [...job.messages, ...job.charts];
  if (row.fallback || row.part >= parts.length) {
    await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=?", id, row.part);
    return result("FAILED");
  }
  let verified = false;
  for (let i = row.part; i < parts.length; i++) {
    const photo = typeof parts[i] !== "string";
    const claim = await run(`UPDATE v16_telegram_outbox SET state='SENDING',due=? WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=? AND due<=? AND ${active}`, now, id, i, now);
    if (!claim.meta.changes) return result("SKIPPED");
    let state = "READY", next = i + 1, attempts = 0, due = now;
    try {
      if (!verified) {
        await client.verify();
        verified = true;
      }
      const msg = photo ? await client.photo(parts[i]) : await client.text(parts[i]);
      if (!confirmed(msg, photo)) throw Object.assign(Error("NO_RECEIPT"), { uncertain: true });
    } catch (e) {
      if (e.uncertain) state = "UNCERTAIN";
      else if (e.retry && (i !== row.part || row.attempts < 2)) {
        attempts = i === row.part ? row.attempts + 1 : 1;
        next = i;
        due = now + Math.max(3e4 * 2 ** attempts, e.delay || 0);
      } else state = "FAILED";
    }
    if (state === "FAILED" || state === "UNCERTAIN") next = i;
    if (state === "READY" && next >= parts.length) state = "DONE";
    const saved = await run(`UPDATE v16_telegram_outbox SET state=?,part=?,attempts=?,due=?,fallback=0,payload=CASE WHEN ?='READY' THEN payload ELSE '' END
   WHERE account='ASSTRADES' AND id=? AND state='SENDING' AND part=?`, state, next, attempts, due, state, id, i);
    if (!saved.meta.changes) return result("UNCERTAIN");
    if (state !== "READY") return result(state === "DONE" ? "SENT" : state);
    if (next === i) return result("RETRY");
  }
  return result("EMPTY");
}
async function snapshotApi(request, env, provider = "GITHUB", expectedGeneration, report) {
  if (!["GITHUB", "CLOUD"].includes(provider)) return Response.json({ ok: false }, { status: 400 });
  const url = new URL(request.url), origin22 = request.headers.get("Origin"), allowed = "https://asstrades-ship-it.github.io";
  const headers = { "Cache-Control": "no-store", "Vary": "Origin" };
  if (origin22 === allowed) headers["Access-Control-Allow-Origin"] = allowed;
  const json = /* @__PURE__ */ __name((body, status = 200) => Response.json(body, { status, headers }), "json");
  if (origin22 && origin22 !== allowed) return json({ ok: false }, 403);
  if (!env.CONTROL_DB) return json({ ok: false }, 503);
  const db = env.CONTROL_DB;
  try {
    if (request.method === "GET") {
      const tf = url.searchParams.get("tf"), market = url.searchParams.get("market") ?? "BTCUSD";
      if (!MARKETS.includes(market)) return json({ ok: false }, 400);
      if (!["5m", "15m"].includes(tf)) return json({ ok: false }, 400);
      const row = await db.prepare("SELECT payload FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=? AND generated_at>=?").bind(market, tf, Date.now() - 9e5).first();
      const stored = row ? JSON.parse(row.payload) : null;
      if (stored?.account !== "ASSTRADES" || stored.market !== market || stored.tf !== tf || stored.autoOrders !== false || stored.researchOnly !== true || stored.liveDelivery !== false)
        return json({ ok: false, error: "WAIT_DATA" }, 404);
      return json(stored);
    }
    if (request.method !== "POST") return json({ ok: false }, 405);
    if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return json({ ok: false }, 401);
    const raw = await request.text();
    if (raw.length > 2e5) return json({ ok: false }, 413);
    const s = JSON.parse(raw), now = Date.now(), span = { "5m": 3e5, "15m": 9e5 }[s.tf];
    if (s.version !== 1 || s.account !== "ASSTRADES" || !MARKETS.includes(s.market) || !span || s.researchOnly !== true || s.autoOrders !== false || s.liveDelivery !== false || !Number.isFinite(s.price) || !Number.isInteger(s.candleTs) || s.candleTs % span !== 0 || s.candleTs + span > now || now - s.candleTs > span * 3 || !Number.isInteger(s.generatedAt) || s.generatedAt > now || now - s.generatedAt > 9e5) return json({ ok: false, error: "INVALID_SNAPSHOT" }, 400);
    const fields = ["version", "account", "market", "tf", "candleTs", "generatedAt", "price", "marketZone", "signal", "plans", "ranges", "changes", "summary", "mtfSummary", "chart", "researchOnly", "autoOrders", "liveDelivery"];
    if (s.fastCloses) fields.push("fastCloses", "alertState", "entryFrame", "entryStrategies", "entryChecks", "researchPlan", "finalDecision");
    const guard = expectedGeneration === void 0 ? "" : ` AND (SELECT generated_at FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?) IS ?`;
    const args = expectedGeneration === void 0 ? [] : [s.market, s.tf, expectedGeneration];
    const payload = JSON.stringify(Object.fromEntries(fields.filter((k) => Object.hasOwn(s, k)).map((k) => [k, s[k]])));
    const publish = db.prepare("INSERT INTO v10_latest_snapshot(account,market,tf,candle_ts,generated_at,payload) SELECT 'ASSTRADES',?,?,?,?,? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?" + guard + " ON CONFLICT(account,market,tf) DO UPDATE SET candle_ts=excluded.candle_ts,generated_at=excluded.generated_at,payload=excluded.payload WHERE excluded.candle_ts>v10_latest_snapshot.candle_ts OR (excluded.candle_ts=v10_latest_snapshot.candle_ts AND excluded.generated_at>v10_latest_snapshot.generated_at)").bind(s.market, s.tf, s.candleTs, s.generatedAt, payload, provider + "_ACTIVE", s.tf, ...args);
    const r = report && provider === "CLOUD" ? (await db.batch([publish, enqueue(db, s, report)]))[0] : await publish.run();
    return r.meta?.changes === 1 ? json({ ok: true }) : json({ ok: false, error: "STOPPED_OR_STALE" }, 409);
  } catch {
    return json({ ok: false, error: "SNAPSHOT_FAILED" }, 400);
  }
}
__name(snapshotApi, "snapshotApi");
async function pushSubscriptionApi(request, env) {
  const origin22 = request.headers.get("Origin");
  const allowed = "https://asstrades-ship-it.github.io";
  const headers = { "Cache-Control": "no-store", "Vary": "Origin" };
  if (origin22 === allowed) Object.assign(headers, { "Access-Control-Allow-Origin": allowed, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" });
  const json = /* @__PURE__ */ __name((data, status = 200) => Response.json(data, { status, headers }), "json");
  if (origin22 && origin22 !== allowed) return json({ ok: false, error: "ORIGIN_DENIED" }, 403);
  if (request.method === "OPTIONS") return origin22 === allowed ? new Response(null, { status: 204, headers }) : json({ ok: false }, 403);
  if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  if (!env.CONTROL_DB) return json({ ok: false, error: "DB_UNAVAILABLE" }, 503);
  try {
    const db = env.CONTROL_DB;
    if (request.method === "GET" && new URL(request.url).pathname === "/background/push-subscription" && new URL(request.url).searchParams.get("check") === "crypto") {
      const row = await db.prepare("SELECT subscription_json,enabled FROM v10_push_subscription WHERE account='ASSTRADES'").first();
      if (row?.enabled !== 1) return json({ ok: false, error: "NO_ACTIVE_SUBSCRIPTION" }, 409);
      const send = workerWebPush(env, { fetchFn: async () => new Response(null, { status: 201 }) });
      try {
        await send(JSON.parse(row.subscription_json), "TEST");
      } catch (e) {
        return json({ ok: false, error: ["INVALID_PUSH_ENDPOINT", "INVALID_PUSH_KEYS", "PUSH_EXPIRED", "PUSH_ENCRYPTION", "VAPID_PAIR_INVALID"].includes(e.message) ? e.message : "INVALID_SUBSCRIPTION" }, 422);
      }
      return json({ ok: true, crypto: true, transportTested: false });
    }
    if (request.method === "GET" && new URL(request.url).pathname === "/background/push-subscription" && new URL(request.url).searchParams.get("key") === "public") {
      const publicKey = env.VAPID_PUBLIC_KEY?.trim();
      if (!/^[A-Za-z0-9_-]{87}$/.test(publicKey) || atob(publicKey.replace(/-/g, "+").replace(/_/g, "/") + "=").charCodeAt(0) !== 4)
        return json({ ok: false, error: "VAPID_NOT_CONFIGURED" }, 503);
      const privateKey = env.VAPID_PRIVATE_KEY?.trim();
      if (!/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return json({ ok: false, error: "VAPID_NOT_CONFIGURED" }, 503);
      try {
        const raw2 = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
        const b64 = (a) => btoa(String.fromCharCode(...a)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
        const algo = { name: "ECDSA", namedCurve: "P-256" }, params = { name: "ECDSA", hash: "SHA-256" };
        const sign = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: b64(raw2.slice(1, 33)), y: b64(raw2.slice(33)), d: privateKey }, algo, false, ["sign"]);
        const verify = await crypto.subtle.importKey("raw", raw2, algo, false, ["verify"]);
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const signature = await crypto.subtle.sign(params, sign, challenge);
        if (!await crypto.subtle.verify(params, verify, signature, challenge)) throw Error();
      } catch {
        return json({ ok: false, error: "VAPID_PAIR_INVALID" }, 503);
      }
      return json({ ok: true, account: "ASSTRADES", publicKey });
    }
    if (new URL(request.url).pathname === "/background/push-subscription/transport") {
      if (origin22) return json({ ok: false, error: "SERVER_ONLY" }, 403);
      if (request.method !== "GET") return json({ ok: false }, 405);
      const row = await db.prepare("SELECT subscription_json,enabled FROM v10_push_subscription WHERE account='ASSTRADES'").first();
      return json({ ok: true, account: "ASSTRADES", enabled: row?.enabled === 1, ...row?.enabled === 1 ? { subscription: JSON.parse(row.subscription_json) } : {} });
    }
    if (new URL(request.url).pathname !== "/background/push-subscription") return json({ ok: false }, 404);
    if (request.method === "GET") {
      const row = await db.prepare("SELECT enabled,updated_at FROM v10_push_subscription WHERE account='ASSTRADES'").first();
      return json({ ok: true, account: "ASSTRADES", registered: !!row, enabled: row?.enabled === 1 });
    }
    if (request.method !== "POST") return json({ ok: false }, 405);
    const raw = await request.text();
    if (raw.length > 8192) return json({ ok: false, error: "TOO_LARGE" }, 413);
    const b = JSON.parse(raw);
    if (b.account !== "ASSTRADES") return json({ ok: false, error: "ACCOUNT_MISMATCH" }, 400);
    if (b.enabled === true && !b.subscription) {
      const result = await db.prepare("UPDATE v10_push_subscription SET enabled=1,updated_at=? WHERE account='ASSTRADES'").bind(Date.now()).run();
      return result.meta.changes === 1 ? json({ ok: true, enabled: true }) : json({ ok: false, error: "REGISTER_FIRST" }, 409);
    }
    if (b.enabled === false && !b.subscription) {
      await db.prepare("UPDATE v10_push_subscription SET enabled=0,updated_at=? WHERE account='ASSTRADES'").bind(Date.now()).run();
      return json({ ok: true, enabled: false });
    }
    const s = b.subscription, u = new URL(s.endpoint);
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash || !["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(u.hostname)) throw Error("INVALID_ENDPOINT");
    for (const [k, n] of [["p256dh", 65], ["auth", 16]]) {
      const v = s.keys?.[k];
      if (typeof v !== "string" || !/^[A-Za-z0-9_-]+$/.test(v) || atob(v.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(v.length / 4) * 4, "=")).length !== n) throw Error("INVALID_KEY");
    }
    const payload = JSON.stringify({ endpoint: u.href, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });
    await db.prepare("INSERT INTO v10_push_subscription(account,subscription_json,enabled,updated_at) VALUES ('ASSTRADES',?,0,?) ON CONFLICT(account) DO UPDATE SET subscription_json=excluded.subscription_json,enabled=0,updated_at=excluded.updated_at").bind(payload, Date.now()).run();
    return json({ ok: true, registered: true, enabled: false });
  } catch {
    return json({ ok: false, error: "REGISTRATION_FAILED" }, 400);
  }
}
__name(pushSubscriptionApi, "pushSubscriptionApi");
function cloudReadiness(env = {}) {
  const present = /* @__PURE__ */ __name((k) => typeof env[k] === "string" && env[k].trim().length > 0, "present");
  const checks = { database: typeof env.CONTROL_DB?.prepare === "function", controlToken: present("CONTROL_TOKEN") && env.CONTROL_TOKEN.length >= 32, cronToken: present("CF_CRON_TOKEN"), telegram: present("TELEGRAM_BOT_TOKEN") && present("TELEGRAM_CHAT_ID"), webPush: present("VAPID_PUBLIC_KEY") && present("VAPID_PRIVATE_KEY"), scanEnabled: env.CLOUD_SCAN_READY === "true", deliveryEnabled: env.CLOUD_DELIVERY_READY === "true", cronEnabled: env.CLOUD_CRON_READY === "true" };
  return { account: "ASSTRADES", checks, configured: Object.values(checks).every(Boolean), deliveryVerified: false, autoOrders: false };
}
__name(cloudReadiness, "cloudReadiness");
var schedulesByTf = { "5m": "2-59/5 * * * *", "15m": "2,17,32,47 * * * *" };
async function cloudCronControl(env, enabled, { fetchFn = fetch, tf = "5m" } = {}) {
  const cron = schedulesByTf[tf];
  if (!cron) throw Error("INVALID_TF");
  if (typeof enabled !== "boolean") throw Error("INVALID_CRON_SETTING");
  if (enabled && env.CLOUD_SCAN_READY !== "true") throw Error("SCANNER_NOT_READY");
  if (!env.CF_CRON_TOKEN) throw Error("CRON_TOKEN_REQUIRED");
  const url = "https://api.cloudflare.com/client/v4/accounts/0be91e3375cc677d3efbb96d8f97d4a5/workers/scripts/629/schedules";
  async function call(method, body) {
    const r = await fetchFn(url, { method, headers: { Authorization: "Bearer " + env.CF_CRON_TOKEN, "Content-Type": "application/json" }, body: body === void 0 ? void 0 : JSON.stringify(body), redirect: "error" });
    const data = await r.json();
    if (!r.ok || data.success !== true) throw Error("CRON_API_FAILED");
    return data.result;
  }
  __name(call, "call");
  const before = await call("GET");
  if (!Array.isArray(before?.schedules) || before.schedules.some((s) => !Object.values(schedulesByTf).includes(s.cron))) throw Error("UNMANAGED_CRON_PRESENT");
  await call("PUT", enabled ? [{ cron }] : []);
  const after = await call("GET");
  if (!Array.isArray(after?.schedules) || after.schedules.length !== (enabled ? 1 : 0) || after.schedules.some((s) => s.cron !== cron)) throw Error("CRON_READBACK_MISMATCH");
  return { configured: enabled, propagationPending: true };
}
__name(cloudCronControl, "cloudCronControl");
async function cloudCronApi(request, env, { control = cloudCronControl } = {}) {
  const json = /* @__PURE__ */ __name((data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } }), "json");
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return json({ ok: false }, 401);
  try {
    const body = await request.json();
    if (typeof body.enabled !== "boolean") return json({ ok: false, error: "INVALID_SETTING" }, 400);
    const store = backgroundStore(env.CONTROL_DB);
    const current = await store.read();
    if (body.enabled) {
      if (env.CLOUD_SCAN_READY !== "true" || env.CLOUD_DELIVERY_READY !== "true" || env.CLOUD_CRON_READY !== "true") return json({ ok: false, error: "NOT_READY" }, 409);
      if (current.mode !== "CLOUD_ACTIVE") return json({ ok: false, error: "CLOUD_MODE_REQUIRED" }, 409);
    } else if (current.mode === "CLOUD_ACTIVE") {
      await store.save({ mode: "STOP", tf: current.tf });
    }
    const result = await control(env, body.enabled, { tf: current.tf });
    return json({ ok: true, ...result });
  } catch {
    return json({ ok: false, error: "CRON_CONTROL_FAILED" }, 503);
  }
}
__name(cloudCronApi, "cloudCronApi");
var hex = /* @__PURE__ */ __name((b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(""), "hex");
var hash = /* @__PURE__ */ __name(async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), "hash");
async function deviceAuthorization(request, env, path) {
  const bearer = request.headers.get("Authorization") || "";
  const master = typeof env.CONTROL_TOKEN === "string" && env.CONTROL_TOKEN.length >= 32 && bearer === "Bearer " + env.CONTROL_TOKEN;
  const db = env.CONTROL_DB, now = Date.now();
  const reply = /* @__PURE__ */ __name((data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } }), "reply");
  if (path === "/background/device-session" && request.method === "POST" && master) {
    const token2 = "device_" + hex(crypto.getRandomValues(new Uint8Array(32))), expires = now + 7 * 864e5;
    await db.prepare("DELETE FROM v12_device_sessions WHERE expires_at<=?").bind(now).run();
    await db.prepare("INSERT INTO v12_device_sessions(token_hash,expires_at) VALUES(?,?)").bind(await hash(token2), expires).run();
    return { response: reply({ ok: true, token: token2, expires }) };
  }
  if (master && path !== "/background/device-session") return { allowed: true };
  const token = bearer.slice(7);
  if (!/^device_[a-f0-9]{64}$/.test(token) || !bearer.startsWith("Bearer ")) return { allowed: false };
  const digest = await hash(token);
  if (path === "/background/device-session" && request.method === "DELETE") {
    await db.prepare("DELETE FROM v12_device_sessions WHERE token_hash=?").bind(digest).run();
    return { response: reply({ ok: true }) };
  }
  if (!["/background/monitor", "/background/settings", "/background/notifications"].includes(path)) return { allowed: false };
  const row = await db.prepare("SELECT expires_at FROM v12_device_sessions WHERE token_hash=? AND expires_at>?").bind(digest, now).first();
  return { allowed: !!row };
}
__name(deviceAuthorization, "deviceAuthorization");
async function backgroundControlApi(request, env) {
  const json = /* @__PURE__ */ __name((data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } }), "json");
  const path = new URL(request.url).pathname;
  if (path === "/background/readiness") {
    if (request.method !== "GET") return json({ ok: false }, 405);
    if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return json({ ok: false }, 401);
    return json({ ok: true, ...cloudReadiness(env) });
  }
  if (path === "/background/cron") return cloudCronApi(request, env);
  if (path !== "/background/monitor" && path !== "/background/settings" && path !== "/background/claim" && path !== "/background/notifications" && path !== "/background/device-session") return json({ ok: false }, 404);
  if (!env.CONTROL_DB) return json({ ok: false, error: "DB_UNAVAILABLE" }, 503);
  const store = backgroundStore(env.CONTROL_DB);
  try {
    const auth = await deviceAuthorization(request, env, path);
    if (auth.response) return auth.response;
    if (!auth.allowed) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
    if (path === "/background/monitor") return await monitorApi(request, env);
    if (path === "/background/settings" && request.method === "GET") return json({ ok: true, settings: await store.read() });
    if (path === "/background/notifications" && request.method === "GET") return json({ ok: true, preferences: await store.readNotifications() });
    if (request.method !== "POST") return json({ ok: false }, 405);
    const body = await request.json();
    if (path === "/background/notifications") return json({ ok: true, preferences: await store.saveNotifications(body) });
    if (path === "/background/settings") return json({ ok: true, settings: await store.save(body) });
    if (!["GITHUB", "CLOUD"].includes(body.provider)) return json({ ok: false, error: "INVALID_PROVIDER" }, 400);
    return json({ ok: true, claimed: await store.claim(body.provider), researchOnly: true, liveDelivery: false, autoOrders: false });
  } catch {
    return json({ ok: false, error: "CONTROL_REQUEST_FAILED" }, 400);
  }
}
__name(backgroundControlApi, "backgroundControlApi");
function buildEventIdentity({ market, strategy, timeframe, eventType, candleTs }) {
  return `${String(market).toUpperCase()}|${String(strategy).toUpperCase()}|${String(timeframe)}|${String(eventType).toUpperCase()}|${Number(candleTs)}`;
}
__name(buildEventIdentity, "buildEventIdentity");
async function executePortableScanner({ env = {}, fetchFn = fetch, nowMs = Date.now() } = {}) {
  const stopped = /* @__PURE__ */ __name((reason) => ({ ok: true, scanned: false, mode: "STOP_ALL", reason, liveTelegramDispatched: false }), "stopped");
  if (env.REQUESTED_MODE !== "GITHUB_ACTIVE" || env.DRY_RUN !== "false" || env.INDEPENDENT_RESEARCH !== "true" || env.ACCOUNT_ISOLATION_ID !== "ASSTRADES") return stopped("DRY_RUN_OR_DISABLED");
  if (env.TELEGRAM_LIVE !== "false" || env.AUTO_ORDERS !== "false") return stopped("SAFETY_LOCK");
  const select = /* @__PURE__ */ __name((key, allowed, fallback) => {
    const a = env[key] ? env[key].split(",").map((x) => x.trim()) : fallback;
    if (!a.length || a.some((x) => !allowed.includes(x))) throw Error("INVALID_" + key);
    return [...new Set(a)];
  }, "select");
  try {
    const markets = select("SCAN_MARKETS", MARKETS, ["BTCUSD"]), tfs = select("SCAN_TIMEFRAMES", BACKGROUND_TIMEFRAMES, ["15m"]), strategies = select("SCAN_STRATEGIES", STRATEGIES_26.map((x) => x.id), ["S01"]);
    const events = /* @__PURE__ */ new Map(), results = [];
    for (const market of markets) for (const tf of tfs) {
      try {
        const span = RESOLUTION_MS2[tf], end = Math.floor(nowMs / span) * span;
        const url = new URL("/v2/history/candles", INFRASTRUCTURE.deltaIndiaApiBase);
        for (const [k, v] of Object.entries({ symbol: market, resolution: tf, start: (end - 260 * span) / 1e3, end: end / 1e3 })) url.searchParams.set(k, String(v));
        const response = await fetchFn(url.toString(), { signal: AbortSignal.timeout(15e3) });
        if (!response.ok) throw Error("UPSTREAM_HTTP_" + response.status);
        const body = await response.json();
        if (!Array.isArray(body.result)) throw Error("INVALID_RESPONSE");
        const rows = body.result.map((c) => ({ ...c, ts: Number(c.time) * (Number(c.time) < 1e12 ? 1e3 : 1) })).sort((a, b) => a.ts - b.ts).filter((c) => c.ts < end);
        const data = validateCandles2(rows, { timeframe: tf, nowMs });
        if (!data.ok) throw Error(data.reason);
        if (data.candles.length < 200) throw Error("INSUFFICIENT_WARMUP");
        const candles = data.candles, i = candles.length - 1, bundle = computeIndicatorBundle(candles);
        for (const strategy of strategies) {
          let retestState = null;
          if (["S05", "S06", "S24"].includes(strategy)) for (let j = 1; j <= i; j++) {
            const level = strategy === "S05" ? bundle.wma12[j] : strategy === "S06" ? bundle.ema21[j] : Math.max(bundle.wma12[j], bundle.ema21[j]);
            if (Number.isFinite(level)) retestState = stepRetestState(retestState, candles[j], level, retestState?.direction);
          }
          const sig = evaluateStrategySignal(strategy, { i, candles, ...bundle, orb: bundle.orbByIndex[i], retestState });
          if (["BUY", "SELL"].includes(sig.action)) {
            const eventId = buildEventIdentity({ market, strategy, timeframe: tf, eventType: sig.action, candleTs: candles[i].ts });
            events.set(eventId, { eventId, market, tf, strategy, candleTs: candles[i].ts, signal: sig });
          }
        }
        results.push({ market, tf, ok: true });
      } catch (e) {
        results.push({ market, tf, ok: false, reason: e.message });
      }
    }
    return { ok: results.every((r) => r.ok), scanned: results.some((r) => r.ok), account: "ASSTRADES", researchOnly: true, results, events: [...events.values()], liveTelegramDispatched: false };
  } catch (e) {
    return { ...stopped(e.message), ok: false };
  }
}
__name(executePortableScanner, "executePortableScanner");
var legacy_production_default = { async fetch(request, env) {
  const path = new URL(request.url).pathname;
  if (path === "/background/control" && request.method === "GET") return new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ASSTRADES Background</title><style>body{font:16px system-ui;background:#111827;color:#eee;padding:20px;max-width:480px;margin:auto}input,select,button{box-sizing:border-box;width:100%;padding:12px;margin:8px 0}pre{white-space:pre-wrap}</style><h2>ASSTRADES Background Control</h2><p>Research only. Live delivery and orders OFF.</p><label>Control token<input id="token" type="password" autocomplete="off"></label><label>Provider<select id="provider"><option>GITHUB</option><option>CLOUD</option></select></label><label>Interval<select id="tf"><option>5m</option><option selected>15m</option></select></label><button id="read">Read status</button><button id="start" disabled>START</button><button id="stop" disabled>STOP</button><pre id="out">Not connected</pre><script>const g=id=>document.getElementById(id);let busy=false;async function call(mode){if(busy)return;busy=true;g('start').disabled=g('stop').disabled=true;try{const r=await fetch('/background/settings',{method:mode?'POST':'GET',headers:{Authorization:'Bearer '+g('token').value,'Content-Type':'application/json'},body:mode?JSON.stringify({mode,tf:g('tf').value}):undefined,cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok)throw Error('HTTP '+r.status);g('tf').value=d.settings.tf;g('out').textContent=JSON.stringify(d.settings,null,2);g('start').disabled=g('stop').disabled=false;}catch(e){g('out').textContent=e.message;}finally{busy=false;}}g('read').onclick=()=>call();g('start').onclick=()=>call(g('provider').value+'_ACTIVE');g('stop').onclick=()=>call('STOP');g('token').oninput=()=>{g('start').disabled=g('stop').disabled=true;};<\/script></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" } });
  if (path === "/background/push-subscription" || path === "/background/push-subscription/transport") return pushSubscriptionApi(request, env);
  if (path === "/background/snapshot") return snapshotApi(request, env);
  if (path === "/background/delivery/claim" || path === "/background/delivery/finish") return deliveryApi(request, env);
  if (path.startsWith("/background/")) {
    const origin22 = request.headers.get("Origin");
    const headers = { "Access-Control-Allow-Origin": "https://asstrades-ship-it.github.io", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Vary": "Origin" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const r2 = await backgroundControlApi(request, env);
    if (origin22 === "https://asstrades-ship-it.github.io") {
      const h = new Headers(r2.headers);
      for (const [k, v] of Object.entries(headers)) h.set(k, v);
      return new Response(r2.body, { status: r2.status, headers: h });
    }
    return r2;
  }
  if (path === "/control" && request.method === "GET") return new Response(`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><title>ASSTRADES V10 Research Control</title><style>body{font:16px system-ui;background:#111827;color:#eee;padding:20px}input,button{box-sizing:border-box;width:100%;padding:14px;margin:8px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h2>V10 Research Control</h2><p>BTCUSD \xB7 15m \xB7 S01 \xB7 One-shot test only. Telegram and orders OFF.</p><label>Control token<input id="token" type="password" autocomplete="off"></label><button id="scan">Test research scan</button><pre id="out"></pre><script>document.getElementById('scan').onclick=async()=>{const b=document.getElementById('scan'),t=document.getElementById('token'),o=document.getElementById('out');b.disabled=true;try{const token=t.value;t.value='';const r=await fetch('/research/scan',{method:'POST',headers:{Authorization:'Bearer '+token},cache:'no-store'});o.textContent='HTTP '+r.status+'\\n'+await r.text()}catch(e){o.textContent=e.message}finally{b.disabled=false}};<\/script></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" } });
  if (path === "/" || path === "/health") {
    let scanner = "NOT_CONFIGURED", telegram = false, mobile = false;
    if (env.CONTROL_DB?.prepare) {
      try {
        const store = backgroundStore(env.CONTROL_DB), settings = await store.read();
        scanner = settings.mode;
        const prefs = await store.readNotifications().catch(() => null);
        if (prefs) {
          const channels = notificationChannels(settings, prefs, scanner === "CLOUD_ACTIVE" ? "CLOUD" : "GITHUB");
          telegram = channels.telegram;
          mobile = channels.mobile;
        }
      } catch {
        scanner = "UNAVAILABLE";
      }
    }
    return Response.json({
      app: "629",
      account: "ASSTRADES",
      status: "ONLINE",
      scanner,
      cloudReady: env.CLOUD_SCAN_READY === "true",
      deliveryReady: env.CLOUD_DELIVERY_READY === "true",
      researchOnly: true,
      telegram,
      mobile,
      autoOrders: false,
      portableScanner: true
    }, { headers: { "Cache-Control": "no-store" } });
  }
  if (path !== "/research/scan" || request.method !== "POST") return new Response("Not found", { status: 404 });
  if (!env.CONTROL_TOKEN || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return new Response("Unauthorized", { status: 401 });
  const r = await executePortableScanner({ env: { REQUESTED_MODE: "GITHUB_ACTIVE", DRY_RUN: "false", INDEPENDENT_RESEARCH: "true", ACCOUNT_ISOLATION_ID: "ASSTRADES", TELEGRAM_LIVE: "false", AUTO_ORDERS: "false", SCAN_MARKETS: "BTCUSD", SCAN_TIMEFRAMES: "15m", SCAN_STRATEGIES: "S01" } });
  return Response.json(r, { status: r.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
} };
function strategyDecision(plans, market) {
  const p = plans?.find((x) => x.strategy === "WMA12C");
  const candidate = ["BUY", "SELL"].includes(p?.side) ? p.side : "WAIT";
  const allowed = p && candidate !== "WAIT" && p.status !== "WAIT_DATA" && (candidate === "BUY" && market === "BULLISH" || candidate === "SELL" && market === "BEARISH");
  return { candidate, decision: allowed ? candidate : "WAIT", market, reason: allowed ? "RESEARCH_CANDIDATE" : p?.status === "WAIT_DATA" ? "WAIT_DATA" : !p ? "NO_FRESH_CROSSOVER" : "WAIT_TREND_CONFIRMATION", obstacle: p?.nearestObstacle ?? null, tradeEligibility: allowed ? "SIGNAL_NOTIFICATION_ONLY" : "NONE", advisoryOnly: true };
}
__name(strategyDecision, "strategyDecision");
function decisionText(s) {
  if (Object.hasOwn(s, "researchPlan")) {
    const decision2 = s.finalDecision?.decision ?? "WAIT", p = s.researchPlan;
    return { decision: decision2, text: ["Research \u2022 " + decision2, s.finalDecision?.reason, p && "Entry " + p.entry + " \xB7 SL " + p.stop + " \xB7 Target " + p.target + " \xB7 net 1:" + p.rr, "Auto orders OFF"].filter(Boolean).join("\n") };
  }
  const d = s.finalDecision ?? {}, decision = ["BUY", "SELL", "WAIT"].includes(d.decision) ? d.decision : "WAIT";
  const candleTime = new Date(s.candleTs).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }) + " IST (candle open)";
  const span = { "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5 }[s.tf];
  const closeTime = span ? new Date(s.candleTs + span).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }) + " IST" : "N/A";
  const plan = s.plans?.find((p) => p.strategy === "WMA12C");
  const fmt32 = /* @__PURE__ */ __name((v) => Number.isFinite(v) ? v.toFixed(2) : "N/A", "fmt");
  const planLines = plan ? ["Candidate plan only: " + plan.status, "Entry: " + fmt32(plan.entry) + " | SL: " + fmt32(plan.sl), ...(plan.fixed ?? []).map((t) => t.rr + "R: " + fmt32(t.price))] : ["Entry / SL / Targets: N/A"];
  const o = d.obstacle;
  const distance = Number.isFinite(o?.price) && Number.isFinite(s.price) ? Math.abs(s.price - o.price).toFixed(2) : "N/A";
  return { decision, text: ["WMA12C FINAL: " + decision, "Candidate: " + (d.candidate ?? "WAIT"), "Market: " + (d.market ?? "WAIT DATA"), "Reason: " + (d.reason ?? "WAIT_DATA"), "Candle: " + candleTime, "Candle close: " + closeTime, "Price: " + Number(s.price).toFixed(2), "Obstacle: " + (o ? o.tf + " " + o.indicator + " " + o.price : "N/A"), "Distance: " + distance, ...planLines, "Research only \u2014 Auto orders OFF"].join("\n") };
}
__name(decisionText, "decisionText");
function collectMaLevels(histories, nowMs = Date.now(), cached) {
  const levels = [], missing = [];
  for (const tf of STATUS_TFS) {
    const span = RESOLUTION_MS2[tf], v = validateCandles2(histories[tf], { timeframe: tf, nowMs });
    if (!v.ok || v.candles.length < 200 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) {
      missing.push(tf);
      continue;
    }
    for (const [indicator, o] of Object.entries(cached ? cached(tf) : hlcOverlays(v.candles))) {
      const price = o.values.at(-1);
      if (Number.isFinite(price) && price > 0) levels.push({ tf, indicator, price, ts: v.candles.at(-1).ts });
    }
  }
  return { levels, missing };
}
__name(collectMaLevels, "collectMaLevels");
function independentEntries(candles, tf, nowMs = Date.now(), cached) {
  const span = RESOLUTION_MS2[tf], v = validateCandles2(candles, { timeframe: tf, nowMs });
  if (!span || !v.ok || v.candles.length < 201 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) return [];
  const o = cached ?? hlcOverlays(v.candles), c = v.candles.at(-1), p = v.candles.at(-2);
  return ["WMA12C", "EMA21C"].flatMap((strategy) => {
    const a = o[strategy].values.at(-2), b = o[strategy].values.at(-1);
    if (![a, b].every(Number.isFinite)) return [];
    const side = p.close <= a && c.close > b ? "BUY" : p.close >= a && c.close < b ? "SELL" : null;
    return side ? [{ strategy, side, tf, ts: c.ts, entry: c.close, indicatorPrice: b }] : [];
  });
}
__name(independentEntries, "independentEntries");
function masterTrend(histories, nowMs = Date.now(), frames = STATUS_TFS, aggregate = true, bundles) {
  const out = {};
  const aggregate3m = () => {
    const base = (histories?.["1m"] ?? []).filter((c) => c.ts + 6e4 <= nowMs).sort((a, b) => a.ts - b.ts);
    const out2 = [], span = 18e4, group = [];
    for (const c of base) {
      if (!group.length && c.ts % span !== 0) continue;
      if (group.length && c.ts !== group.at(-1).ts + 6e4) group.length = 0;
      if (!group.length && c.ts % span === 0) {
      } else if (!group.length) continue;
      group.push(c);
      if (group.length === 3) {
        out2.push({ ts: group[0].ts, open: group[0].open, high: Math.max(...group.map((x) => x.high)), low: Math.min(...group.map((x) => x.low)), close: c.close, volume: group.reduce((s, x) => s + x.volume, 0) });
        group.length = 0;
      }
    }
    return out2;
  };
  for (const tf of frames) {
    const span = RESOLUTION_MS2[tf];
    let source = histories?.[tf]?.filter((c) => c.ts + span <= nowMs);
    if (aggregate && tf === "3m") {
      const direct = validateCandles2(source, { timeframe: tf, nowMs });
      if (!direct.ok || direct.candles.length < 201) source = aggregate3m();
    }
    const v = validateCandles2(source, { timeframe: tf, nowMs });
    if (!v.ok || v.candles.length < 201 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) {
      out[tf] = { status: "PENDING", reason: "WAIT_DATA", missing: true };
      continue;
    }
    const full = histories[tf];
    const cached = full?.length === v.candles.length && full.at(-1).ts === v.candles.at(-1).ts ? bundles?.get(tf) : null;
    const closes = cached ? null : v.candles.map((c) => c.close);
    const w = cached ? cached.wma12.at(-1) : calcWma(closes.slice(-12), 12).at(-1);
    const e = cached ? cached.ema21.at(-1) : calcEma(closes, 21).at(-1);
    const a = cached ? cached.ema200.at(-1) : calcEma(closes, 200).at(-1);
    if (![w, e, a].every(Number.isFinite)) {
      out[tf] = { status: "PENDING", reason: "WAIT_DATA", missing: true };
      continue;
    }
    const positive = w > a && e > a, negative = w < a && e < a;
    out[tf] = { status: positive ? "CONFIRMED POSITIVE" : negative ? "CONFIRMED NEGATIVE" : "MIXED", reason: positive ? "CONFIRMED_POSITIVE" : negative ? "CONFIRMED_NEGATIVE" : "MIXED", wma12: w, ema21: e, ema200: a, missing: false };
  }
  return out;
}
function masterTrend15m(histories, nowMs = Date.now(), bundles) {
  const tf = "15m", span = RESOLUTION_MS2[tf], end = Math.floor(nowMs / span) * span;
  const v = validateCandles2((histories?.[tf] ?? []).filter((c) => c.ts + span <= end), { timeframe: tf, nowMs: end });
  if (!v.ok || v.candles.length < 201 || v.candles.at(-1).ts !== end - span) return { status: "WAIT DATA", reason: "WAIT_DATA" };
  const rows = v.candles, b = bundles?.get(tf) ?? computeIndicatorBundle(rows), i = rows.length - 1;
  const current = statusAt(rows, tf, b, i), previous = statusAt(rows, tf, b, i - 1);
  if (!current || !previous) return { status: "WAIT DATA", reason: "WAIT_DATA" };
  const closedAt = rows[i].ts + span;
  if (current.status === "CHOPPY") return { status: "SIDEWAYS", reason: "LOW_ADX", closedAt, price: rows[i].close };
  if (current.status === "BULLISH" && previous.status === "BULLISH") return { status: "BULLISH", reason: "CONFIRMED_TWO_CLOSED_CANDLES", closedAt, price: rows[i].close };
  if (current.status === "BEARISH" && previous.status === "BEARISH") return { status: "BEARISH", reason: "CONFIRMED_TWO_CLOSED_CANDLES", closedAt, price: rows[i].close };
  if (["BULLISH", "BEARISH"].includes(current.status) || ["BULLISH", "BEARISH"].includes(previous.status))
    return { status: "CHANGING", reason: "15M_TREND_NOT_STABLE", closedAt, price: rows[i].close };
  return { status: "MIXED", reason: "15M_MA_ZONE_MIXED", closedAt, price: rows[i].close };
}
function strongMovement({ candles, atr, side, ts }) {
  if (!Array.isArray(candles) || candles.length < 2 || !Number.isFinite(atr) || atr <= 0 || !["BUY", "SELL"].includes(side)) return { classification: "NORMAL", reason: "INSUFFICIENT_DATA" };
  const c = candles.at(-1), p = candles.at(-2);
  if (![c.open, c.close, c.high, c.low, p.close].every(Number.isFinite)) return { classification: "NORMAL", reason: "INSUFFICIENT_DATA" };
  const direction = side === "BUY" ? c.close - p.close : p.close - c.close;
  const body = Math.abs(c.close - c.open);
  const range = c.high - c.low;
  const strong = direction > 0 && body >= atr * 0.5 && range >= atr * 0.75;
  return { classification: strong ? "STRONG MOVEMENT" : "NORMAL", reason: strong ? "BODY_AND_RANGE_ABOVE_ATR" : "BELOW_MOVEMENT_THRESHOLD", direction, body, range, atr, ts };
}
var entryDefaults = Object.freeze({
  breakoutEntry: true,
  retestEntry: true,
  trend1m: false,
  trend3m: false,
  trend15m: false,
  trend1h: false,
  rsiFilter: false,
  adxFilter: false,
  volumeFilter: false,
  vwapFilter: false,
  avwapFilter: false,
  cprFilter: false,
  orbFilter: false,
  obstacleFilter: false
});
function entryChecks({ settings, histories, closed, bar, b, side, rr, bundles }) {
  const s = { ...entryDefaults, ...settings }, sign = side === "BUY" ? 1 : side === "SELL" ? -1 : 0;
  const checks = {}, trend = {}, obstacles = [], price = bar.close;
  function check(key, read) {
    if (!s[key]) return checks[key] = "OFF";
    const value = sign ? read() : null;
    checks[key] = value == null ? "WAIT DATA" : value ? "PASS" : "FAIL";
  }
  const frames = ["1m", "3m", "15m", "1h"];
  const trends = masterTrend(histories, closed, frames, false, bundles);
  for (const tf of frames) {
    const t = trends[tf];
    trend[tf] = t?.status ?? "OFF";
    check("trend" + tf, () => t?.missing ? null : t.status === (sign > 0 ? "CONFIRMED POSITIVE" : "CONFIRMED NEGATIVE"));
  }
  const last = (k) => b[k]?.at(-1);
  const above = (x) => Number.isFinite(x) ? sign * (price - x) > 0 : null;
  check("rsiFilter", () => Number.isFinite(last("rsi14")) ? sign * (last("rsi14") - 50) > 0 : null);
  check("adxFilter", () => Number.isFinite(last("adx14")) ? last("adx14") >= 20 : null);
  check("volumeFilter", () => {
    const v = evaluateVolumeFilter({
      enabled: true,
      maType: s.volumeMA ?? "SMA20",
      multiplier: s.multiplier ?? 1,
      volume: bar.volume,
      volSma20: b.volSma20?.at(-2),
      volEma20: b.volEma20?.at(-2)
    });
    return v.state === "WAIT_DATA" ? null : v.pass;
  });
  check("vwapFilter", () => above(last("dailyVwap")));
  check("avwapFilter", () => {
    const a = evaluateVwapAlignment(price, last("avwap15m"), last("avwap1h"), last("avwap4h"));
    return a === "UNAVAILABLE" ? null : a === (sign > 0 ? "BULLISH" : "BEARISH");
  });
  check("cprFilter", () => above(sessionStudies(histories, closed - 1).cpr.D?.[sign > 0 ? "top" : "bottom"]));
  check("orbFilter", () => above(last("orbByIndex")?.[sign > 0 ? "high" : "low"]));
  check("obstacleFilter", () => {
    const inputs = Object.fromEntries(STATUS_TFS.map((tf) => [tf, histories[tf]?.filter((c) => c.ts + RESOLUTION_MS2[tf] <= closed)]));
    const { levels, missing } = collectMaLevels(inputs, closed);
    const distance = last("atr14") * 1.5 * rr;
    if (!Number.isFinite(distance) || !levels.length) return null;
    for (const l of levels) if (sign * (l.price - price) > 0 && sign * (l.price - price) < distance)
      obstacles.push(l.tf + " " + l.indicator + " " + (sign > 0 ? "Resistance" : "Support") + " " + l.price.toFixed(2));
    if (obstacles.length) return false;
    return missing.length ? null : true;
  });
  const failed = Object.keys(checks).filter((k) => checks[k] === "FAIL" || checks[k] === "WAIT DATA");
  return { checks, trend, obstacles, blocked: failed.length ? failed.some((k) => checks[k] === "WAIT DATA") ? "WAIT_DATA" : failed[0].startsWith("trend") ? "WAIT_MASTER_TREND_CONFIRMATION" : failed[0] === "volumeFilter" ? "LOW_VOLUME" : "WAIT_" + failed[0].replace("Filter", "").toUpperCase() : null };
}
function primaryEntry({ histories, tf = "5m", nowMs = Date.now(), rr = 3, settings = {}, bundle, overlays, bundles, selected }) {
  const s = { ...entryDefaults, ...settings }, span = RESOLUTION_MS2[tf], closed = Math.floor(nowMs / span) * span;
  if (!STATUS_TFS.includes(tf)) return { action: "WAIT", reason: "INVALID_ENTRY_TIMEFRAME", checks: {}, trend: {}, rr };
  const rows = (histories?.[tf] ?? []).filter((c2) => c2.ts + span <= closed);
  const v = validateCandles2(rows, { timeframe: tf, nowMs: closed });
  if (!v.ok || v.candles.length < 201 || v.candles.at(-1)?.ts !== closed - span)
    return { action: "WAIT", reason: "WAIT_DATA", trend: {}, checks: Object.fromEntries(Object.keys(entryDefaults).map((k) => [k, s[k] ? "WAIT DATA" : "OFF"])), rr };
  const c = rows.at(-1), p = rows.at(-2), o = overlays ?? hlcOverlays(rows, bundle);
  const high = o.WMA12H.values, low = o.WMA12L.values, w = o.WMA12C.values;
  const closeCrossover = p.close <= w.at(-2) && c.close > w.at(-1) ? "ABOVE" : p.close >= w.at(-2) && c.close < w.at(-1) ? "BELOW" : null;
  let action = "WAIT", reason = "NO_PRIMARY_ENTRY";
  let breakout = null, retest = null, armed = null;
  for (let i = 12; i < rows.length; i++) {
    const bar = rows[i], prev = rows[i - 1];
    breakout = prev.close <= high[i - 1] && bar.close > high[i] ? "BUY" : prev.close >= low[i - 1] && bar.close < low[i] ? "SELL" : null;
    retest = null;
    if (breakout) {
      armed = breakout;
      continue;
    }
    if (!s.retestEntry || !armed) continue;
    const long = armed === "BUY", level = long ? high[i] : low[i];
    if (long ? bar.close <= level : bar.close >= level) {
      armed = null;
      continue;
    }
    if (long ? bar.low <= level : bar.high >= level) {
      retest = armed;
      armed = null;
    }
  }
  if (s.breakoutEntry && breakout) {
    action = breakout;
    reason = action === "BUY" ? "WMA12_HIGH_BREAKOUT" : "WMA12_LOW_BREAKDOWN";
  } else if (retest) {
    action = retest;
    reason = "CONFIRMED_RETEST_NO_FRESH_CROSSOVER";
  } else if (s.breakoutEntry && closeCrossover) {
    action = closeCrossover === "ABOVE" ? "BUY" : "SELL";
    reason = action === "BUY" ? "WMA12_CLOSE_LONG" : "WMA12_CLOSE_SHORT";
  }
  const b = bundle ?? computeIndicatorBundle(rows);
  const { checks, trend, obstacles, blocked } = entryChecks({ settings: s, histories, closed, bar: c, b, side: action, rr, bundles });
  checks.breakoutEntry = s.breakoutEntry ? breakout || closeCrossover ? "PASS" : "FAIL" : "OFF";
  checks.retestEntry = s.retestEntry ? retest ? "PASS" : "FAIL" : "OFF";
  const master = masterTrend15m(histories, closed, bundles);
  const info = { checks, trend, rr, obstacles, masterTrend: master, closeCrossover, informationalFilters: blocked ? { blocked, checks } : null };
  if (action === "WAIT") return { ...info, action, reason };
  if (s.trend15m) {
    if (master.status === "WAIT DATA" || master.status === "CHANGING" || master.status === "MIXED" || master.status === "SIDEWAYS")
      return { ...info, action: "WAIT", reason: "WAIT_MASTER_TREND_CONFIRMATION", rawCandidate: { direction: action, type: reason } };
    if (master.status === "BULLISH" && action === "SELL") return { ...info, action: "WAIT", reason: "MASTER_TREND_LONG_ONLY", rawCandidate: { direction: action, type: reason } };
    if (master.status === "BEARISH" && action === "BUY") return { ...info, action: "WAIT", reason: "MASTER_TREND_SHORT_ONLY", rawCandidate: { direction: action, type: reason } };
  }
  const enabledTrendFailure = Object.entries(checks).some(([key, value]) => key.startsWith("trend") && value !== "OFF" && value !== "PASS");
  if (enabledTrendFailure) return { ...info, action: "WAIT", reason: "WAIT_ENABLED_TIMEFRAME_CONFIRMATION", rawCandidate: { direction: action, type: reason } };
  if (blocked) return { ...info, action: "WAIT", reason: blocked, rawCandidate: { direction: action, type: reason } };
  const atr = b.atr14.at(-1), sign = action === "BUY" ? 1 : -1, risk = atr * 1.5, stop = c.close - sign * risk;
  if (!Number.isFinite(risk) || risk <= 0 || stop <= 0) return { ...info, action: "WAIT", reason: "WAIT_DATA" };
  const plan = { side: action, entry: c.close, stop, target: c.close + sign * risk * rr, rr, frame: tf, closed, reason };
  const warning = ["MIXED", "SIDEWAYS", "CHANGING"].includes(master.status) ? "15m master trend is " + master.status + " (" + master.reason + "); both trend-permitted WMA directions remain eligible. All other timeframe and MA readings are informational." : null;
  return { ...info, action, reason, plan, warning, movement: strongMovement({ candles: rows, atr, side: action, ts: closed }) };
}
function smartMaPlan({ entry, side, atr, levels = [], missing = [], minRR = 3, atrMultiplier = 1.5 }) {
  if (![entry, atr, minRR, atrMultiplier].every(Number.isFinite) || entry <= 0 || atr <= 0 || minRR <= 0 || atrMultiplier <= 0 || !["BUY", "SELL"].includes(side)) throw Error("INVALID_PLAN");
  const sign = side === "BUY" ? 1 : -1, risk = atr * atrMultiplier, sl = entry - sign * risk;
  if (sl <= 0) throw Error("INVALID_STOP");
  const valid = levels.filter((x) => Number.isFinite(x.price) && x.price > 0);
  const ahead = valid.filter((x) => sign * (x.price - entry) > 0).sort((a, b) => sign * (a.price - b.price));
  const behind = valid.filter((x) => sign * (x.price - entry) < 0).sort((a, b) => sign * (b.price - a.price));
  const targets = ahead.map((x) => ({ ...x, rr: sign * (x.price - entry) / risk }));
  const fixed = [1, 2, 3, 5].map((rr) => ({ rr, price: entry + sign * risk * rr })).filter((x) => x.price > 0);
  const first = targets[0] ?? null;
  return { entry, side, sl, risk, fixed, targets, nearestObstacle: first, nearestSupport: behind[0] ?? null, missing: [...missing], status: missing.length ? "WAIT_DATA" : "RESEARCH_CANDIDATE", researchOnly: true, autoOrders: false, advisoryObstacles: [...targets], tradeEligibility: "SIGNAL_NOTIFICATION_ONLY" };
}
__name(smartMaPlan, "smartMaPlan");
function formatMtfEvent(e) {
  const f = /* @__PURE__ */ __name((n) => Number.isFinite(n) ? n.toFixed(2) : "Unavailable", "f");
  const names = { wma12: "WMA12", wma144: "WMA144", ema21: "EMA21", ema50: "EMA50", ema200: "EMA200", dailyVwap: "VWAP" };
  return ["ASSTRADES PRO | " + e.market + " | " + e.tf, new Date(e.ts + RESOLUTION_MS2[e.tf]).toLocaleString("en-GB", { timeZone: "Asia/Kolkata" }) + " IST (closed)", e.pair ? names[e.pair[0]] + " crossed " + e.direction + " " + names[e.pair[1]] : e.previousStatus + " \u2192 " + e.status, "Price: USD " + f(e.price), ...e.pair ? e.pair.map((p, i) => names[p] + ": " + f(e.values[i])) : ["WMA12: " + f(e.wma12), "EMA21: " + f(e.ema21), "ADX: " + f(e.adx)], "Entry: WAIT \u2014 independent indicator event"].join("\n");
}
__name(formatMtfEvent, "formatMtfEvent");
function dashboardSnapshot(candles, { tf = "15m", market = "BTCUSD", mtf = {} } = {}) {
  if (candles.length < 200) throw Error("INSUFFICIENT_WARMUP");
  const b = computeIndicatorBundle(candles), i = candles.length - 1, c = candles[i], p = candles[i - 1];
  const high = calcWma(candles.map((x) => x.high), 12), low = calcWma(candles.map((x) => x.low), 12);
  const ma = { WMA12H: high[i], WMA12: b.wma12[i], WMA12L: low[i], WMA144: b.wma144[i], EMA21: b.ema21[i], EMA50: b.ema50[i], EMA200: b.ema200[i], VWAP: b.dailyVwap[i] };
  const orb = b.orbByIndex[i], signal = evaluateStrategySignal("S01", { i, candles, ...b, orb });
  const zone = evaluateMaZone(c.close, b.wma12[i], b.ema21[i]), atr = b.atr14[i], risk = atr * 1.5;
  const side = signal.action === "BUY" && zone.allowedSide === "LONG" ? 1 : signal.action === "SELL" && zone.allowedSide === "SHORT" ? -1 : 0;
  return { account: "ASSTRADES", researchOnly: true, autoOrders: false, telegramLive: false, market, tf, candle: c, previousHigh: p.high, previousLow: p.low, ma, direction: Object.fromEntries(Object.entries(ma).map(([k, v]) => [k, !Number.isFinite(v) ? "UNAVAILABLE" : c.close > v ? "ABOVE" : c.close < v ? "BELOW" : "AT"])), zone, signal, orb: orb ? { ...orb, mid: (orb.high + orb.low) / 2 } : null, rsi: b.rsi14[i], adx: b.adx14[i], atr, volume: c.volume, volumeSma20: b.volSma20[i], volumeRatio: b.volSma20[i] > 0 ? c.volume / b.volSma20[i] : null, mtf, plan: side && risk > 0 ? { status: "RESEARCH_CANDIDATE", entry: c.close, sl: c.close - side * risk, targets: [1, 2, 3, 5].map((r) => c.close + side * risk * r), exit: "Opposite completed WMA12 crossover" } : { status: "WAIT", entry: null, sl: null, targets: [] }, series: { ...b, wma12High: high, wma12Low: low } };
}
__name(dashboardSnapshot, "dashboardSnapshot");
function heikinAshi(candles) {
  let prev;
  return candles.map((c) => {
    const close = (c.open + c.high + c.low + c.close) / 4, open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    return prev = { ...c, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close) };
  });
}
__name(heikinAshi, "heikinAshi");
function dashboardText(d) {
  if (d.account !== "ASSTRADES" || d.researchOnly !== true || d.autoOrders !== false || d.telegramLive !== false) throw Error("SAFETY_LOCK");
  const f = /* @__PURE__ */ __name((v) => Number.isFinite(v) ? v.toFixed(2) : "Unavailable", "f");
  const c = d.candle, p = d.plan, o = d.orb;
  const status = p.status !== "WAIT" ? d.signal.action : Number.isFinite(d.adx) && d.adx < 20 ? "CHOPPY" : String(d.zone.state).includes("MIXED") ? "MIXED" : "WAIT";
  const icons = { BUY: "\u{1F7E2}", SELL: "\u{1F534}", CHOPPY: "\u{1F7E1}", MIXED: "\u{1F7E0}", WAIT: "\u26AA" };
  const lines = ["ASSTRADES | DELTA MONITOR PRO V10", d.market + " | " + d.tf + " | " + new Date(c.ts).toLocaleString("en-GB", { timeZone: "Asia/Kolkata" }) + " IST (candle open)", "FINAL STATUS: " + icons[status] + " " + status + " | " + d.zone.state, "ENTRY DECISION: " + (p.status === "WAIT" ? "WAIT" : d.signal.action), "WMA12 candidate: " + d.signal.action + " | " + d.signal.reason, "\u{1F4B0} PRICE (completed candle close): USD " + f(c.close), "OHLC: " + [c.open, c.high, c.low, c.close].map(f).join(" / "), "Previous H/L: " + f(d.previousHigh) + " / " + f(d.previousLow), "MA DIRECTION", ...Object.entries(d.ma).map(([k, v]) => k + " " + f(v) + " | " + d.direction[k]), "RSI " + f(d.rsi) + " | ADX " + f(d.adx) + " | ATR " + f(d.atr), "Volume " + f(d.volume) + " | SMA20 " + f(d.volumeSma20) + " | Ratio " + f(d.volumeRatio) + "x", "ORB 1H H/M/L: " + (o ? [o.high, o.mid, o.low].map(f).join(" / ") : "Unavailable"), "MTF ATR / approximate range", ...["5m", "15m", "30m", "1h", "4h", "1d"].map((tf) => {
    const m = d.mtf[tf];
    return tf + ": " + (m ? f(m.atr) + " | " + f(m.low) + " - " + f(m.high) : "Unavailable");
  }), "TRADE PLAN: " + p.status, ...p.status === "WAIT" ? ["Entry / SL / Targets: Not authorized"] : ["Entry " + f(p.entry) + " | SL " + f(p.sl), ...p.targets.map((v, i) => "Target " + [1, 2, 3, 5][i] + "R: " + f(v))], p.exit || "No confirmed entry", "Research only | No orders | Live delivery OFF"];
  return lines.join("\n");
}
__name(dashboardText, "dashboardText");
function anchorWait09(five, end, minutes) {
  const step = 3e5, start = Math.floor((end - 1) / (minutes * 6e4)) * minutes * 6e4;
  const last = Math.floor(end / step) * step;
  if (last <= start) return "MISSING COMPLETED 5m CANDLE";
  if (!five?.length || five[0].ts > start) return "INSUFFICIENT CANDLE HISTORY";
  let next = start, volume = 0;
  for (const c of five) {
    if (c.ts < start) continue;
    if (c.ts >= last) break;
    if (c.ts !== next) return "MISSING COMPLETED 5m CANDLE";
    next += step;
    volume += c.volume;
  }
  if (next !== last) return "MISSING COMPLETED 5m CANDLE";
  return volume > 0 ? null : minutes === 1440 ? "ZERO-VOLUME VWAP" : "ZERO-VOLUME AVWAP " + minutes + "m";
}
function historyWait09(rows, span, end) {
  if (!rows?.length) return "INSUFFICIENT CANDLE HISTORY";
  if (rows.at(-1).ts < end - span) return "STALE API RESPONSE";
  if (rows.at(-1).ts !== end - span || rows.some((r, i) => r.ts % span || i && r.ts !== rows[i - 1].ts + span)) return "MISSING COMPLETED CANDLE";
  if (rows.length < 200) return "INSUFFICIENT INDICATOR WARM-UP (" + rows.length + "/200)";
  return null;
}
async function combinedPreview({ automatic = false, market = "BTCUSD", tf = "15m", chartType = "candle", preferences = {}, monitorOptions, lastCloses, previousPlan, previousAlert, fetchFn = fetch, nowMs = Date.now() } = {}) {
  if (!["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "XAUTUSD", "SLVONUSD", "OILUSD"].includes(market) || !["5m", "15m", "30m", "1h"].includes(tf) || !["candle", "ha"].includes(chartType)) throw Error("INVALID_SETTINGS");
  const referenceRows = [], dataReasons = {};
  const load = (t) => loadCompletedCandles(t, { market, fetchFn, nowMs, referenceRows });
  const candles = await load(tf), mtf = {}, histories = { [tf]: candles };
  for (const t of STATUS_TFS) {
    try {
      const c = t === tf ? candles : await load(t);
      histories[t] = c;
    } catch (e) {
      dataReasons[t] = e.waitReason ?? "CANDLE SOURCE UNAVAILABLE";
      mtf[t] = null;
    }
  }
  const vwapReference = commonVwap(referenceRows, nowMs);
  const bundles = /* @__PURE__ */ new Map(), overlaysByFrame = /* @__PURE__ */ new Map();
  function frameOverlays(t) {
    if (!overlaysByFrame.has(t)) overlaysByFrame.set(t, hlcOverlays(histories[t], projected(t)));
    return overlaysByFrame.get(t);
  }
  function projected(t) {
    if (!bundles.has(t)) bundles.set(t, applyCommonVwap(computeIndicatorBundle(histories[t], { projectAnchors: true }), vwapReference, histories[t], RESOLUTION_MS2[t], nowMs));
    return bundles.get(t);
  }
  for (const t of STATUS_TFS) {
    const c = histories[t];
    if (!c) continue;
    const atr = (t === tf ? calcAtr(c) : projected(t).atr14).at(-1), price = c.at(-1).close;
    mtf[t] = { atr, low: price - atr, high: price + atr };
  }
  const snapshot = dashboardSnapshot(candles, { market, tf, mtf });
  applyCommonVwap(snapshot.series, vwapReference, candles, RESOLUTION_MS2[tf], nowMs);
  bundles.set(tf, snapshot.series);
  snapshot.ma.VWAP = snapshot.series.dailyVwap.at(-1);
  const level = snapshot.ma.VWAP;
  snapshot.direction.VWAP = !Number.isFinite(level) ? "UNAVAILABLE" : snapshot.candle.close > level ? "ABOVE" : snapshot.candle.close < level ? "BELOW" : "AT";
  const { levels: rawLevels, missing } = collectMaLevels(histories, nowMs, frameOverlays);
  const levels = rawLevels.flatMap((level2) => {
    if (level2.indicator !== "VWAP_STANDARD") return [level2];
    const price = projected(level2.tf).dailyVwap.at(-1);
    return Number.isFinite(price) ? [{ ...level2, price }] : [];
  });
  const plans = independentEntries(candles, tf, nowMs, frameOverlays(tf)).map((e) => ({ ...e, ...smartMaPlan({ ...e, atr: snapshot.atr, levels, missing }) }));
  function currentStatus(t, offset = 0) {
    const h = histories[t];
    return h ? statusAt(h, t, projected(t), h.length - 1 - offset) : null;
  }
  const statusLines = STATUS_TFS.map((t) => {
    const s = currentStatus(t);
    return t + ": " + (s ? s.status + " | " + s.price.toFixed(2) : "WAIT DATA");
  });
  const changes = STATUS_TFS.flatMap((t) => {
    const h = histories[t];
    if (!h) return [];
    const s = currentStatus(t), p = currentStatus(t, 1);
    return [statusTransition(market, p, s), ...crossoversAt(market, t, h, projected(t), h.length - 1)].filter(Boolean);
  });
  const entryMarket = currentStatus(tf)?.status ?? "WAIT DATA";
  const ranges = STATUS_TFS.flatMap((t) => {
    const h = histories[t], s = currentStatus(t);
    if (!s || !h) return [];
    const ma = Object.fromEntries(Object.entries(frameOverlays(t)).filter(([k]) => ["WMA12C", "WMA144C", "EMA21C", "EMA50C", "EMA200C", "VWAP_STANDARD"].includes(k)).map(([k, v]) => [k, v.values.at(-1)]));
    const r = waitRange({ status: s.status, candles: h, ma, tf: t });
    return r ? [r] : [];
  });
  const planLines = ["WMA12C", "EMA21C"].map((k) => {
    const p = plans.find((x) => x.strategy === k);
    return p ? k + " " + p.side + " | Market " + entryMarket + " | Decision " + (["CHOPPY", "MIXED", "WAIT DATA"].includes(entryMarket) || p.status !== "RESEARCH_CANDIDATE" ? "WAIT" : "RESEARCH CANDIDATE") + " | Candidate plan " + p.status + " | Entry " + p.entry.toFixed(2) + " | SL " + p.sl.toFixed(2) + " | " + p.fixed.map((x) => x.rr + "R " + x.price.toFixed(2)).join(" | ") + " | Next MA " + (p.nearestObstacle ? p.nearestObstacle.tf + " " + p.nearestObstacle.indicator + " " + p.nearestObstacle.price.toFixed(2) : "Unavailable") : k + ": WAIT \u2014 no fresh crossover | Market " + entryMarket;
  });
  const overlays = overlayPreferences(frameOverlays(tf), preferences);
  const hlcText = Object.entries(overlays).filter(([, v]) => v.enabled).map(([k, v]) => {
    const n = v.values.at(-1);
    return k + " " + (Number.isFinite(n) ? n.toFixed(2) + " | " + (snapshot.candle.close > n ? "ABOVE" : snapshot.candle.close < n ? "BELOW" : "AT") : "Unavailable");
  }).join("\n");
  if (monitorOptions && histories["1d"]) {
    try {
      histories.annual = await annualHistory(histories["1d"], market, nowMs, fetchFn);
    } catch {
      histories.annual = histories["1d"];
    }
  }
  const baseDecision = strategyDecision(plans, entryMarket);
  let monitorDecision = { ...baseDecision, captionPlan: plans.find((x) => x.strategy === "WMA12C") };
  const frame = monitorOptions?.signalTf;
  if (frame && frame !== tf && !monitorOptions.strategies?.length && histories[frame]) {
    const rows = histories[frame], atr = mtf[frame]?.atr;
    const entries = independentEntries(rows, frame, nowMs, frameOverlays(frame)).map((e) => ({ ...e, ...smartMaPlan({ ...e, atr, levels, missing }) }));
    monitorDecision = { ...strategyDecision(entries, currentStatus(frame)?.status ?? "WAIT DATA"), frame, captionPlan: entries.find((x) => x.strategy === "WMA12C") };
  }
  return { ...monitorOptions ? { monitor: telegramMonitor({ dataReasons, market, automatic, bundles, overlaysByFrame, vwapReference, histories, changes, nowMs, tf, lastCloses, previousPlan, previousAlert, alertLevels: levels, baseDecision: monitorDecision, settings: monitorOptions }) } : {}, snapshot, plans, changes, ranges, finalDecision: baseDecision, mtfText: ["MTF STATUS", ...statusLines, "WAIT RANGE DETAILS", ...ranges.map(formatWaitRange), "INDEPENDENT ENTRY PLANS", ...planLines, "LATEST CANDLE CHANGES", ...changes.map(formatMtfEvent)].join("\n"), text: dashboardText(snapshot) + "\nENABLED HLC OVERLAYS\n" + hlcText, chart: { overlays: Object.fromEntries(Object.entries(overlays).map(([k, v]) => [k, { ...v, values: v.values.slice(-60) }])), type: chartType, candles: (chartType === "ha" ? heikinAshi(candles) : candles).slice(-60), series: Object.fromEntries(Object.entries(snapshot.series).map(([k, v]) => [k, v.slice(-60)])) }, liveDelivery: false };
}
__name(combinedPreview, "combinedPreview");
function addCompletedBar(history, candle, end, span) {
  const numeric = (v) => (typeof v === "number" || typeof v === "string" && v.trim()) && Number.isFinite(Number(v));
  const ts = Number(candle?.time) * 1e3;
  if (!numeric(candle?.time) || !Number.isSafeInteger(ts) || ts <= 0 || ts % span || ts > end)
    throw Error("INVALID_OR_STALE_HISTORY");
  if (ts === end) return;
  const fields = ["open", "high", "low", "close", "volume"];
  const prior = history.get(ts);
  if (candle.synthetic || candle.mock || candle.random || ["mock", "synthetic"].includes(candle.source) || fields.some((k) => !numeric(candle[k]) || prior && prior[k] !== Number(candle[k])))
    throw Error("INVALID_OR_STALE_HISTORY");
  const row = { ts };
  for (const key of fields) row[key] = Number(candle[key]);
  if (row.low <= 0 || row.low > Math.min(row.open, row.close) || row.high < Math.max(row.open, row.close) || row.volume < 0)
    throw Error("INVALID_OR_STALE_HISTORY");
  history.set(ts, row);
}
async function loadCompletedCandles(t, { market = "BTCUSD", fetchFn = fetch, nowMs = Date.now(), referenceRows } = {}) {
  const span = RESOLUTION_MS2[t];
  if (!span) throw Error("UNSUPPORTED_TF");
  const end = Math.floor(nowMs / span) * span;
  const count = t === "5m" && referenceRows ? 576 : 500;
  const u = new URL("https://api.india.delta.exchange/v2/history/candles");
  for (const [k, v] of Object.entries({ symbol: market, resolution: t, start: (end - count * span) / 1e3, end: end / 1e3 })) u.searchParams.set(k, v);
  const r = await fetchFn(u.toString(), { headers: { Accept: "application/json", "User-Agent": "ASSTRADES-Delta-Monitor/14.0" }, signal: AbortSignal.timeout(12e3) });
  if (!r.ok) throw Error("UPSTREAM_HTTP_" + r.status);
  const body = await r.json();
  if (body.success !== true || !Array.isArray(body.result)) throw Error("INVALID_OR_STALE_HISTORY");
  const history = /* @__PURE__ */ new Map();
  if (body.symbol != null && body.symbol !== market) throw Error("MARKET_MISMATCH");
  for (const candle of body.result) {
    if (candle?.symbol != null && candle.symbol !== market) throw Error("MARKET_MISMATCH");
    addCompletedBar(history, candle, end, span);
  }
  const rows = [...history.values()].sort((a, b) => a.ts - b.ts);
  const d = validateCandles2(rows, { timeframe: t, nowMs });
  if (!d.ok || d.candles.length < 200 || d.candles.at(-1).ts !== end - span)
    throw Object.assign(Error("INVALID_OR_STALE_HISTORY"), { waitReason: historyWait09(rows, span, end) ?? "INVALID OHLCV" });
  if (t === "5m" && referenceRows) referenceRows.push(...d.candles);
  return d.candles.slice(-500);
}
var ist = /* @__PURE__ */ __name((ms) => formatIstTimestamp2(ms).slice(5, 16) + " IST", "ist");
var u32 = /* @__PURE__ */ __name((n) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]), "u32");
var join = /* @__PURE__ */ __name((...a) => {
  const b = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) {
    b.set(x, i);
    i += x.length;
  }
  return b;
}, "join");
var enc = new TextEncoder();
var pngCrc = Uint32Array.from({ length: 256 }, (_, c) => {
  for (let bit = 0; bit < 8; bit++) c = c >>> 1 ^ (c & 1 ? 3988292384 : 0);
  return c;
});
function chunk(name, data) {
  const b = join(enc.encode(name), data);
  let c = 4294967295;
  for (let i = 0; i < b.length; i++) c = c >>> 8 ^ pngCrc[(c ^ b[i]) & 255];
  return join(u32(data.length), b, u32(c ^ 4294967295));
}
__name(chunk, "chunk");
var glyphMasks = /* @__PURE__ */ new Map();
var chartAlphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.-/: +";
var coverage = Uint8Array.from(atob("AAAAAAIAN6Tg+vviqT4AAgAAAAAAAAADAHP4///8/P//+38AAwAAAAAAAwBh///8//////z+/3AAAwAAAAEBFu79/P/2npzz//z89h8AAgAABABz//v9+kYAADr2/vr/hAAEAAABAMP++f+zAAYHAKX/+f7RAgEBAQAT7//6/2wCBQUCXf/7//ceAAIDADP//v3/RAIBAAI2//79/0EAAwMATP/8/v8vAAoMACT5//v/WwAEBABb//v//RpD3+NQD/T/+v9qAAQEAGL/+//5Gcr//9oV7//6/3EABAQAYP/7//sWmv//qQ/x//r/bwAEBABV//v//iQJdXkOGfb/+v9lAAQDAEH//f7/NwAAAAAr/f/8/1AABAIAJfv/+/9UAQgHAkX//f7+MgADAQAH3v/5/4gABgYBef/5/+kOAAEAAwCj/vn/3AQAAADR//n+sgADAAADAET/+/3/pSMgm//9+/9TAAQAAAACAbr/+f7/+vj//vn/yAQCAQAAAAIBHd7///r+/vr//+cmAAIAAAAAAAIAG6n3//////mxIwACAAAAAAAAAAIAAC5piotsMgAAAgAAAAAAAAAAAAYoVoeQjpB4AAABAAAAAAABABGn2Pb//////+EAAAEAAAAAAAIAH////Pv9/Pr80gAAAQAAAAAAAgAc9P////z//f/VAAABAAAAAAACAB/sy49GhP/6/9UAAAEAAAAAAAAACBwAAABu//n/1QAAAQAAAAAAAAAAAAEIA3P/+f/VAAABAAAAAAAAAAACAAQAcv/5/9UAAAEAAAAAAAAAAAAABABy//n/1QAAAQAAAAAAAAAAAAAEAHL/+f/VAAABAAAAAAAAAAAAAAQAcv/5/9UAAAEAAAAAAAAAAAAABABy//n/1QAAAQAAAAAAAAAAAAAEAHL/+f/VAAABAAAAAAAAAAAAAAQAcv/5/9UAAAEAAAAAAAAAAAAABABy//n/1QAAAQAAAAAAAAACBAQIBHT/+f/WBAQFBAMAAAAAAAAAAAAAZ//5/9IAAAAAAAAAAAIAM358gH64//z/6n5+fn5lAAAABABv///////+//7//////9sAAAAEAGj++v7+///////+/vz+ywAAAAQAY/Lu8vLy8vLy8vLy8PLCAAAAAAALGxsbGxsbGxsbGxsbGxYAAAAAABRVmMzr/P3v0JEyAAAAAAAAAQAS2f/////8/P7///eMBAIBAAABABjx/P////////78//+gAAIAAAEAF/z/3aFuUmCg/P79+v9DAAMAAQAYqE0IAAAAAABb/v37/pYABAAAAAIAAAADBAMEAwDV//n/sgADAAAAAAIDAQAAAAABAMf/+f6oAAQAAAAAAAAAAAAAAgIY8f/6/3EABAAAAAAAAAAAAAAFAJf/+v3xGQACAAAAAAAAAAAABQBe//z5/2oAAwAAAAAAAAAAAAUAUPv8+f+eAAMAAAAAAAAAAAAEAFD6/vn/pgICAQAAAAAAAAAABQBS+/75/58AAgEAAAAAAAAAAAQAVf39+v+TAAIBAAAAAAAAAAAFAFn+/fr/hQADAQAAAAAAAAAAAwBe//3//3kACAUEBAQDAAAAAAIAY//8/O5TAAAAAAAAAAAAAAADAFP//Pz/yXSCfn5+fn1+XAABAAQAiP75//7////////////HAAIABACB///////+/v7+/v77/rkAAgAEAHry7vLy8vLy8vLy8u/ysQACAAAADhsbGxsbGxsbGxsbGxsUAAAAAAEBIWafz+v7/vTapk0AAAEAAAAAAwCp//////z7/v///7MYAAIAAAADAKr5+/////////z8/84LAQEAAAMAt//wzKeQkrn8//75/2sABAAAAQBqXxsAAAAAADvs/vr9sQADAAAAAAAAAAADBAQGAJH/+P+/AAIAAAAAAgQCAQMDAgIAl//3/aYABAAAAAAAAAAAAAAABVbz+vv/SAADAAAAAAADAEG3tLva/////4EAAgAAAAAAAAQAX//////9758yAAIAAAAAAAAABABe//////vxslcCAAEAAAAAAAADAErPzNPt/////7QLAgEAAAAAAAAAAAAAABVn8vv4/5IAAwAAAAAAAAAAAQEAAABg//v99BcAAgAAAQEAAAAAAAADAxHu//z/QQADAAAAAAQEAwIBAQMDC+v/+/5NAAMBABAJAAAAAAAAAABh//z+/zgAAwQAXN2WXjgiFhgyhPj+/P3qDgABBABZ//////nz8/////35/3wAAwAEAGH//Pv8/v///Pn///+nBAIBAAMAOMXt//////////vMYwABAQAAAAAAABtCZoCNjoFhMwIAAQEAAAAAAAAAAAAAAAIANZCOjpBAAAIAAAAAAAAAAAABAgzY/////3gABAAAAAAAAAAAAAQAnP/5/Pj8cQAEAAAAAAAAAAADAFL/+v7/+/9yAAQAAAAAAAAAAgEZ6v3////7/3IABAAAAAAAAAAEALL//8TK//n/cgAEAAAAAAAABABp//v1JLz/+P9yAAQAAAAAAAIAKPX7/2oAzP/4/3IABAAAAAABAwPI//+xAAHH//j/cgAEAAAAAAQAgf/86BgBAMf/+P9yAAQAAAADADv9+/9QAAUBx//4/3MBBQAAAQEO2f7/kwAAAADG//j/cAABAAAEAI///dkZERAQD8r/+P96DxEAAAMAuP788+vt7e3t+//+//Pt0AYAAwCu+/j+/////////////f/gBgADAL///////////////////+8GAAIAZI+Nj4+Pj4+P5v/8/8CPfwMAAAAAAAAAAAAAAADD//f/aAAAAAAAAAMEBAQEBAQFBMf+9/50BAgAAAAAAAAAAAAAAAEAyv/8/3QABAAAAAAAAAAAAAAAAQC98uzybAAEAAAAAAAAAAAAAAAAABUbGxsMAAAAAAACADCQjpCQkJCQkJCPkHcAAAAAAAMAW///////////////3gAAAAAAAwBV/Pn8/v///////f/TAAAAAAADAFb//P/18vLy8vLw8sgAAAAAAAMAVv/6/1QUFxQUFBQUEQAAAAAAAwBW//r/RAABAAAAAAAAAAAAAAADAFb/+v85AAAAAAABBAEAAAAAAAMAVv/7/pGQqqF/QwIAAwAAAAAAAwBW//z9////////y0EAAwAAAAADAFX7/f//////+Pz//VcAAgAAAAMAW//40rCluOr//vv/+CoBAgAAAgBCgCYAAAAAE4f//fr/pwADAAAAAAAAAAADBAIAAJn/+v7rDwABAAAAAQQCAAAAAAQCM//9/v4uAAMAAAABAAAAAAAAAgEm/f/9/zcAAwAAAAAEAwIBAQIHAEf//P/9KgACAAAJDQAAAAAAAAAJxf76/uMKAAECACTdl1QtGBYrX87//vr/kAADAAIAIPv///7z8v3///z6/+MWAQIAAgAk///7/f///fn8///dLgACAAABABOx5//////////ijBQAAgAAAAAAAAATPWKAjYtzRxAAAAIAAAAAAAAAAAEAADaS0fD9+N2rWwoBAQAAAAABAAqX+f///vz9////QAADAAAAAQIJvv/++v////////tCAAMAAAADAJD/+P3/yHdTW4vS/0cAAwAAAgAn+/z8/4QAAAAAAAJbLgACAAAEAIT/+P+7AAYIBwcHAAAAAAAAAAEAyf76/1AAAAAAAAAABgEAAAABABPu///0DSV1n6iSXRIAAgAAAAIALP7+/9x69f//////5VUAAgAAAwA9//3//P//////+vv//0oAAwADAEX//f///f/FpM7//vv/3QkBAQMAQ//9//3+ZgAAAIP//fz/SQADAwA6//78/8QAAgUAANv/+f6AAAQCACr9//r/iAIFAAQApP/3/5sABAEAFO7/+v96AQQABAGW//f/ngAEAAABzv/5/4wBBQAFAKj/9/6MAAQABACT/vn/zwAABAAH4//6/2IABAADADr//P3/gwoAEZ3//P34HgACAAACALP/+P3/4MXn//34/5UAAwAAAAIBGdf///v////7///FDAIBAAAAAAEAFZvv///////sjgwAAQAAAAAAAAIAACFcgo6DWx4AAAEAAAACACCQj5CQkJCQkJCQkI+QgwgAAQMAO//////////////////1EAABAwA4//7//////////fz7/OgQAAEDADXy8fLy8vLy8u/7//3+2wcBAQAABBQUFBQUFBYVLfL/+v99AAQAAAAAAAAAAAAAAAB0//v+8xsAAgAAAAABAQEBAQICCd//+f+gAAMAAAAAAAAAAAAABABV//z+/jYBAwAAAAAAAAAAAAACAMH++f/CAAIAAAAAAAAAAAAAAwE0/f78/1cABAAAAAAAAAAAAAADAJ7/+f/eCQEBAAAAAAAAAAAAAgAa8v76/3oABAAAAAAAAAAAAAAEAHr/+v7zGgACAAAAAAAAAAAAAAEI3v/5/58AAwAAAAAAAAAAAAAEAFX//P7+NAADAAAAAAAAAAAAAAIAwf74/sEAAgAAAAAAAAAAAAADATT+/vz/VQAEAAAAAAAAAAAAAAMAnv/5/94IAQEAAAAAAAAAAAACABnx/vn/eQAEAAAAAAAAAAAAAAQAff/+//UZAAEAAAAAAAAAAAABAQrS8u3ylAADAAAAAAAAAAAAAAAABR4bGxsHAQEAAAAAAAAAAAAAAAEAAmC55/z86L1mBgACAAAAAAACABq9/////Pz////GIgACAAAAAQEIzP/7/P/////9+//XDQEBAAAEAF7/+f7/q1xZo//++f9uAAQAAAQApf34/5oAAAAAif/4/bMAAwAAAgC3//r/OgMHBgMs//z/xQABAAAEAKb9+P9DAAcHADT/+v20AAMAAAMAWP/2/rQEAAABp/71/2gABAAAAAIDsP///8+HhMr///++BwIBAAAAAQEFdeT8//////zrgQkBAQAAAAABAABd2vz8///8++RqBQABAAAAAQIKtf////7W1fz////CDwIBAAADAJD/9//IMQMCLL7/9/+gAAMAAgAX9Pz98BsAAQEAEej+/PshAAIDAEL/+v+7AAQAAAUArP/5/1EABAMATP75/7oABAAABQCs//j+WwAEAwA3//3+7xcAAgIAEOf+/P9FAAMBAA3p/fv/wSkAACW7//z98hYAAQADAIH/+f3/+c3M9//9+P+SAAMAAAECCLf///z+///++///wg0CAQAAAAEABX3h////////5IUJAAEAAAAAAAEAAA9JdoyNeEwTAAABAAAAAAAAAwAfitLz/fXYlzAAAgAAAAAAAAIAUuj/////////9XUAAwAAAAADAD7+//v///n///v//2oAAwAAAAIDzv/5/9pOIDm1//v98xoAAQADADf//P34LQAAAAfd//n/dgAEAAQAb/74/8UABAEGAI7/+P7BAAEABACK//f/pwEEAAQBb//5/+sPAAEEAI7/9/+rAQMABAJz//r//SsAAgQAff74/9UABAQHAKH/+/3/QAADAwBR//z9/1oAAAAo8P7+/P9OAAQBABHt/fz++ZFce+T//f/8/1QABAADAHH/+/v+//////////z/UQAEAAADAI//////////xt3//P9EAAMAAAABAESi0ubgwHEO3f/9/i0AAwAAAAACAAABCgcAACX8/v/qDwABAAAAAAMGBAAAAAgAdf/4/rsAAgAAAAACAAAAAQIAAB7o/vn/ZgAEAAACADCoRhEAAApK2v/7/uQOAQEAAAIANP//6czG4P//+v7/TgADAAAAAgA1//z//////P///WgAAwAAAAACACjn////////8rA4AAMAAAAAAAAAABNCbIiOf1olAAADAAAAAAAAAAAAAAEAapCOjpByAAAAAAAAAAAAAAABAA/y//////wZAAIAAAAAAAAAAAMASf/6+/v5/1gABAAAAAAAAAAABACR/vv///v/oQADAAAAAAAAAAABBNb//ujl///iCQABAAAAAAAAAgAu/fz/n5b/+v88AAMAAAAAAAAEAHT/9/9gUv/3/4QABAAAAAAAAAIAvP/8/y0f/f3/ywABAAAAAAABABjz///lCQLb//75IwACAAAAAAQAVv/5/68AAKL/9/9mAQQAAAAAAwCg//f/dgUEZ//4/68AAwAAAAEACeH//PwkAAAX+P7/6xAAAQAAAwA7//3/9n92dnrw//z/SgADAAAEAIP/+//+////////+/+SAAQAAAEAyf/8///////////9/9cEAAACACP5/v7+2NPT09PW/f/+/TAAAwQBZv/6/9kDAAAAAADS//n/dQAEAwCv//j/ngAEAAAEAJP/+P++AAIAD+v++v9dAQQAAAQBUf/7/vMYAABJ/////SMAAgAAAgAZ9////1kAAIny7PLFAgEAAAAAAQC48uzylwAAFRsaGxEAAAAAAAAAABAbGhsXAAIAM5COkJCQkJCMfFoqAAACAAAABABg//////////////a8QQACAAAEAFr8+fz9///////7////VgACAAQAW//8//nHxcbL6//++v/sEQEBBABb//r/4gAAAAAUmv/9/P9LAAQEAFv/+v/jCQIDAwAa9v/6/WQABAQAW//6/+MKAwQEABb0//v/UgAEBABb//r/4gAAAAAJh//4//MXAAEEAFv/+//3ube3vN7/////XwADAAQAW//8//////////zmmCcAAwAABABb//z//////////++9bQoAAQAEAFv/+//0mpeXnL76////xA8CAQQAW//6/+EAAAAAADXn/Pf/kQADBABb//r/4wsEBQQGAH3/+f3pDAAEAFv/+v/jBwABAAQDU//8//0qAAQAW//6/+MKAwQDCAFb//v+/zIABABb//r/4QAAAAAAALP/+//6IQAEAFv/+//qSENESGa4//77/dUDAQQAW/77/v/////////7+///XAADBABc////////////////+HcAAgAEAFby7/Ly8vLy8OnXtXkmAAIAAAAAChsbGxsbGxsaFAUAAAADAAAAAAAAAAADAAhgsuD4/fPXoEgDAQAAAAAAAwBB0P////37/v//8hQAAQAAAAIAU/3//fr///////rsFgABAAADASf1/vz9/+mpjaPb//MTAAEAAAMAsP/7/f+qFQAAAAhk3BoAAQACACf7/vz+zQMABAQDAAAZDQAAAAQAcf/7/P9TAAUAAAABAwAAAAAAAwCp//r/7xIBAQAAAAAAAQAAAAAAAMr/+v/KAAEAAAAAAAAAAAAAAQAD3f/6/7MAAwAAAAAAAAAAAAABAAjk//r/qgADAAAAAAAAAAAAAAEABuL/+v+tAAMAAAAAAAAAAAAAAQAB1v/6/7wAAgAAAAAAAAAAAAAAAgC9//r/2wQAAQAAAAAAAAAAAAAEAJL++v77KQICAAAAAAEDAAAAAAMAT//8+/+KAAcCAQIEAAAAAAAAAQEM5f38/fY9AAAAAAAFdRkAAQAABABu//n+//R4LBYnYc/+FQABAAABAgO4//r8///+8vv//+gVAAEAAAABAQ62///++f3//fn/+hcAAQAAAAABAABo0P3///////a0DAEBAAAAAAABAAAEOWiHjYBdKQAAAAACAByQj5CQj4l4WC0BAAACAAAAAAMANP//////////+MxzDAACAAAAAwAw/Pv8/P7//vr////WLwACAAADADH//v//9fL6///7+v/nHAECAAMAMf/+/f9UFCda0f/++v+nAAMAAwAx//79/0EAAAAO0v78/folAAIDADH//v3/RgEFBwBR//z7/24ABAMAMf/+/f9FAAMBARPv//r/pQAEAwAx//79/0UAAwAAAM7/+v/FAAEDADH//v3/RQADAAIAuf/6/9cCAAMAMf/+/f9FAAMAAwCy//r/3gUAAwAx//79/0UAAwADALT/+v/bBAADADH//v3/RQADAAEAwv/6/88AAAMAMf/+/f9FAAMBAAXd//r/uAADAwAx//79/0UAAwMDKPv++v6MAAQDADH//v3/SAQHAwCM//v9/0oAAwMAMf/+/f83AAAAYfr9/P3gCQEBAwAx//7+/6F+k8v///36/14AAwADADH+/f7+//////r7//+TAAMAAAMAMv/////////////mbQACAAAAAwAv8vHy8vLu486jXxIAAgAAAAAAAAUbGxsbGxgPAAAAAAMAAAAAAAACAGWQjpCQkJCQkJCQkI+QKAACAAMAvf////////////////9LAAMAAwCx/Pn8/f/////////9/0cAAwADALP//P/78vLy8vLy8vDyQwADAAMAs//4/70UFxQUFBQUFBQGAAAAAwCz//j/tgAAAAAAAAAAAAAAAAADALP/+P+5BgkGBgYGBgYDAAAAAAMAs//4/7IAAAAAAAAAAAAAAAAAAwCz//r/2nt9e3t7e3l7LQACAAADALP//P////////////9lAAQAAAMAs//8//79/f39/f35/V0ABAAAAwCz//z//fj4+Pj4+PT4WwAEAAADALP/+P+/Gx4bGxsbGxsKAAAAAAMAs//4/7UAAAAAAAAAAAAAAAAAAwCz//j/twIFAgICAgICAQAAAAADALP/+P+4BAcEBAQEBAQEAQAAAAMAs//4/7IAAAAAAAAAAAAAAAAAAwCz//r/236Afn5+fn59fiMAAQADALL+/P7/////////////TAADAAMAtv/////+/v7+/v7+/P5HAAMAAwCq8u/y8vLy8vLy8vLw8kMAAwAAABMbGxsbGxsbGxsbGxsbCAAAAAIAR5COkJCQkJCQkJCQjpBFAAIABACF/////////////////4AABAAEAHz8+Pz8//////////v/egAEAAQAfv/7//7y8vLy8vLy7vJ0AAQABAB+//n/5hsUFRQUFBQUFAoAAAAEAH7/+f/jAwAAAAAAAAAAAAAAAAQAfv/5/+UNBgcGBgYGBgQBAAAABAB+//n/4gAAAAAAAAAAAAAAAAAEAH7/+v/xf3t8e3t7eXtMAAIAAAQAfv/7/////////////6kABAAABAB+//v///39/f39/fn9nQAEAAAEAH7/+//++Pj4+Pj49PiZAAQAAAQAfv/5/+cjGxwbGxsbGxEAAAAABAB+//n/4wEAAAAAAAAAAAAAAAAEAH7/+f/kCgIDAgICAgIBAAAAAAQAfv/5/+QIAAEAAAAAAAAAAAAABAB+//n/5AgAAQAAAAAAAAAAAAAEAH7/+f/kCAABAAAAAAAAAAAAAAQAfv74/uMIAAEAAAAAAAAAAAAABACA//3/5wgAAQAAAAAAAAAAAAAEAHjy7PLZCAABAAAAAAAAAAAAAAAADRsbGxgBAAAAAAAAAAAAAAAAAAAAAQAAMI3O7/3536tTAwABAAAAAAEACZH2////+/z///+3BgEBAAABAgq+///7/P//////++4LAAEAAAMAnf/5/v//yJePsev/4gkAAQADADn/+/397k4AAAAAGJXwCwABAAMApf77/f9QAAMEBAMAAFkTAAEBAA3o//v/xgAEAQAAAAECAAAAAAMANf/++/95AQQAAAAAAAECAAAABABZ//z8/0sAAwABAQEBAQEBAAAEAG7/+v7/MwACAAAAAAAAAAAAAAQAd//6//8sAAAnz8/Pz8zPmQACBAB0//r//y4AADH////////FAAIEAGb/+/7/PQAAMv////36/bsAAgMASf/9/P9eAQEit7fC//z/vQACAgAh+f/7/5sABAAAAB7//P+9AAIAAQHN/vv+6hABBQYELv/8/70AAgAEAHL/+/z/nwAAAAAe//z/vQACAAEBD+T//P3/rj8ZHGX/+/+7AAIAAAMASf//+/3///P2///5/cUAAgAAAAMAXfj///r7///7////lQADAAAAAAMAL6rw///////6w1gBAQAAAAAAAAMAACNagI6GZDEAAAAAAAIAHJCPj5AnAAICAB6Qj4+QJAACAwA0/////0kAAwMAOf////9DAAMDADD8+/r8RAADAwA1/Pv6/D4AAwMAMf/+/f9FAAMDADb//v3/PwADAwAx//79/0UAAwMANv/+/f8/AAMDADH//v3/RQADAwA2//79/z8AAwMAMf/+/f9HAwYGAzj//v3/PwADAwAx//79/zsAAAAALP/+/f8/AAMDADH//v7/yre4uLfG///9/z8AAwMAMf/+//////////////3/PwADAwAx//7//////////////f8/AAMDADH//v//3M/Pz8/Z///9/z8AAwMAMf/+/f9BAAAAADL//v3/PwADAwAx//79/0YBBAQBN//+/f8/AAMDADH//v3/RQADAwA2//79/z8AAwMAMf/+/f9FAAMDADb//v3/PwADAwAx//79/0UAAwMANv/+/f8/AAMDADH//v3/RQADAwA2//79/z8AAwMAMf79/P5FAAMDADb+/fz+PwADAwAy/////0YAAwMAN/////9AAAMDAC/y8fDyQgADAwAz8vHw8jwAAwAABRsbGxsHAAAAAAYbGxsbBwAAAAIAXZCOkJCQkJCQkJCOkGUAAgAABACu////////////////vAADAAAEAKX/+////Pz8/P7//P+zAAMAAAQAnPLu8vT/////9fLv8qoAAwAAAAANFBYURf/+/f9RFBcUDgAAAAAAAAAAAAAx//79/z4AAAAAAAAAAAAAAQEEATb//v3/QwEEAQEAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAwQHBDj//v3/RQQHBAMAAAAAAAAAAAAAJv/+/f80AAAAAAAAAAACAFJ+fn6Z//7+/59+fn5ZAAEAAAQAsf/////+/v7+/////8AAAwAABACl/vr+/////////vv+swADAAAEAJ3y7vLy8vLy8vLy7/KqAAMAAAAAEhsbGxsbGxsbGxsbGxMAAAAAAAABAAZ/kI+QkJCQj5B+AwABAAAAAAEADO7//////////+wFAAEAAAAAAQAL4v/9///+/Pr83AUAAQAAAAABAArW8vDy8vn//f/fBQABAAAAAAAAARIUFBgUjv/5/98FAAEAAAAAAAAAAAAAAACC//n/3wUAAQAAAAAAAAABAQEFAYX/+f/fBQABAAAAAAAAAAAAAAQAhP/5/98FAAEAAAAAAAAAAAAABACE//n/3wUAAQAAAAAAAAAAAAAEAIT/+f/fBQABAAAAAAAAAAAAAAQAhP/5/98FAAEAAAAAAAAAAAAABACE//n/3wUAAQAAAAAAAAAAAAAEAIT/+f/fBQABAAAAAgEAAAAAAAQAhP/5/98FAAEAAAAAAAIAAAAABAGE//n/3wQAAQABADYCAAQDAgEGAJb/+f/XAQABAAQApLodAAAAAAAF3P/6/78AAgAABACU/+uNQRwZPbb//fv/jAAEAAAEAJb5/f//9fP///79+/8xAAIAAAQAnP///fv///v6////hgADAAAAAQEmidT7////////2GkAAgAAAAAAAAAABTJgg4+IbD8IAAEAAAAAAAIARJCMkIIHAAEAAwAukI6NlGEABACA////9A0AAQIAGNz////1MQEEAHf89vzkDAACAgjH//j78TEAAgQAef/5/+cMAAQAqf/6/P9OAAQABAB5//n/5wwCAIj/+vv/agAEAAAEAHn/+f/nEQBn//v6/4YABAAAAAQAef/5/+sARP38+/+jAAQBAAAABAB5//n/3TXt/vv/vQUCAQAAAAAEAHn/+v/t5P/8/+8UAAIAAAAAAAQAef/7/////f/8/V4AAwAAAAAABAB5//v///3///3/6BECAQAAAAAEAHn/+//+/v7+/vz/jwADAAAAAAQAef/7/v7/UJ//+/35LAADAAAABAB5//v9/XgAJfX9+/+6AAMAAAAEAHn/+f/oBQMAhP/7/P9SAAMAAAQAef/5/+cOAAIO4v77/t0KAgEABAB5//n/5wwABABe//z8/38AAwAEAHn/+f/nDAABAgLI//v99CEBAgQAef74/uYMAAEDADv+/Pr/rAADBAB7//3/6gwAAQADAKb/////RQAEAHPy7PLbCwABAAIBHuPx7/LDCgAADRsbGxkBAAAAAAAAExsbGx8GAAAAAHaQjJBTAAIAAAAAAAAAAAAAAAAA3v///5wABAAAAAAAAAAAAAAAAADP/Pb8kgAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+WBAgEBAQEBAQEAAAAAAAA0v/5/4wAAAAAAAAAAAAAAAAAAADS//v/yX6Afn5+fn5+eg4AAAAAANH+/f7/////////////HwAAAAAA1f/////+/v7+/v79/vUdAAAAAADH8vDy8vLy8vLy8vHy6hwAAAAAABYbGxsbGxsbGxsbGxsaAwAABYGQj42QPAACAgA3kI6PkIYKAAAI8v////+pAAMEAKD/////+xMAAAji/Pr6/OYMAAAI4Pz6+/zrEgAACOX//f/9/0MAADr//v/+/+4SAAAI5f/++/j/jAAAgv/5+v7/7hIAAAjl///a1P/RAgDJ/9vT///uEgAACOX//8eY//skGfj/pLv//+4SAAAI5f//yVb//2BU//9iuf//7hIAAAjl///SHPL/r6j/+yXB///uEgAACOX//9oAxP/29f/WAsn//+4SAAAI5f//3QCE//z8/5oAzv//7hIAAAjl///cAEL9+Pf9WADO///uEgAACOX//9oAD/j///8eAMz//+4SAAAI5f//2AIAX3t7ZwEAyv//7hIAAAjl///YAQAAAAAAAQDK///uEgAACOX//9gBAAQEBAQBAMr//+4SAAAI5f//2AEAAQAAAAEAyv//7hIAAAjl///YAQABAAAAAQDK///uEgAACOT+/tcBAAEAAAABAMn+/u0SAAAI6P//2wEAAQAAAAEAzf//8RIAAAjZ8vLNAQABAAAAAQDA8vLiEQAAARgbGxcAAAAAAAAAABYbGxkCAAIAQJCOjpA7AAIAAgA+kIuQRQACBAB4/////74AAgAEAHT///+BAAQEAHH8+Pz7/C8AAwQAbfz0/HgABAQAcv/7//v/lQADBABu//f/egAEBABy//v//f7tEwAFAG7/9/96AAQEAHL/+////P9rAAgAbv/3/3oABAQAcv/6/9b6/tEDBABu//f/egAEBABy//j/gNP//0MAAG7/9/96AAQEAHL/9/9jdf//rAAAbv/3/3oABAQAcv/3/20U+v/2JQBv//f/egAEBABy//f/eQCz/v+GAHL/9/96AAQEAHL/9/95AUr//uUBa//3/3oABAQAcv/3/3YABtP+/0Vd//f/egAEBABy//f/dgAAbf/+rmT/9/96AAQEAHL/9/92AAIU7f/wo//5/3oABAQAcv/3/3YACACW//z3//v/egAEBABy//f/dgAHADD8/f//+/96AAQEAHL/9/92AAQCAL7/+//7/3oABAQAcv72/nYABAQAVP/7/vr+egAEBAB0//v/eAAEAQEI4P////98AAQEAGzy6/JwAAQABAB28u/u8nQABAAADBsaGw0AAAAAAQQbGxsbDQAAAAAAAQAASq7j+vvkslAAAAEAAAAAAAECBpv////8/P///6UKAQEAAAAAAgCl//37//////v8/7MCAgEAAAMAVv/6/v/tm5jp//75/2UABAAAAQPP/vv+5yYAAB7e/vv93AcBAAMAMv7++/9zAAgIAGP//P3/QQADBABx//r//CsCAgICHvf/+v6AAAQEAJ//+v/nDAABAQAE2//6/64AAwIAu//6/9EAAAEAAQDE//r/yQABAADK//r/xAABAAACALf/+v/YAgAAANH/+v+/AAIAAAMAsv/6/94FAAAAz//6/8EAAQAAAwCz//r/3AQAAQDF//r/yQAAAAACALv/+v/SAQADALD/+v/aAwABAAAAzv/6/74AAgQAi/76//IYAAEBAA3p//r/mwAEBABV//z9/0QCBQUDNv7++/9lAAQCABby/vr/rAAAAACd//v++CEAAgADAJz/+v7/iCAefv7++/+tAAMAAAIBHvD/+/7/+Pf///v/9ykBAwAAAAIASvj///r+/vn+//1XAAIAAAAAAAMANr38//////3DPgADAAAAAAAAAAMAADZsi4tuOQAAAwAAAAAAAQBwkI6QkJCPh3JQIwAAAgAAAAABANH////////////yu0sAAgAAAAEAxPz5/P3///77+////3wAAgAAAQDG//z/+vLy9////fz8/z4AAwABAMb/+f+pFBgfRLP//fv+qAADAAEAxv/5/6AAAAAAAtn/+//aAwAAAQDG//n/ogEEAgcBof/6/+wPAAABAMb/+f+jAgUCBwCi//r/6w8AAAEAxv/5/6AAAAAABdz/+//ZAwAAAQDG//n/rBsfJ027//37/qUAAwABAMb//P/8+Pj8///9+/3/OQADAAEAxv/8//79/fz5+v///3MAAgAAAQDG//z/////////8LVEAAIAAAABAMb/+v/Pe3x0YUIZAAACAAAAAAEAxv/5/5sAAAAAAAACAwAAAAAAAQDG//n/pAQHBAQDAQAAAAAAAAABAMb/+f+iAAMAAAAAAAAAAAAAAAEAxv/5/6IAAwAAAAAAAAAAAAAAAQDF/vj+oQADAAAAAAAAAAAAAAABAMn//f+kAAMAAAAAAAAAAAAAAAEAvPLs8poAAwAAAAAAAAAAAAAAAAAVGxsbEQAAAAAAAAAAAAAAAAAAAAEAAEqu4/r75LJQAAABAAAAAAABAgab/////Pz///+kCgEBAAAAAAIApf/9+//////7/P+yAgIBAAADAFb/+v7/7ZuY6f/++v9kAAQAAAEDz/77/ucmAAAe3v77/dsGAQADADL+/vv/cwAICABj//v9/0AAAwQAcf/6//wrAgICAh73//r+gAAEBACf//r/5wwAAQEABNv/+v+tAAMCALv/+v/RAAABAAEAxP/6/8gAAQAAyv/6/8QAAQAAAgC3//r/1wIAAADR//r/vwACAAADALL/+v/eBQAAAM//+v/BAAEAAAMAs//6/90EAAEAxf/6/8kAAAAAAgC7//r/0wEAAwCw//r/2gMAAQAAAM7/+v/AAAIEAIv++v/yGAABAQAN6f/6/50ABAQAVf/8/f9EAgUFAzb+/vv/aAAEAgAW8v76/6wAAAAAnf/7/vokAAIAAwCc//r+/4ggHn7+/vv/tgACAAACAR7w//v+//j3///+//4zAQMAAAACAEr4///6/v/8/v32aAADAAAAAAADADe9/P/////8/5AABAAAAAAAAAADAAA2bouY+v798mAAAgAAAgAkkI+QkJCQjoVsRRQAAAIAAAADAEP/////////////5pkaAAEAAAMAPvz6/Pz////9+f7//+AgAQIAAwA///3///Xy8vz///74/6sAAwADAD///f7/RxQYKHH3/v3+9BcAAgMAP//9/v8zAAAAAIr/+/7/OgADAwA///3+/zgBBAYFU//8/f5GAAMDAD///f7/OgQHBwBj//v+/zUAAwMAP//9/v8oAAAAE8r++f3mCwEBAwA///3//6OJjKPk/////2YAAwADAD///f/////////9+ORrAAIAAAMAP//9//////r6/P6rDQACAAAAAwA///3///Pw///+/P51AAMAAAADAD///f7/RhJD2v/8//okAQIAAAMAP//9/v8zAAAm8v36/6kAAwAAAwA///3+/zgBCQCA//v9/joAAwADAD///f7/NwAEAhDn/vv/wgADAAMAP//9/v83AAMEAHH//Pz/UwADAwA//vz9/jcAAwECCt/++v3YBgIDAED/////OAADAAQAZP////9vAAMAPPLw8fI0AAMAAQIGyfLu8doWAAAHGxsbGwYAAAAAAQAMGxsbHgsAAAADABJzwer8/fDWqGcgAAAAAAAAAgBE3P////z7/v///+8qAAIAAAMAN/r//Pz////////4/zYAAgAAAgHF//r+/9KbjZ7F8v//MwACAAIAJvz+/P+MAgAAAAAcaNE3AAIAAwBI//z/+BYDBwQDAQAABQoAAAADAEn//f39RAAAAwMBAgQAAAAAAAIAKf79/f/oZRAAAAAEAQEBAAAAAAICxf/5////5JtHBwAAAwAAAAAAAgAu6f/9+vv////ZfRMAAwAAAAAAAgAksv////r4/f//4EUAAgAAAAAAAgAAP6Tt/////Pv/+j4AAwAAAAAAAgIAABliuP///vv/1QYBAQAAAAAAAAMDAAAAO97+/f3/PQADAAAAAAMAAAABBAUARv79+/5pAAQAAAgAAAEEAwIBBAYX9//6/3EABAMAOr1BAAAAAAAAAFP//Pv/XAAEAwA3///IeT4gFidq7f79/P0nAAIDADj5+v////jy+////fn/rQACAAMAOf////r7/v/9+f3//9IYAgIAAQELZLjs/////////+CIEAABAAAAAAAAABpIb4iPhmtBDgAAAQAAAAABepCPkJCQkJCQkJCQkI+QggUAAALj///////////////////yCAAAAtj//f////z8/Pz+///9/+YIAAACzfLw8vL0//////Xy8vDy2ggAAAARFBQXFEX//v3/URQXFBQSAQAAAAAAAAAAMf/+/f8+AAAAAAAAAAAAAQEBBAE2//79/0MBBAEBAQAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1/v38/kIAAwAAAAAAAAAAAAADADb/////QwADAAAAAAAAAAAAAAMAMvLx8PI/AAMAAAAAAAAAAAAAAAAGGxsbGwcAAAAAAAAAAgBckIyQcAABAAABAGmQjJBjAAIEAKz////RAAEAAAIAxv///7oABAQAofz2/MQAAQAAAgC5/PX8rgAEBACj//n/xgABAAACALv/+P+wAAQEAKP/+f/GAAEAAAIAu//4/7AABAQAo//5/8YAAQAAAgC7//j/sAAEBACj//n/xgABAAACALv/+P+wAAQEAKP/+f/GAAEAAAIAu//4/7AABAQAo//5/8YAAQAAAgC7//j/sAAEBACj//n/xgABAAACALv/+P+wAAQEAKP/+f/GAAEAAAIAu//4/7AABAQAo//5/8YAAQAAAgC7//j/sAAEBACj//n/xgABAAACALv/+P+wAAQEAKL/+f/GAAEAAAIAu//4/7AABAQAnP/5/8UAAQAAAgG6//j/qQAEBACG/vn/2QADAgIEAND/+f+TAAQEAFz/+/39QwAAAAA5+/77/2kABAIAHvj9/f/nXB4dV+P//f38JwACAAMAn//4/v//9vX///75/6wAAgAAAQIU0////Pr+//r8///bGwICAAAAAQASlOn////////smxcAAQAAAAAAAQAAGVB5jI17UxwAAAIAAAAALZCOkI8YAAEAAAEAEoyQjZA2AAAr/////1QABAAAAwBF/////zkAAQDQ/PX8jQAEAAAEAH789vzcBAAEAJf/+P/EAAEAAAIAtv/4/6YAAwQAVv/7/+8TAAEBAAvl//r/ZQAEAgAe9v/9/0EAAwIANP7+/vwqAAIAAQDK//j/dwAEBABp//n/2AQAAQAEAI3/+P+wAAMEAKP/+P+dAAQAAAMATf/7/+EIAAAD1v/6/1wABAAAAQAX8v/+/S4AACP5/v75IwACAAAAAQDC//n/YgAAVf/6/9ABAQAAAAAEAIT/9/+cAACP//f/lAAEAAAAAAMARf/7/9EBAMb/+f9TAAQAAAAAAQAR7f//9xgO8v//9RwAAQAAAAAAAgC6//n/QTT/+//IAAEAAAAAAAAEAHv/9/90aP/3/4oABAAAAAAAAAMAPP/7/7Kq//r/SwADAAAAAAAAAQAM6P/+8vD///EVAAEAAAAAAAAAAwCx/vv///v+wAACAAAAAAAAAAAEAHL//////v+DAAQAAAAAAAAAAAMAMfHx8vLw8j4AAwAAAAAAAAAAAAABGhsbGxsbAgAAAAAAACGQjpBgAAIAAAAAAAACAFqQjZAqKv///8YAAgAAAAAAAAMAuP///zkL3/z80wEAAAAAAAAAAQDB/PzrGQDJ///nDgABAQICAQAAANb//9sGAKz//vcfAAIAAAAAAQAL5P//wQAAi//6/zMAARgfHxkBABjw//+mAABq//n/TAAL2/v76RUAJv38/4YAAEr/+P9mACz+//7/QwA6//r/aAAALf77/4IAWP/7+f58AE//+v9KAAAV8f//ngCK//3+/7YAYP/7/y8AAAPa//+2ALj/7u7/5gBv//7zGAACAL3//8kG3v+xp//+H33//98FAAQAnf//1y73/3dj//9WjP//xQABBAB7///ga///Riz//5Sg//+pAAQEAFr//+2v//geCOv/zcT//4gABAMAOv///PH/1gQAu//29f3/aQAEAgAg+P///f+lAACB//z//P9KAAMBAAnk//36/20AAEf//P7//i4AAwABAMn++/3/OQAAFvH+/P7wGAABAAMArf/+/+4PAAIAyP/+/+AEAAEABACC8uzytAACBACF8uzyuAABAAAAAAwbGhsQAAEAAAobGhsSAAAAAEWTjZCLEAEBAAABAQqIkI2STwABI/n///+RAAMAAAMAgv////8uAAMAWv/4+v44AAMCACz6+/f/bAADAAMAuf/5/80EAwMBwf/6/8kCAwEAAgEl9f36/3MAAGX/+/z7MwADAAAAAwB4//r98xkP7f36/4wABAAAAAABAwXP//r/p57/+v7eDAIBAAAAAAADADn9/P3///78/0wAAwAAAAAAAAADAJP//P7+/P+pAAMAAAAAAAAAAAECD93//f7+6hsBAgAAAAAAAAAAAAQAZP/7+/99AAQAAAAAAAAAAAABAwTB//z9/9ILAgEAAAAAAAAAAAMAcP/8/f38/4cABAAAAAAAAAACAR/y/f3///78+i8AAwAAAAAAAAMAsf/6/8/J//r/xAEDAAAAAAADAFT/+/z/NCj8/Pv/aAADAAAAAgIQ5P76/5wAAI//+v3uGgECAAADAJb/+v7nEwICDOD++v+oAAMAAwA7/fv7/1sAAwMATv/7+/9LAAMCB9X//f+6AAMAAAMAq//9/+ENAQBx9+7x5SUAAgAAAgEb3/Hu9oAAABsaGhsUAAAAAAAAAAARGxsaHAAIg4+NkHIAAQAAAAABAGmQjo+JDQGY/////zcBAwAAAgEr/////6gCAA7n+vf+vAACAAADAK3/9/ruFgAEAG7//P3/RAADAwA3/f37/34ABAECB9f++v/HAQICALr/+v7iDQIBAAMAUf/8/P9QAABD//38/2EABAAAAAMAwf/5/tIDAMf/+f/OAwIBAAAAAwA4/vz8/05B//z8/0YAAwAAAAAAAwCn//r+2NP++v+2AAMAAAAAAAACASP2/f7///79+y4AAwAAAAAAAAADAIv/+/7+/P+bAAMAAAAAAAAAAAECEun//f7+8RwBAgAAAAAAAAAAAAQAbv/8+/99AAMAAAAAAAAAAAAAAwEw//79/z0BAwAAAAAAAAAAAAADADb//v3/QwADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf79/P5CAAMAAAAAAAAAAAAAAwA2/////0MAAwAAAAAAAAAAAAADADLy8fDyPwADAAAAAAAAAAAAAAAABhsbGxsHAAAAAAAAAAIAHJCPkJCQkJCQkJCQkI+QhgoAAwA0///////////////////7EwADADH//v///////////Pz7/OoSAAMALvLx8vLy8vLy8fL///798xAAAAAEFBQUFBQUFRcVyP/9+/+BAAMAAAAAAAAAAAAAAH3//fz/uAACAQAAAAEBAQEBBABG//z8/+MWAQIAAAAAAAAAAAIBF+X+/Pz8PgADAAAAAAAAAAAABAC1//v7/3UABAAAAAAAAAAAAAQAd//7+/+uAAQAAAAAAAAAAAADADv8/Pz/3RECAgAAAAAAAAAAAgIQ3v/8/Pk2AAMAAAAAAAAAAAAEAKv/+/v/awAEAAAAAAAAAAAABABr//v7/6QABAAAAAAAAAAAAAMAMvj8+//VCwIBAAAAAAAAAAABAgvW//v/+jIDBwQEBAQEBAEAAAMAoP/7/fdNAAAAAAAAAAAAAAADAFf/+/3/5HmAfn5+fn5+fX4cAAQAh/36/v7//////////////zwABACB///////+/v7+/v7+/vz+OAAEAHry7vLy8vLy8vLy8vLy8PI1AAAADhsbGxsbGxsbGxsbGxsbGwYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQICAgIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABABUsKyssFwABAAAAAAAAAAAAAAQAff/+/v+HAAQAAAAAAAAAAAAABAB8//v7/4UABAAAAAAAAAAAAAAEAHv++vr+hAAEAAAAAAAAAAAAAAQAfv////+HAAQAAAAAAAAAAAAABAB28u7u8n4ABAAAAAAAAAAAAAAAAA0bGxsbDgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAgICAgICAgIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGiUlJSUlJSUlHAAAAAAAAAAAAgCy/vv+/v7++/7BAAEAAAAAAAACALH++/7+/v77/sAAAQAAAAAAAAIAt///////////xwABAAAAAAAAAgCb3tve3t7e296oAAEAAAAAAAAAAAIDAwMDAwMDAwIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQEBAQEBAQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeJCRRQACAAAAAAAAAAAAAAADAD7///8sAAIAAAAAAAAAAAAAAAIAv/39jwADAAAAAAAAAAAAAAADAEH//vQeAQIAAAAAAAAAAAAAAAIAv///kQADAAAAAAAAAAAAAAADAEP//vMdAQIAAAAAAAAAAAAAAAIAwf//jwADAAAAAAAAAAAAAAADAEX//vIbAQIAAAAAAAAAAAAAAAIAw/7/jQADAAAAAAAAAAAAAAADAEf//vEaAQIAAAAAAAAAAAAAAAIBxf7/igADAAAAAAAAAAAAAAADAEn//vAZAQIAAAAAAAAAAAAAAAIBxv7/iAAEAAAAAAAAAAAAAAAEAEv//u8XAQIAAAAAAAAAAAAAAAICyP7/hgADAAAAAAAAAAAAAAADAE3//u4WAQIAAAAAAAAAAAAAAAICyv7/hAADAAAAAAAAAAAAAAADAE///u0VAQIAAAAAAAAAAAAAAAICzP7/gQAEAAAAAAAAAAAAAAAEAFD//u0UAQIAAAAAAAAAAAAAAAEFzv7/fQADAAAAAAAAAAAAAAADAFL//+kUAQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgQEBAQCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAEycmpqcUgACAAAAAAAAAAAAAAQAhf////+OAAQAAAAAAAAAAAAABAB6+/f3+4MABAAAAAAAAAAAAAAEAHr79/f7gwAEAAAAAAAAAAAAAAQAhf////+OAAQAAAAAAAAAAAAAAgBJl5WVl08AAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwYGBgYDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABABUsKyssFwABAAAAAAAAAAAAAAQAff/+/v+HAAQAAAAAAAAAAAAABAB8//v7/4UABAAAAAAAAAAAAAAEAHv++vr+hAAEAAAAAAAAAAAAAAQAfv////+HAAQAAAAAAAAAAAAABAB28u7u8n4ABAAAAAAAAAAAAAAAAA0bGxsbDgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMEBAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQBfgYFnAAEAAAAAAAAAAAAAAAACAMr//9oAAQAAAAAAAAAAAAAAAAIAufv7yAABAAAAAAAAAAAAAAAAAgC8///LAAEAAAAAAAAAAQQEBAQGBL3//8wEBQQEBAQBAAAAAAAAAAAAt///xwAAAAAAAAAAACWXlpeXmJfk///ql5eXl5aXKgAAQv////////////////////9LAABB/////////////////////0oAACy3tbe3t7fs///wt7e3t7W3MwAAAAAAAAAAALn//8gAAAAAAAAAAAABAwMDAwUDvf//zAMEAwMDAwEAAAAAAAAAAgC8///LAAEAAAAAAAAAAAAAAAACALn7+8gAAQAAAAAAAAAAAAAAAAIAyf//2QABAAAAAAAAAAAAAAAAAQB4o6OBAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwQEAwAAAAAAAAAA"), (c) => c.charCodeAt(0));
function chartLabels(raw, stride, pw, ph, scale, offset, ink3) {
  function mask(index, w, h) {
    const id = index + ":" + w + ":" + h;
    if (glyphMasks.has(id)) return glyphMasks.get(id);
    const a = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = Math.max(0, Math.min(19, (i + 0.5) * 20 / w - 0.5));
      const y = Math.max(0, Math.min(21, (j + 0.5) * 22 / h - 0.5));
      const dx = x - Math.floor(x), dy = y - Math.floor(y);
      const k = index * 440 + Math.floor(y) * 20 + Math.floor(x);
      const r = x >= 19 ? 0 : 1, b = y >= 21 ? 0 : 20;
      a[j * w + i] = Math.round((1 - dy) * ((1 - dx) * coverage[k] + dx * coverage[k + r]) + dy * ((1 - dx) * coverage[k + b] + dx * coverage[k + b + r]));
    }
    if (a.length <= 2048) {
      if (glyphMasks.size >= 384) glyphMasks.delete(glyphMasks.keys().next().value);
      glyphMasks.set(id, a);
    }
    return a;
  }
  return function label(x, y, value, color = ink3, size = 2) {
    const w = Math.round(5 * size * scale), h = Math.round(7 * size * scale), top = Math.round(y * scale);
    for (const ch of String(value).toUpperCase()) {
      const left = Math.round((offset() + x) * scale), index = chartAlphabet.indexOf(ch);
      x += size * 6;
      if (index < 0 || ch === " ") continue;
      const a = mask(index, w, h);
      for (let j = Math.max(0, -top); j < Math.min(h, ph - top); j++) {
        let pos = (top + j) * stride + 1 + 3 * Math.max(0, left);
        for (let i = Math.max(0, -left); i < Math.min(w, pw - left); i++, pos += 3) {
          const alpha = a[j * w + i];
          if (!alpha) continue;
          if (alpha === 255) {
            raw[pos] = color[0];
            raw[pos + 1] = color[1];
            raw[pos + 2] = color[2];
            continue;
          }
          for (let k = 0; k < 3; k++) raw[pos + k] = Math.round((raw[pos + k] * (255 - alpha) + color[k] * alpha) / 255);
        }
      }
    }
  };
}
var ink = [23, 41, 72];
var muted = [84, 103, 128];
var grid = [222, 230, 241];
var blue = [0, 0, 255];
var red = [255, 0, 0];
var fmt22 = /* @__PURE__ */ __name((v) => Number.isFinite(v) ? v.toFixed(2) : "-", "fmt");
function samePlotWindow(name, from, to) {
  const period = {
    VWAP_STANDARD: 864e5,
    VWAPH: 864e5,
    VWAPL: 864e5,
    VWAPC: 864e5,
    AVWAP15M: 9e5,
    AVWAP30M: 18e5,
    AVWAP1H: 36e5,
    AVWAP4H: 144e5
  }[name];
  return !period || Number.isFinite(from) && Number.isFinite(to) && Math.floor(from / period) === Math.floor(to / period);
}
function drawAlert629(page, label, rect, digits) {
  const { trade: t, active: active3, current, action } = page;
  const white = [248, 250, 255], soft = [185, 207, 237], blue3 = [125, 211, 252], red3 = [253, 153, 160], gold = [253, 219, 121], card = [30, 52, 102];
  const num = (n) => Number.isFinite(n) ? n.toFixed(digits) : "--";
  const time = (n) => Number.isFinite(n) ? formatIstTimestamp2(n) : "WAIT DATA";
  const sideColor = (s) => s === "BUY" ? blue3 : s === "SELL" ? red3 : gold;
  function line(x, y, value, color = white, width = 674, size = 2) {
    const text = String(value).replaceAll("_", " ");
    const font = Math.min(size, Math.max(1, Math.floor(width / (6 * text.length) * 10) / 10));
    const limit = Math.floor(width / (6 * font));
    label(x, y, text.length > limit ? text.slice(0, limit - 3) + "..." : text, color, font);
  }
  const row = (y, a, b) => {
    line(22, y, a, white, 330);
    line(366, y, b, white, 330);
  };
  const section = (y, height, title, color) => {
    rect(10, y, 700, height, card);
    rect(10, y, 4, height, color);
    line(22, y + 10, title, color);
  };
  line(14, 304, page.frame + " / " + (page.strategy.length > 100 ? page.ids.join(" ") : page.strategy), blue3, 692, 2.4);
  section(335, 200, active3 ? "RUNNING / " + t.side + " / EXIT T" + t.rr : "NO ACTIVE POSITION" + (t?.exit ? " / " + t.exit.action : ""), active3 ? sideColor(t.side) : gold);
  if (t) {
    row(373, "LAST " + t.side + " " + t.frame + " / " + num(t.entry), time(t.closed));
    row(400, "CURRENT " + num(current), "ORIGINAL SL " + num(t.stop));
    const mark = active3 ? current : t.exit?.price;
    const points = (mark - t.entry) * (t.side === "BUY" ? 1 : -1);
    row(427, (active3 ? "RUNNING " : "EXIT ") + num(points) + " PTS", "MAX FAVORABLE " + (t.incomplete ? "N/A" : num(t.best)));
    t.targets.forEach(({ rr, price, hit }, i) => {
      const status = hit ? "HIT" : !price || t.incomplete ? "N/A" : active3 ? "PENDING" : "CLOSED";
      line(i % 2 ? 366 : 22, 461 + 30 * Math.floor(i / 2), "T" + rr + "  " + num(price) + "  " + status, hit ? blue3 : soft, 330);
    });
  } else {
    line(22, 390, "CURRENT " + num(current), white, 660, 3);
    line(22, 446, "LAST SIGNAL / WAIT DATA", soft);
    line(22, 481, "ENTRY / SL / TARGETS UNAVAILABLE", soft);
  }
  section(545, 166, "OPPORTUNITY / " + page.opportunity, sideColor(action));
  line(22, 581, page.reasons.join(" / ") || (t?.exit && action === t.exit.action ? action + " " + num(t.exit.price) + " / " + time(t.exit.closed) : "SIGNAL " + action), gold);
  if (!active3 && page.watch && !page.potential && action === "WAIT") {
    row(612, "CLOSE ABOVE " + num(page.watch[1]), "CLOSE BELOW " + num(page.watch[0]));
  } else row(612, (active3 ? "ENTRY " : "POTENTIAL ") + num(page.potential), "STATUS " + page.confirmation);
  row(642, "SL " + num(page.stop), "NEXT " + (page.next ? "T" + page.next.rr + " " + num(page.next.price) : "--"));
  line(22, 677, "REMAINING PRICE RR " + (page.remaining ? "1:" + num(page.remaining) : "--") + " / TO NEXT TARGET", soft);
  section(721, 115, "KEY LEVELS / " + page.frame, blue3);
  row(759, "SUPPORT " + num(page.support), "RESISTANCE " + num(page.resistance));
  const v = page.volume;
  line(22, 797, "VOL " + (v?.status === "OK" ? num(v.ratio) + "X " + v.strength : "WAIT DATA") + " / ADX " + num(page.adx) + " / RSI " + num(page.rsi));
  line(14, 852, time(page.closed) + " / AUTO ORDERS OFF", soft);
}
async function workerChartPng(chart) {
  const digits = ["XRPUSD", "SOLUSD"].includes(chart?.market) ? 4 : 2;
  const marketPrice2 = (v) => Number.isFinite(v) ? v.toFixed(digits) : "-";
  const panels = chart?.panels ?? [chart], summary = chart?.summary;
  if (!panels.length || panels.length > 10 || summary?.length > 10) throw Error("INVALID_CHART");
  const compact = !!chart?.compact && !summary;
  const w = compact ? 1440 : 720, h = summary ? chart.page ? 880 : summary.some((p) => p.plan || Number.isFinite(p.eventPrice)) ? 610 : 470 : (compact ? 660 : 540) * (compact ? Math.ceil(panels.length / 2) : panels.length), scale = (w + h) * 2 > 1e4 ? 1.5 : 2, pw = w * scale, ph = h * scale, stride = pw * 3 + 1;
  let offsetX = 0;
  const raw = new Uint8Array(stride * ph).fill(255);
  for (let i = 0; i < ph; i++) raw[i * stride] = 0;
  function rect(x, y, width, height, color) {
    const left = Math.max(0, Math.round((x + offsetX) * scale)), right = Math.min(pw, Math.round((x + offsetX + width) * scale)), top = Math.max(0, Math.round(y * scale)), bottom = Math.min(ph, Math.round((y + height) * scale));
    if (right <= left || bottom <= top) return;
    const first = top * stride + 1 + left * 3, len = (right - left) * 3;
    for (let k = 0; k < len; k += 3) {
      raw[first + k] = color[0];
      raw[first + k + 1] = color[1];
      raw[first + k + 2] = color[2];
    }
    for (let j = top + 1; j < bottom; j++) raw.copyWithin(j * stride + 1 + left * 3, first, first + len);
  }
  __name(rect, "rect");
  const label = chartLabels(raw, stride, pw, ph, scale, () => offsetX, ink);
  if (summary) {
    const bg = [23, 37, 84], tile = [23, 37, 84], white = [255, 255, 255], soft = [203, 213, 225], green = [147, 197, 253], bear = [248, 113, 113], amber = [253, 224, 71];
    rect(0, 0, w, h, bg);
    label(16, 13, "629 / " + (chart.market ?? "BTCUSD") + " - MTF TREND", white, 3);
    summary.forEach((p, i) => {
      const x = 10 + i % 5 * 142, y = 58 + Math.floor(i / 5) * 121;
      const d = p.missing ? "WAIT DATA" : p.direction ?? "MIXED";
      const c = d === "LONG" ? green : d === "SHORT" ? bear : amber;
      rect(x, y, 132, 111, c);
      rect(x + 2, y + 2, 128, 107, tile);
      label(x + 8, y + 7, p.tf, white, 3);
      if (!p.missing) label(x + 8, y + 33, "A:" + p.above + " B:" + p.below, white, 2);
      label(x + 8, y + 60, d, c, 2);
      const xd = p.crossDirection ?? "N/A";
      label(x + 8, y + 80, "X:" + xd, xd === "BEAR" ? bear : xd === "BULL" ? green : xd === "MIXED" ? amber : soft, 2);
      label(x + 8, y + 98, "NEW:" + (p.freshCount ?? 0), soft, 1);
      if (Number.isFinite(p.closedAt)) label(x + 48, y + 98, formatIstTimestamp2(p.closedAt).slice(5, 16), soft, 1);
    });
    if (chart.page) drawAlert629(chart.page, label, rect, digits);
    else {
      const m = summary.find((p) => String(p.tf).toLowerCase() === "5m");
      rect(10, 304, 700, 114, tile);
      label(20, 313, "5M CLOSE", soft, 2);
      label(370, 313, "5M ATR", soft, 2);
      label(20, 333, marketPrice2(m?.close), white, 3);
      label(370, 333, fmt22(m?.atr), white, 3);
      label(20, 364, "TREND: " + (m?.direction ?? "WAIT DATA"), m?.direction === "SHORT" ? bear : m?.direction === "LONG" ? green : amber, 2);
      label(370, 364, "ENTRY: " + (m?.signal ?? "WAIT"), m?.signal === "BUY" ? green : m?.signal === "SELL" ? bear : amber, 2);
      label(20, 393, "RANGE: " + (m?.phase ?? "WAIT DATA").replaceAll("_", " "), white, 2);
      const stamp = m?.closedAt ? ist(m.closedAt) : "WAIT DATA";
      label(w - 12 - stamp.length * 12, 428, stamp, soft, 2);
      label(20, 450, "X: LATEST HISTORICAL CROSSES / AUTO ORDERS OFF", soft, 2);
      const e = summary.find((p) => p.plan || Number.isFinite(p.eventPrice));
      if (e) {
        const c = e.signal === "BUY" ? green : e.signal === "TARGET" ? [22, 163, 74] : bear;
        rect(10, 474, 700, 126, tile);
        rect(10, 474, 700, 30, c);
        label(20, 480, e.tf + " " + (chart.historicalTest ? e.signal + " / HISTORICAL TEST" : { BUY: "BUY / LONG - ENTRY CONFIRMED", SELL: "SELL / SHORT - ENTRY CONFIRMED", TARGET: "TARGET HIT", SL: "STOP LOSS HIT", EXIT: "EXIT" }[e.signal] ?? e.signal), [15, 23, 42], 2);
        if (e.plan) {
          label(20, 515, "ENTRY " + fmt22(e.plan.entry), white, 3);
          label(20, 542, "SL " + fmt22(e.plan.stop), white, 3);
          label(20, 569, "TARGET " + fmt22(e.plan.target) + " NET 1:" + e.plan.rr, white, 2);
        } else label(20, 525, "LEVEL " + fmt22(e.eventPrice), white, 3);
      }
    }
    if (chart.historicalTest) {
      label(475, 10, "TEST", amber, 2);
      rect(530, 16, 28, 2, amber);
      label(475, 30, "NOT LIVE ENTRY", white, 2);
    }
  } else panels.forEach((p, index) => {
    offsetX = compact ? index % 2 * 720 : 0;
    const top = (compact ? Math.floor(index / 2) : index) * (compact ? 660 : 540);
    rect(0, top, 720, 42, [237, 243, 252]);
    if (p?.missing) {
      label(18, top + 12, p.tf + " / WAIT DATA");
      if (p.reason) label(18, top + 48, String(p.reason).slice(0, 110), muted, 1);
      return;
    }
    const rows = p?.candles?.slice(-60);
    if (!rows?.length || rows.some((c) => !["open", "high", "low", "close"].every((k) => Number.isFinite(c[k])) || c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close))) throw Error("INVALID_CHART");
    const end = rows.at(-1);
    label(12, top + 11, p.tf ?? "BTC", ink, 3);
    label(86, top + 14, (chart.market ?? "BTCUSD") + "  " + marketPrice2(end.close));
    if (p.study) label(350, top + 14, p.study.replace("_", " "), muted);
    else if (Number.isFinite(p.atr)) label(350, top + 14, "ATR " + fmt22(p.atr), muted);
    if (Number.isFinite(p.closedAt)) label(534, top + 14, ist(p.closedAt), muted);
    if (compact) {
      const direction = p.direction ?? "MIXED", signal = p.signal ?? "WAIT", phase = (p.phase ?? "NO RETEST").replaceAll("_", " ");
      const green = [23, 37, 84], bear = [180, 35, 45], amber = [250, 210, 75], white = [255, 255, 255];
      rect(0, top, 720, 42, [237, 243, 252]);
      label(10, top + 8, p.tf, ink, 2);
      rect(65, top + 4, 100, 22, direction === "LONG" ? green : direction === "SHORT" ? bear : amber);
      label(72, top + 8, direction, direction === "LONG" || direction === "SHORT" ? white : ink, direction.length > 7 ? 1 : 2);
      rect(170, top + 4, 100, 22, signal === "BUY" ? blue : ["SELL", "SL", "EXIT"].includes(signal) ? red : ["HOLD", "TARGET", "RUNNING"].includes(signal) ? [0, 128, 0] : [255, 215, 0]);
      label(176, top + 8, signal, ["BUY", "SELL", "HOLD", "SL", "EXIT", "TARGET", "RUNNING"].includes(signal) ? white : ink, 2);
      rect(275, top + 4, 205, 22, [220, 230, 240]);
      label(280, top + 9, phase, ink, 1);
      label(490, top + 7, (chart.market ?? "") + " " + marketPrice2(end.close), ink, 2);
      if (Number.isFinite(p.closedAt)) label(490, top + 29, ist(p.closedAt), muted, 1);
      if (p.statusText) label(10, top + 30, p.statusText.slice(0, 76), ink, 1);
      else if (Number.isFinite(p.atr)) label(10, top + 30, "ATR " + fmt22(p.atr), muted, 1);
    }
    if (p.plot) {
      const values2 = p.plot.filter(Number.isFinite);
      if (!values2.length) return label(20, top + 180, "WAIT DATA");
      const low = Math.min(...values2), high = Math.max(...values2);
      const y = /* @__PURE__ */ __name((v) => top + 88 + (high - v) * 246 / (high - low || 1), "y");
      for (let j = 0; j <= 4; j++) {
        rect(14, top + 88 + j * 61.5, 574, 1, grid);
        label(596, top + 82 + j * 61.5, fmt22(high - j * (high - low) / 4), muted, 1);
      }
      for (let j = 1; j < p.plot.length; j++) {
        const a = p.plot[j - 1], b = p.plot[j];
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        const n = Math.max(12, Math.ceil(Math.abs(y(a) - y(b))));
        for (let i = 0; i <= n; i++) rect(14 + 570 * (j - 1 + i / n) / (p.plot.length - 1), y(a) + (y(b) - y(a)) * i / n, 3, 3, blue);
      }
      label(16, top + 366, p.study + "  " + fmt22(values2.at(-1)));
      return;
    }
    const lines = Object.entries(p.overlays ?? {}).filter(([, o]) => o.enabled !== false && Array.isArray(o.values));
    const levels = (p.levels ?? []).filter(Number.isFinite);
    const values = [...rows.flatMap((c) => [c.high, c.low]), ...lines.flatMap(([, o]) => o.values.slice(-rows.length).filter(Number.isFinite)), ...p.study ? levels : []];
    const min = Math.min(...values), max = Math.max(...values), pad = (max - min || 1) * 0.04;
    const lo = min - pad, hi = max + pad, span = hi - lo;
    const height = compact ? p.volume ? 440 : 550 : p.volume ? 260 : 324;
    const plotWidth = compact ? 520 : 582;
    const X = /* @__PURE__ */ __name((i) => Math.round(10 + (i + 0.5) * plotWidth / rows.length), "X"), Y = /* @__PURE__ */ __name((v) => top + 58 + Math.round((hi - v) * height / span), "Y");
    for (let i = 0; i <= 4; i++) {
      const y = top + 58 + i * height / 4;
      rect(8, y, plotWidth + 4, 1, grid);
      if (!compact) label(602, y - 6, fmt22(hi - i * span / 4), muted);
    }
    for (const level of levels.filter((v) => v >= lo && v <= hi)) for (let x = 10; x < plotWidth + 8; x += 12) rect(x, Y(level), 7, 2, muted);
    const peak = Math.max(1, ...rows.map((c) => c.volume ?? 0), ...(p.volumeLine ?? []).filter(Number.isFinite));
    for (const [name, o] of lines) {
      const a = o.values.slice(-rows.length), offset = rows.length - a.length;
      const color = /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((v) => parseInt(v, 16)) : ink;
      const width = Number.isInteger(o.width) && o.width >= 1 && o.width <= 5 ? o.width : 2;
      for (let i = 1; i < a.length; i++) {
        if (!Number.isFinite(a[i - 1]) || !Number.isFinite(a[i])) continue;
        if (!samePlotWindow(name, rows[i - 1 + offset].ts, rows[i + offset].ts)) continue;
        const x = X(i - 1 + offset), y = Y(a[i - 1]), dx = X(i + offset) - x, dy = Y(a[i]) - y, n = Math.max(dx, Math.abs(dy));
        for (let j = 0; j < n; j++) {
          const pos = x + j * dx / n;
          if (o.style === "dashed" && pos % 12 >= 8 || o.style === "dotted" && pos % 8 >= 2) continue;
          rect(pos - Math.floor(width / 2), y + j * dy / n - Math.floor(width / 2), width, width, color);
        }
      }
    }
    rows.forEach((c, i) => {
      const x = X(i), color = c.close >= c.open ? blue : red;
      const bodyTop = Y(Math.max(c.open, c.close)), bodyBottom = Y(Math.min(c.open, c.close));
      const wickTop = c.high > Math.max(c.open, c.close) ? Math.min(Y(c.high), bodyTop - 1) : bodyTop;
      const wickBottom = c.low < Math.min(c.open, c.close) ? Math.max(Y(c.low), bodyBottom + 1) : bodyBottom;
      rect(x - 0.5, wickTop, 1, wickBottom - wickTop + 1, color);
      rect(x - 2.5, bodyTop, 5, Math.max(1, bodyBottom - bodyTop + 1), color);
      const vol = Math.round((compact ? 110 : 57) * c.volume / peak);
      if (p.volume && vol > 0) rect(x - 3, top + (compact ? 620 : 398) - vol, 7, vol, color);
    });
    drawChartMarkers629({ p, rows, span: RESOLUTION_MS2[p.tf], X, Y, rect, label, top: top + 58, plotHeight: height, plotWidth });
    if (p.volume) {
      label(compact ? 569 : 604, top + (compact ? 520 : 374), p.volumeMA ?? "VOL", muted);
      if (compact && p.volumeStrength) label(569, top + 540, p.volumeStrength + " " + fmt22(p.volumeRatio) + "X", ink, 1);
      for (let i = 1; i < (p.volumeLine?.length ?? 0); i++) {
        const a = p.volumeLine[i - 1], b = p.volumeLine[i];
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        const n = Math.ceil(Math.max(X(i) - X(i - 1), (compact ? 110 : 57) * Math.abs(a - b) / peak));
        for (let j = 0; j <= n; j++) rect(X(i - 1) + (X(i) - X(i - 1)) * j / n, top + (compact ? 620 : 398) - (compact ? 110 : 57) * (a + (b - a) * j / n) / peak, 2, 2, [255, 144, 0]);
      }
    }
    if (Number.isFinite(p.closedAt)) {
      label(10, top + (compact ? 638 : 407), ist(p.closedAt), muted, 1);
      label(250, top + (compact ? 638 : 407), "O " + marketPrice2(end.open) + " H " + marketPrice2(end.high) + " L " + marketPrice2(end.low) + " C " + marketPrice2(end.close), muted, 1);
    }
    if (!compact) Object.entries(p.overlays ?? {}).filter(([, o]) => o.enabled !== false && Array.isArray(o.values)).slice(0, 15).forEach(([k, o], i) => {
      const v = o.values.at(-1), color = /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((x2) => parseInt(x2, 16)) : ink;
      const x = 10 + i % 3 * 236, y = top + 425 + Math.floor(i / 3) * 19;
      rect(x, y + 3, 10, 3, color);
      label(x + 14, y, k + " " + fmt22(v) + " " + (end.close > v ? "ABOVE" : end.close < v ? "BELOW" : "EQUAL"), ink, 1);
    });
    if (compact) {
      const ladder = [{ name: "CLOSE", value: end.close, color: end.close >= end.open ? blue : red }, ...Object.entries(p.overlays ?? {}).filter(([, o]) => o.enabled !== false && Array.isArray(o.values)).map(([name, o]) => ({ name, value: o.values.at(-1), color: /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((v) => parseInt(v, 16)) : ink }))].filter((o) => Number.isFinite(o.value)).sort((a, b) => b.value - a.value);
      rect(539, top + 48, 181, 450, [245, 248, 252]);
      label(546, top + 54, "PRICE / DIFF", ink, 2);
      const pitch = Math.min(38, Math.floor(420 / ladder.length));
      ladder.forEach((o, i) => {
        const y = top + 76 + i * pitch, close = o.name === "CLOSE", d = o.value - end.close;
        const name = o.name.replace("VWAP_STANDARD", "DAILY VWAP");
        const price = marketPrice2(o.value), diff = close ? "" : (d > 0 ? "+" : "") + marketPrice2(d);
        const fg = close ? o.color : d > 0 ? red : d < 0 ? [0, 128, 0] : ink;
        rect(540, y, 177, pitch - 2, close ? [220, 235, 255] : [255, 255, 255]);
        if (!close) rect(541, y, 5, pitch - 2, o.color);
        const big = pitch >= 30;
        const size = big ? 1.45 : 1;
        label(550, y + 2, name, fg, Math.min(size, 160 / (name.length * 6)));
        const priceSize = Math.min(big ? 1.7 : 1, 157 / (6 * (price.length + diff.length + 1)));
        const baseline = y + (big ? 16 : Math.floor(pitch / 2));
        label(550, baseline, price, fg, priceSize);
        label(712 - diff.length * 6 * priceSize, baseline, diff, d > 0 ? red : d < 0 ? [0, 128, 0] : ink, priceSize);
      });
      if (chart.historicalTest) {
        rect(539, top + 563, 178, 53, [23, 37, 84]);
        label(554, top + 570, "TEST", [253, 224, 71], 2);
        rect(608, top + 576, 28, 2, [253, 224, 71]);
        label(548, top + 592, "NOT LIVE ENTRY", [255, 255, 255], 1.85);
      }
    }
    if (compact) {
      for (const i of [0, Math.floor((rows.length - 1) / 2), rows.length - 1]) {
        const ts = rows[i].ts;
        if (Number.isFinite(ts)) label(Math.min(plotWidth - 32, Math.max(10, X(i) - 15)), top + 624, formatIstTimestamp2(ts).slice(11, 16), muted, 1);
      }
    }
    if (compact && p.levelText) label(10, top + 650, p.levelText.slice(0, 116), ink, 1);
    else if (levels.length) label(10, top + (compact ? 650 : 510), "LEVELS " + levels.slice(0, 4).map(fmt22).join(" / "), muted, 1);
  });
  const compressed = new Uint8Array(await new Response(new ReadableStream({ start(c) {
    c.enqueue(raw);
    c.close();
  } }).pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  return join(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", join(u32(pw), u32(ph), new Uint8Array([8, 2, 0, 0, 0]))), chunk("IDAT", compressed), chunk("IEND", new Uint8Array()));
}
__name(workerChartPng, "workerChartPng");
var enc2 = new TextEncoder();
var bytes = /* @__PURE__ */ __name((s) => enc2.encode(s), "bytes");
var concat = /* @__PURE__ */ __name((...parts) => {
  const a = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    a.set(p, i);
    i += p.length;
  }
  return a;
}, "concat");
var decode = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0)), "decode");
var encode = /* @__PURE__ */ __name((a) => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_"), "encode");
async function derive(secret, salt, info, length) {
  const k = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, length * 8));
}
__name(derive, "derive");
function workerWebPush(env, { fetchFn = fetch } = {}) {
  return async (subscription, payload, { TTL = 120 } = {}) => {
    let stage = "INVALID_PUSH_ENDPOINT";
    try {
      const endpoint = new URL(subscription.endpoint);
      if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.port || endpoint.hash || endpoint.pathname === "/" || !["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(endpoint.hostname)) throw Error("INVALID_PUSH_ENDPOINT");
      if (subscription.expirationTime != null && !(Number(subscription.expirationTime) > Date.now())) throw Error("PUSH_EXPIRED");
      stage = "INVALID_PUSH_KEYS";
      const ua = decode(subscription.keys.p256dh), auth = decode(subscription.keys.auth), pub = decode(env.VAPID_PUBLIC_KEY.trim()), priv = decode(env.VAPID_PRIVATE_KEY.trim());
      if (ua.length !== 65 || auth.length !== 16 || pub.length !== 65 || priv.length !== 32) throw Error("INVALID_PUSH_KEYS");
      const data = bytes(payload);
      if (data.length > 3993) throw Error("PUSH_TOO_LARGE");
      const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const server = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
      const receiver = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
      stage = "PUSH_ENCRYPTION";
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: receiver }, pair.privateKey, 256));
      const ikm = await derive(shared, auth, concat(bytes("WebPush: info\0"), ua, server), 32);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await derive(ikm, salt, bytes("Content-Encoding: aes128gcm\0"), 16);
      const nonce = await derive(ikm, salt, bytes("Content-Encoding: nonce\0"), 12);
      const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
      const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(data, new Uint8Array([2]))));
      const header = concat(salt, new Uint8Array([0, 0, 16, 0, 65]), server);
      stage = "VAPID_PAIR_INVALID";
      const signing = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: encode(pub.slice(1, 33)), y: encode(pub.slice(33)), d: encode(priv), ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
      const jwt = encode(bytes(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." + encode(bytes(JSON.stringify({ aud: endpoint.origin, exp: Math.floor(Date.now() / 1e3) + 3600, sub: "https://asstrades-ship-it.github.io/629/" })));
      const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signing, bytes(jwt));
      const verifier = await crypto.subtle.importKey("raw", pub, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, sig, bytes(jwt))) throw Error(stage);
      stage = "PUSH_NETWORK";
      const r = await fetchFn(endpoint.href, { method: "POST", redirect: "manual", headers: { Authorization: "vapid t=" + jwt + "." + encode(sig) + ", k=" + encode(pub), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(Math.max(0, Math.min(3600, Number(TTL) || 120))) }, body: concat(header, ciphertext), signal: AbortSignal.timeout(15e3) });
      if (r.status >= 300 && r.status < 400) throw Error("PUSH_REDIRECT");
      if (!r.ok) throw Object.assign(Error("PUSH_HTTP_" + r.status), { statusCode: r.status });
    } catch (e) {
      if (stage === "PUSH_NETWORK" && Number.isInteger(e.statusCode) && e.statusCode >= 400 && e.statusCode <= 599)
        throw Object.assign(Error("PUSH_HTTP_" + e.statusCode), { statusCode: e.statusCode });
      if (stage === "PUSH_NETWORK" && ["AbortError", "TimeoutError"].includes(e.name)) throw Error("PUSH_TIMEOUT");
      throw Error(["PUSH_EXPIRED", "PUSH_TOO_LARGE", "PUSH_REDIRECT"].includes(e.message) ? e.message : stage);
    }
  };
}
__name(workerWebPush, "workerWebPush");
async function loadResearchPushSubscription({ baseUrl, token, fetchFn = fetch } = {}) {
  const u = new URL(baseUrl);
  if (u.origin !== "https://629.asstrades.workers.dev" || u.pathname !== "/" || u.search || u.hash || u.username || u.password || typeof token !== "string" || token.length < 32) throw Error("INVALID_CONTROL_CONFIG");
  const r = await fetchFn(u.origin + "/background/push-subscription/transport", { headers: { Authorization: "Bearer " + token }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(1e4) });
  if (!r.ok) throw Error("PUSH_CONFIG_HTTP_" + r.status);
  const b = await r.json();
  if (b.ok !== true || b.account !== "ASSTRADES") throw Error("PUSH_ACCOUNT_MISMATCH");
  if (b.enabled !== true) return { subscription: null, reason: "PUSH_DISABLED" };
  const s = b.subscription;
  if (!s?.endpoint || !s.keys?.p256dh || !s.keys?.auth) throw Error("PUSH_CONFIG_INVALID");
  const endpoint = new URL(s.endpoint);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.port || endpoint.hash || !["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(endpoint.hostname)) throw Error("PUSH_ENDPOINT_INVALID");
  return { subscription: s, reason: "PUSH_READY" };
}
__name(loadResearchPushSubscription, "loadResearchPushSubscription");
async function cloudTransport(env, channels, { sendNotification, fetchFn = fetch, loadSubscription = loadResearchPushSubscription } = {}) {
  const transport = { fetchFn, unavailable: {} };
  if (!sendNotification && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) sendNotification = workerWebPush(env, { fetchFn });
  if (channels.telegram) {
    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
      transport.botToken = env.TELEGRAM_BOT_TOKEN;
      transport.chatId = env.TELEGRAM_CHAT_ID;
      transport.renderChart = workerChartPng;
    } else transport.unavailable.telegram = "TELEGRAM_NOT_CONFIGURED";
  }
  if (channels.mobile) {
    if (typeof sendNotification !== "function") transport.unavailable.push = "PUSH_TRANSPORT_NOT_READY";
    else try {
      const row = await env.CONTROL_DB.prepare("SELECT subscription_json,enabled FROM v10_push_subscription WHERE account='ASSTRADES'").first();
      const sub = row?.enabled === 1 ? JSON.parse(row.subscription_json) : null;
      if (sub) {
        const u = new URL(sub.endpoint);
        if (!sub.keys?.p256dh || !sub.keys?.auth || u.protocol !== "https:" || u.username || u.password || u.port || u.hash || !["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(u.hostname)) throw Error("PUSH_CONFIG_INVALID");
      }
      const result = { subscription: sub };
      if (!result.subscription) throw Error("PUSH_SUBSCRIPTION_NOT_READY");
      transport.subscription = result.subscription;
      transport.sendNotification = sendNotification;
    } catch {
      transport.unavailable.push = "PUSH_SUBSCRIPTION_NOT_READY";
    }
  }
  return transport;
}
__name(cloudTransport, "cloudTransport");
function createDeliverySenders({ botToken, chatId, subscription, sendNotification, renderChart, chart, charts, testMode = false, fetchFn = fetch } = {}) {
  const senders = {};
  if (botToken && chatId) {
    const client = telegramClient({ botToken, chatId, fetchFn, renderChart });
    senders.telegram = async (event) => {
      if (event.channel !== "telegram" || !MARKETS.some((m) => event.id.startsWith("ASSTRADES-V10:" + m + ":")) || !Array.isArray(event.messages) || !event.messages.length && !charts?.length) throw Error("INVALID_EVENT");
      const testing = testMode || event.messages.some((m) => typeof m === "string" && m.startsWith("RESEARCH TEST"));
      if (charts?.length && typeof renderChart !== "function") throw Error("INVALID_EVENT");
      await client.verify();
      for (const message of event.messages) {
        const allowed = /^(?:RESEARCH TEST — NOT A LIVE SIGNAL|AUTOMATIC RESEARCH — NOT A LIVE SIGNAL|SIGNAL ALERT — FRESH (?:BUY|SELL) — AUTO ORDERS OFF|TRADE MANAGEMENT ALERT — (?:EXIT|SL|TARGET) — NOT A NEW ENTRY — AUTO ORDERS OFF)/;
        if (typeof message !== "string" || !allowed.test(message) || message.length > 4096) throw Error("INVALID_MESSAGE");
        const receipt = await client.text(testing ? message.replace(/^AUTOMATIC RESEARCH/, "RESEARCH TEST") : message);
        if (!confirmed(receipt)) throw Error("TEXT_UNCONFIRMED");
      }
      let failed = false;
      if (typeof renderChart === "function") for (const frame of charts ?? (chart ? [chart] : [])) {
        try {
          const msg = await client.photo(testing ? { ...frame, historicalTest: true, caption: ("TEST \u2022 " + (frame.caption ?? "")).slice(0, 1e3) } : frame);
          if (!confirmed(msg, true)) throw Error("PHOTO_UNCONFIRMED");
          event.receipts?.push(msg.message_id);
        } catch {
          if (event.receipts) throw Error("PHOTO_FAILED");
          failed = true;
        }
      }
      if (failed) throw Error("PHOTO_FAILED");
    };
  }
  if (subscription && typeof sendNotification === "function") {
    senders.push = async (event) => {
      if (event.channel !== "push" || !event.id.startsWith("ASSTRADES-V10:BTCUSD:") || !/^(?:ASSTRADES|629) (?:V(?:10|11) TEST|V12 AUTO RESEARCH) \|/.test(event.payload?.title ?? "") || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) throw Error("INVALID_PUSH_EVENT");
      await sendNotification(subscription, JSON.stringify({ ...event.payload, title: alertLabel(event.payload.title), body: alertLabel(event.payload.body ?? "") }), { TTL: 120 });
    };
  }
  return senders;
}
__name(createDeliverySenders, "createDeliverySenders");
function reportLevels(rows) {
  const current = rows.at(-1), previous = rows.at(-2);
  const range = /* @__PURE__ */ __name((window) => ({
    support: Math.min(...window.map((c) => c.low)),
    resistance: Math.max(...window.map((c) => c.high))
  }), "range");
  const prior = range(rows.slice(-22, -2));
  const { support, resistance } = range(rows.slice(-21, -1));
  if (previous.close > prior.resistance && current.low <= prior.resistance && current.close > prior.resistance)
    return { ...prior, event: "Resistance retested and held" };
  if (previous.close < prior.support && current.high >= prior.support && current.close < prior.support)
    return { ...prior, event: "Support retested from below" };
  return { support, resistance, event: current.close > resistance ? "Breakout above resistance" : current.close < support ? "Breakdown below support" : "Inside range" };
}
__name(reportLevels, "reportLevels");
function makeReport(rows, tf, mode, now, market, settings) {
  const state = timeframeStatus(rows, tf, now);
  if (!state || rows.slice(-22).some((c, i, a) => i && c.ts - a[i - 1].ts !== RESOLUTION_MS2[tf]))
    throw Error("INVALID_OR_STALE_HISTORY");
  const b = computeIndicatorBundle(rows);
  const { support, resistance, event } = reportLevels(rows);
  const end = rows.at(-1);
  const fmt32 = /* @__PURE__ */ __name((n) => Number.isFinite(n) ? n.toFixed(["SOLUSD", "XRPUSD"].includes(market) ? 4 : 2) : "N/A", "fmt");
  const average = b.volSma20.at(-2);
  const volume = average > 0 ? fmt32(end.volume / average) + "x prior SMA20" : "no baseline";
  const inputs = hlcOverlays(rows, b);
  const selected = mode === "master" ? settings.indicators : [mode];
  const overlays = Object.fromEntries(selected.filter((k) => inputs[k]).map((k) => [k, {
    ...inputs[k],
    color: settings.colors[k] ?? inputs[k].color,
    style: settings.styles[k] ?? "solid",
    width: Math.min(5, settings.widths[k] ?? 2)
  }]));
  const caption = [
    "629 " + market + " \xB7 " + tf + " \xB7 " + mode + " \xB7 research only",
    "Closed " + formatIstTimestamp2(end.ts + RESOLUTION_MS2[tf]),
    state.status + " \xB7 Close " + fmt32(end.close),
    "ATR14 " + fmt32(b.atr14.at(-1)) + " \xB7 RSI14 " + fmt32(b.rsi14.at(-1)) + " \xB7 ADX14 " + fmt32(state.adx),
    "Volume " + fmt32(end.volume) + " \xB7 " + volume,
    "S " + fmt32(support) + " \xB7 R " + fmt32(resistance) + " \xB7 " + event,
    Object.entries(overlays).map(([k, v]) => k + " " + fmt32(v.values.at(-1))).join(" \xB7 ")
  ].join("\n");
  return { market, tf, closedAt: end.ts + RESOLUTION_MS2[tf], atr: settings.atr ? b.atr14.at(-1) : null, volume: settings.volume, candles: rows.slice(-60), overlays, caption, levels: settings.levels ? [support, resistance] : [] };
}
__name(makeReport, "makeReport");
async function sendReports(request, env, headers) {
  const reply = /* @__PURE__ */ __name((body, status = 200) => Response.json({ account: "ASSTRADES", autoOrders: false, ...body }, { headers, status }), "reply");
  const q = new URL(request.url).searchParams;
  const market = q.get("market") ?? "BTCUSD";
  if (!MARKETS.includes(market)) return reply({ ok: false, reason: "INVALID_SETTINGS" }, 400);
  const frames = q.getAll("tf"), mode = q.get("mode");
  if (!frames.length || frames.length > STATUS_TFS.length || new Set(frames).size !== frames.length || frames.some((t) => !STATUS_TFS.includes(t)) || !["master", "WMA12C", "WMA144C", "EMA21C", "EMA50C", "EMA200C", "VWAP_STANDARD"].includes(mode))
    return reply({ ok: false, reason: "INVALID_SETTINGS" }, 400);
  const receipts = [];
  try {
    const now = Date.now();
    const settings = env.CONTROL_DB ? await readMonitor(env) : monitorSettings(env.ASSTRADES_ALERT_SETTINGS);
    const charts = await Promise.all(frames.map(async (tf) => makeReport(await loadCompletedCandles(tf, { market, nowMs: now }), tf, mode, now, market, settings)));
    const transport = await cloudTransport(env, { telegram: true, mobile: false });
    const sender = createDeliverySenders({ ...transport, charts }).telegram;
    if (!sender) throw Error("NOT_CONFIGURED");
    await sender({
      channel: "telegram",
      id: "ASSTRADES-V10:" + market + ":report",
      receipts,
      messages: ["RESEARCH TEST \u2014 NOT A LIVE SIGNAL\n629 " + market + " \xB7 " + mode + "\n" + charts.map((c, i) => frames[i] + " \xB7 " + c.caption.split("\n")[2]).join("\n")]
    });
    if (receipts.length !== frames.length) throw Error("PHOTO_FAILED");
    return reply({ ok: true, receipts });
  } catch (e) {
    return reply({ ok: false, receipts, reason: e.message === "INVALID_OR_STALE_HISTORY" ? "INVALID_OR_STALE_HISTORY" : "REPORT_FAILED" }, 503);
  }
}
__name(sendReports, "sendReports");
async function sendCurrentStatus(request, env, headers) {
  const reply = (body, status = 200) => Response.json({ account: "ASSTRADES", autoOrders: false, ...body }, { headers, status });
  const results = [];
  try {
    const settings = await readMonitor(env);
    const client = telegramClient(await cloudTransport(env, { telegram: true, mobile: false }));
    await client.verify();
    for (const market of settings.markets ?? ["BTCUSD"]) {
      const receipts = [];
      try {
        const { tf } = await backgroundStore(env.CONTROL_DB).read();
        const row = await env.CONTROL_DB.prepare("SELECT payload FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?").bind(market, tf).first();
        const saved = row ? JSON.parse(row.payload) : null;
        if (saved && (saved.account !== "ASSTRADES" || saved.market !== market || saved.tf !== tf || saved.autoOrders !== false || saved.liveDelivery !== false || saved.researchOnly !== true)) throw Error("INVALID_SNAPSHOT");
        const { monitor } = await combinedPreview({
          market,
          tf,
          automatic: true,
          monitorOptions: { ...settings, manualStatus: true, charts: false, summary: true },
          previousPlan: saved?.researchPlan,
          previousAlert: saved?.alertState,
          nowMs: Date.now()
        });
        const chart = monitor.charts.find((c) => c.page && c.summary?.length === 10);
        if (!chart) throw Error("NO_SUMMARY");
        const page = chart.page;
        const caption = [
          "TEST \u2014 NOT LIVE ENTRY \u2022 " + market,
          page.strategy + " \u2022 " + page.frame,
          page.opportunity,
          ...page.reasons,
          "Auto orders OFF"
        ].join("\n");
        const message = [caption, ...page.active && page.trade ? entryPrices629(page.trade) : []].join("\n");
        const msg = await client.text(message.slice(0, 4096));
        if (!confirmed(msg)) throw Error("NO_RECEIPT");
        receipts.push(msg.message_id);
        const photo = await client.photo({ ...chart, historicalTest: true, caption: caption.slice(0, 1024) });
        if (!confirmed(photo, true)) throw Error("NO_RECEIPT");
        receipts.push(photo.message_id);
        results.push({ market, ok: true, receipts });
      } catch {
        results.push({ market, ok: false, receipts });
      }
    }
    return reply({ ok: results.length > 0 && results.every((r) => r.ok), results }, results.length > 0 && results.every((r) => r.ok) ? 200 : 503);
  } catch {
    return reply({ ok: false, results, reason: "STATUS_FAILED" }, 503);
  }
}
function sharedAlertSnapshot(preview, nowMs = Date.now()) {
  if (preview?.snapshot?.account !== "ASSTRADES" || preview.liveDelivery !== false || preview.snapshot.autoOrders !== false) throw Error("SAFETY_LOCK");
  const s = preview.snapshot;
  if (!Number.isFinite(s.candle?.close) || !Number.isFinite(s.candle?.ts)) throw Error("INVALID_SNAPSHOT");
  return { version: 1, account: "ASSTRADES", market: s.market, tf: s.tf, candleTs: s.candle.ts, generatedAt: nowMs, price: s.candle.close, marketZone: s.zone, signal: s.signal, finalDecision: preview.finalDecision ?? null, plans: preview.plans ?? [], ranges: preview.ranges ?? [], changes: preview.changes ?? [], summary: preview.text, mtfSummary: preview.mtfText, chart: preview.chart, researchOnly: true, autoOrders: false, liveDelivery: false };
}
__name(sharedAlertSnapshot, "sharedAlertSnapshot");
function snapshotCandleFresh(s, nowMs = Date.now()) {
  const span = { "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5 }[s?.tf];
  const t = s?.candleTs;
  return Number.isFinite(span) && Number.isFinite(t) && Number.isFinite(nowMs) && t % span === 0 && t + span <= nowMs && nowMs - (t + span) <= span + 6e4;
}
__name(snapshotCandleFresh, "snapshotCandleFresh");
function validateSharedSnapshot(s, { market, tf, nowMs = Date.now(), maxAgeMs = 9e5 } = {}) {
  return !!(s?.version === 1 && s.account === "ASSTRADES" && s.researchOnly === true && s.autoOrders === false && s.liveDelivery === false && s.market === market && s.tf === tf && snapshotCandleFresh(s, nowMs) && Number.isFinite(s.price) && Number.isFinite(s.generatedAt) && s.generatedAt <= nowMs && nowMs - s.generatedAt <= maxAgeMs);
}
__name(validateSharedSnapshot, "validateSharedSnapshot");
async function scanCloud({ env, nowMs = Date.now(), fetchFn = fetch, previewFn = combinedPreview, market = "BTCUSD", claimed = false, selected } = {}) {
  if (!env?.CONTROL_DB) throw Error("DB_UNAVAILABLE");
  const store = backgroundStore(env.CONTROL_DB);
  const safe2 = /* @__PURE__ */ __name((s2) => s2?.account === "ASSTRADES" && s2.mode === "CLOUD_ACTIVE" && s2.researchOnly === true && s2.autoOrders === false && s2.liveDelivery === false && ["5m", "15m"].includes(s2.tf), "safe");
  const s = await store.read();
  if (!safe2(s)) return { scanned: false, reason: "INACTIVE" };
  if (!claimed && !await store.claim("CLOUD", nowMs)) return { scanned: false, reason: "ALREADY_CLAIMED_OR_STOPPED" };
  const current = claimed ? s : await store.read();
  if (!safe2(current) || current.tf !== s.tf) return { scanned: false, reason: "SETTINGS_CHANGED" };
  let monitorOptions, invalid = false;
  try {
    monitorOptions = selected ?? await readMonitor(env);
  } catch {
    invalid = true;
    console.warn("ASSTRADES_INVALID_ALERT_SETTINGS_TELEGRAM_MUTED");
    monitorOptions = monitorSettings();
  }
  const prior = await env.CONTROL_DB.prepare("SELECT generated_at,payload FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?").bind(market, s.tf).first();
  const previous = prior ? JSON.parse(prior.payload) : null;
  if (previous && (previous.account !== "ASSTRADES" || previous.market !== market || previous.tf !== s.tf || previous.autoOrders !== false || previous.researchOnly !== true || previous.liveDelivery !== false)) throw Error("INVALID_SNAPSHOT");
  const saved = previous?.fastCloses;
  const lastCloses = { ...Object.fromEntries(["1m", "3m"].map((frame) => [frame, saved?.[frame] ?? prior?.generated_at ?? nowMs - 3e5])), ...saved };
  const preview = await previewFn({ automatic: true, market, tf: s.tf, nowMs, fetchFn, monitorOptions, lastCloses, previousAlert: previous?.alertState, previousPlan: previous?.researchPlan ? { ...previous.researchPlan, market } : null });
  const snapshot = sharedAlertSnapshot(preview, nowMs);
  if (preview.monitor) {
    if (invalid) preview.monitor.muted = true;
    snapshot.fastCloses = preview.monitor.fastCloses;
    snapshot.alertState = preview.monitor.alertState ?? previous?.alertState ?? null;
    snapshot.entryFrame = preview.monitor.decision.plan?.frame ?? preview.monitor.decision.completedPlan?.frame ?? monitorOptions.signalTf;
    snapshot.entryStrategies = monitorOptions.strategies;
    snapshot.entryChecks = preview.monitor.decision.checks ?? {};
    snapshot.researchPlan = preview.monitor.decision.plan ?? null;
    const { action, reason } = preview.monitor.decision;
    snapshot.finalDecision = { ...snapshot.finalDecision, decision: action, candidate: action, reason: reason ?? action };
    snapshot.signal = { action, reason: reason ?? action };
    snapshot.summary = preview.monitor.text;
    snapshot.mtfSummary = "";
  }
  if (!validateSharedSnapshot(snapshot, { market, tf: s.tf, nowMs: Date.now() })) throw Error("INVALID_SNAPSHOT");
  const final = await store.read();
  if (!safe2(final) || final.tf !== s.tf) return { scanned: false, reason: "SETTINGS_CHANGED_AFTER_SCAN" };
  const channels = notificationChannels(final, await store.readNotifications(), "CLOUD");
  return { scanned: true, checkedSettings: final, snapshot, previous, expectedGeneration: prior?.generated_at ?? null, monitor: preview.monitor, channels, published: false, liveDelivery: false, autoOrders: false };
}
__name(scanCloud, "scanCloud");
function chartUrl(s) {
  const u = new URL("https://asstrades-ship-it.github.io/629/");
  for (const [k, v] of Object.entries({ symbol: s.market, tf: s.tf, view: "chart", account: "ASSTRADES" })) u.searchParams.set(k, v);
  return u.href;
}
__name(chartUrl, "chartUrl");
function mobilePushPayload(s) {
  if (s?.account !== "ASSTRADES" || s.researchOnly !== true || s.autoOrders !== false || s.liveDelivery !== false || !["5m", "15m"].includes(s.tf) || s.market !== "BTCUSD" || !Number.isFinite(s.candleTs) || !Number.isFinite(s.price)) throw Error("INVALID_SNAPSHOT");
  const raw = typeof s.signal === "string" ? s.signal : s.signal?.action;
  const action = ["BUY", "SELL", "WAIT", "SL", "EXIT", "TARGET", "MIXED", "CHOPPY"].includes(raw) ? raw : "WAIT";
  return { title: "629 V11 TEST | " + s.market + " | " + s.tf + " | " + decisionText(s).decision, body: decisionText(s).text, data: { url: chartUrl(s) }, tag: "ASSTRADES-V10:" + s.market + ":" + s.tf + ":" + s.candleTs + ":" + action };
}
__name(mobilePushPayload, "mobilePushPayload");
function planSharedDelivery(snapshot, previous, { monitor, nowMs = Date.now() } = {}) {
  if (!MARKETS.includes(snapshot?.market) || !validateSharedSnapshot(snapshot, { market: snapshot.market, tf: snapshot?.tf, nowMs }) || !["5m", "15m"].includes(snapshot.tf)) throw Error("INVALID_SNAPSHOT");
  if (snapshot.market !== "BTCUSD") {
    if (previous?.account === "ASSTRADES" && previous.market === snapshot.market && previous.tf === snapshot.tf && previous.candleTs >= snapshot.candleTs) return [];
    const r = monitor?.report;
    if (!r || r.silent || !r.messages?.length && !r.charts?.length) return [];
    if (r.charts?.some((c) => c.market !== snapshot.market)) throw Error("MARKET_MISMATCH");
    const key = r.eventKey ?? snapshot.tf + ":" + snapshot.candleTs;
    return [{ channel: "telegram", id: "ASSTRADES-V10:" + snapshot.market + ":" + key + ":telegram", messages: r.messages ?? [] }];
  }
  const push = mobilePushPayload(snapshot);
  const status = /* @__PURE__ */ __name((s) => JSON.stringify([s?.marketZone, s?.signal?.action ?? s?.signal]), "status");
  const comparable = previous?.account === "ASSTRADES" && previous.market === snapshot.market && previous.tf === snapshot.tf;
  if (comparable && previous.candleTs >= snapshot.candleTs) return [];
  const scheduled = monitor?.report;
  if (scheduled?.eventOnly) {
    if (scheduled.silent) return [];
    const tag = "ASSTRADES-V10:BTCUSD:" + scheduled.eventKey;
    const deliveries2 = [];
    if (scheduled.messages.length || scheduled.charts.length)
      deliveries2.push({ channel: "telegram", id: tag + ":telegram", messages: scheduled.messages });
    if (!scheduled.photoOnly) deliveries2.push({ channel: "push", id: tag + ":push", payload: {
      ...push,
      tag,
      title: "629 V11 TEST | BTCUSD | " + scheduled.headline,
      body: scheduled.body
    } });
    return deliveries2;
  }
  const changed = comparable && status(previous) !== status(snapshot);
  const events = Array.isArray(snapshot.changes) ? snapshot.changes : [];
  const pushTriggered = !!monitor?.report?.eventKey || changed || events.length > 0 || !!monitor?.fastSummary || !!monitor?.triggered;
  const report = monitor?.report;
  const telegramTriggered = report ? !report.silent : monitor ? monitor.triggered : pushTriggered;
  if (!telegramTriggered && !pushTriggered) return [];
  if (report?.eventKey) {
    push.tag = "ASSTRADES-V10:BTCUSD:" + report.eventKey;
    push.title = "629 V11 TEST | BTCUSD | " + (monitor.decision?.completedPlan?.frame ?? monitor.decision?.plan?.frame ?? snapshot.tf) + " | " + (monitor.decision?.action ?? snapshot.signal?.action ?? "WAIT");
    push.body = report.messages[0]?.split("\n").slice(1, 11).join("\n") || push.body;
  }
  const id = push.tag;
  const summary = [decisionText(snapshot).text, monitor?.text, ...monitor?.details === false || monitor?.text === snapshot.summary ? [] : [snapshot.summary, snapshot.mtfSummary], "Open Chart: " + chartUrl(snapshot)].filter((x) => typeof x === "string").join("\n\n");
  const chunks = [];
  let chunk22 = "";
  for (const line of summary.split("\n")) {
    for (const part of Array.from(line.matchAll(/.{1,3000}/gu), (m) => m[0])) {
      if (chunk22.length + part.length + 1 > 3500) {
        chunks.push(chunk22);
        chunk22 = "";
      }
      chunk22 += (chunk22 ? "\n" : "") + part;
    }
  }
  if (chunk22) chunks.push(chunk22);
  const final = push.title + "\n" + push.body + "\nOpen Chart: " + chartUrl(snapshot);
  if (chunks.length && chunks.at(-1).length + final.length + 2 <= 3500) chunks[chunks.length - 1] += "\n\n" + final;
  else chunks.push(final);
  if (monitor?.fastSummary) push.body = monitor.fastSummary + "\n" + push.body;
  const deliveries = [{ channel: "telegram", id: report?.eventKey ? "ASSTRADES-V10:BTCUSD:" + report.eventKey + ":telegram" : id + ":telegram", messages: report?.messages ?? chunks.map((x) => "RESEARCH TEST \u2014 NOT A LIVE SIGNAL\n" + x) }, { channel: "push", id: id + ":push", payload: push }];
  return deliveries.filter((e) => e.channel === "telegram" ? telegramTriggered : pushTriggered);
}
__name(planSharedDelivery, "planSharedDelivery");
async function coordinateDelivery({ monitor, snapshot, previous, ledger, settings, transport, approved: approved2 = false, channels, automatic = false, provider = "GITHUB", nowMs = Date.now() } = {}) {
  if (approved2 !== true) return { sent: false, reason: "NOT_APPROVED" };
  if (!["GITHUB", "CLOUD"].includes(provider)) return { sent: false, reason: "INVALID_PROVIDER" };
  if (settings?.account !== "ASSTRADES" || settings.mode !== provider + "_ACTIVE" || settings.tf !== snapshot?.tf || settings.researchOnly !== true || settings.autoOrders !== false || settings.liveDelivery !== false) return { sent: false, reason: "INACTIVE_OR_UNSAFE" };
  const events = planSharedDelivery(snapshot, previous, { nowMs, monitor }).filter((e) => !channels || (e.channel === "push" ? channels.mobile === true : channels.telegram === true)).map((e) => automatic ? e.channel === "push" ? { ...e, payload: { ...e.payload, title: e.payload.title.replace(/629 V\d+ TEST/, "629 V12 AUTO RESEARCH") } } : { ...e, messages: e.messages.map((m) => m.replace("RESEARCH TEST \u2014 NOT A LIVE SIGNAL", "AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL").replace(/629 V\d+ TEST/g, "629 V12 AUTO RESEARCH")) } : e);
  if (!events.length) return { sent: false, reason: "NO_CHANGE" };
  const senders = createDeliverySenders({ ...transport, testMode: !automatic, charts: monitor?.report?.charts ?? monitor?.charts, chart: snapshot.chart });
  const results = await deliverResearchEvents({ events, tf: snapshot.tf, ledger, senders, approved: true });
  return { sent: results.some((r) => r.status === "SENT"), results, autoOrders: false, liveDelivery: false };
}
__name(coordinateDelivery, "coordinateDelivery");
async function lease09(db, now) {
  const id = "629:cloud:scanner:lease";
  const row = await db.prepare(`INSERT INTO v10_background_events(account,event_id,created_at)
  SELECT 'ASSTRADES',?,? WHERE EXISTS(SELECT 1 FROM v10_background_settings WHERE account='ASSTRADES' AND mode='CLOUD_ACTIVE')
  ON CONFLICT(account,event_id) DO UPDATE SET created_at=excluded.created_at
  WHERE v10_background_events.created_at<=?`).bind(id, now, now - 3e5).run();
  if (row.meta?.changes !== 1) return null;
  return () => db.prepare("DELETE FROM v10_background_events WHERE account='ASSTRADES' AND event_id=? AND created_at=?").bind(id, now).run();
}
async function cloudScheduled(controller, env, ctx, { scan = scanCloud, log = console, transportFactory = cloudTransport } = {}) {
  const task = (async () => {
    let stage = "SCAN";
    try {
      if (env.CLOUD_SCAN_READY !== "true") return { scanned: false, reason: "NOT_READY" };
      const nowMs = Date.now();
      const selected = scan === scanCloud ? await readMonitor(env) : null;
      const markets = selected?.markets ?? ["BTCUSD"];
      if (!markets.length) return { scanned: false, reason: "NO_MARKETS" };
      const release = selected ? await lease09(env.CONTROL_DB, nowMs) : null;
      if (selected && !release) return { scanned: false, reason: "ALREADY_CLAIMED_OR_STOPPED" };
      try {
        if (selected && !await backgroundStore(env.CONTROL_DB).claim("CLOUD", nowMs))
          return { scanned: false, reason: "ALREADY_CLAIMED_OR_STOPPED" };
        let queued = false, recovery;
        if (env.CONTROL_DB?.prepare && env.CLOUD_DELIVERY_READY === "true") {
          queued = await hasOutbox(env.CONTROL_DB);
          if (queued) {
            const db = env.CONTROL_DB;
            const pending = await db.prepare("SELECT id FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('READY','SENDING') LIMIT 1").first();
            if (pending) recovery = await drain(db, await transportFactory(env, { telegram: true, mobile: false }), Date.now(), env);
          }
        }
        const outcomes = [];
        for (const market of markets) {
          const start = Date.now();
          stage = "SCAN";
          try {
            const expired = () => Date.now() >= nowMs + 3e5;
            if (expired()) {
              outcomes.push({ market, scanned: false, reason: "EXPIRED_SLOT" });
              continue;
            }
            let requests = 0;
            const fetchFn = (url, options) => {
              requests++;
              return fetch(url, options);
            };
            const result = await scan({ env, market, claimed: !!selected, selected, nowMs, fetchFn });
            if (expired()) {
              outcomes.push({ market, scanned: false, reason: "EXPIRED_SLOT" });
              continue;
            }
            const scanMs = Date.now() - start;
            if (!result.scanned) {
              outcomes.push({ ...result, market });
              continue;
            }
            stage = "PUBLISH";
            const store = backgroundStore(env.CONTROL_DB);
            const settings = result.checkedSettings ?? await store.read();
            if (settings.mode !== "CLOUD_ACTIVE" || settings.tf !== result.snapshot.tf) return { scanned: false, reason: "SETTINGS_CHANGED_BEFORE_PUBLISH" };
            const channels = result.channels ?? notificationChannels(settings, await store.readNotifications(), "CLOUD");
            const muted22 = result.monitor?.muted;
            const planned = result.monitor?.report;
            if (result.snapshot.market !== market || planned && !matchesTelegramMarket(market, planned))
              throw Error("MARKET_MISMATCH");
            const hasTelegram = !planned?.eventOnly || planned.messages.length || planned.charts.length;
            const report = queued && hasTelegram && env.CLOUD_DELIVERY_READY === "true" && channels.telegram && !muted22 && !result.monitor?.report?.silent ? result.monitor?.report : null;
            const response = await snapshotApi(new Request("https://629.asstrades.workers.dev/background/snapshot", { method: "POST", headers: { Authorization: "Bearer " + env.CONTROL_TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(result.snapshot) }), env, "CLOUD", result.expectedGeneration, report);
            if (!response.ok) {
              log.error(JSON.stringify({ component: "ASSTRADES_CLOUD_CRON", stage, status: response.status }));
              outcomes.push({ market, scanned: true, published: false, reason: "PUBLISH_REJECTED" });
              continue;
            }
            stage = "DELIVERY";
            let delivery = { sent: false, reason: planned?.eventOnly && planned.silent ? "NO_CHANGE" : "TRANSPORT_NOT_READY" };
            if (!muted22 && !(planned?.eventOnly && planned.silent) && env.CLOUD_DELIVERY_READY === "true" && typeof transportFactory === "function" && (channels.mobile || channels.telegram)) {
              const transport = await transportFactory(env, channels);
              const latest = await store.read();
              const prefs = notificationChannels(latest, await store.readNotifications(), "CLOUD");
              delivery = await coordinateDelivery({ monitor: result.monitor, snapshot: result.snapshot, previous: result.previous, settings: latest, channels: { mobile: channels.mobile && prefs.mobile, telegram: !queued && channels.telegram && prefs.telegram }, transport, ledger: deliveryLedger(env.CONTROL_DB, "CLOUD"), approved: true, automatic: true, provider: "CLOUD" });
              if (report && prefs.telegram && recovery?.status !== "RETRY") {
                const sent = await drain(env.CONTROL_DB, transport, Date.now(), env);
                delivery = { ...delivery, sent: delivery.sent || sent.status === "SENT", results: [...delivery.results ?? [], sent], reason: sent.status };
              }
            }
            if (recovery) log.log(JSON.stringify({ component: "ASSTRADES_RECOVERY", status: recovery.status }));
            log.log(JSON.stringify({ component: "ASSTRADES_CLOUD_CRON", scanned: true, published: true, sent: delivery.sent === true, reason: delivery.reason ?? null, results: (delivery.results ?? []).map((r) => ({ channel: r.channel, status: r.status, errorCode: r.errorCode ?? null })), autoOrders: false }));
            const diagnostics = {
              market,
              scanMs,
              elapsedMs: Date.now() - start,
              plannedImages: result.monitor?.report?.charts?.length ?? 0,
              timing: "wall_ms",
              dataRequests: requests,
              cpuMs: null,
              memoryBytes: null,
              wait: result.monitor?.dataReasons
            };
            log.log(JSON.stringify({ component: "629_MARKET_SCAN", ...diagnostics }));
            outcomes.push({ ...result, market, published: true, delivery, diagnostics });
          } catch (e) {
            const reason = e.waitReason ?? "MARKET_SCAN_FAILED";
            log.error(JSON.stringify({ component: "ASSTRADES_MARKET_SCAN_FAILED", market, stage, reason }));
            if (markets.length === 1) throw e;
            outcomes.push({ market, scanned: false, reason });
          }
        }
        return outcomes.length === 1 ? outcomes[0] : { scanned: outcomes.some((x) => x.scanned), markets: outcomes, autoOrders: false };
      } finally {
        if (release) await release();
      }
    } catch (e) {
      const msg = String(e?.message ?? "");
      const reason = /^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY|INVALID_SNAPSHOT|DB_UNAVAILABLE|INVALID_SETTINGS|UNSUPPORTED_TF)$/.test(msg) ? msg : "ERROR_" + (e?.name === "TimeoutError" ? "TIMEOUT" : e?.name === "TypeError" ? "TYPE" : "OTHER");
      log.error(JSON.stringify({ component: "ASSTRADES_CLOUD_CRON_FAILED", stage, reason }));
      throw Error("CLOUD_SCAN_FAILED");
    }
  })();
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
  return task;
}
__name(cloudScheduled, "cloudScheduled");
var paths = /* @__PURE__ */ new Set(["/background/monitor", "/background/settings", "/background/claim", "/background/notifications", "/background/device-session", "/background/cron", "/background/readiness"]);
var origin = "https://asstrades-ship-it.github.io";
function withV13Controls(existing) {
  return { ...existing, async fetch(request, env, ctx) {
    if (["/background/telegram-test", "/background/telegram-report", "/background/current-status"].includes(new URL(request.url).pathname)) {
      const headers2 = { "Access-Control-Allow-Origin": "https://asstrades-ship-it.github.io", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Cache-Control": "no-store" };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: headers2 });
      if (request.method !== "POST" || typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return Response.json({ ok: false }, { status: 401, headers: headers2 });
      if (new URL(request.url).pathname === "/background/telegram-report") return sendReports(request, env, headers2);
      return sendCurrentStatus(request, env, headers2);
    }
    if (new URL(request.url).pathname === "/background/connectivity") {
      const reply = /* @__PURE__ */ __name((body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } }), "reply");
      if (request.method !== "POST") return reply({ ok: false }, 405);
      if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return reply({ ok: false }, 401);
      const tf = new URL(request.url).searchParams.get("tf") || "5m";
      if (!["5m", "15m"].includes(tf)) return reply({ ok: false }, 400);
      const market = new URL(request.url).searchParams.get("market") ?? "BTCUSD";
      if (!MARKETS.includes(market)) return reply({ ok: false }, 400);
      try {
        const rows = await loadCompletedCandles(tf, { market });
        return reply({ ok: true, account: "ASSTRADES", market, tf, count: rows.length, lastOpen: rows.at(-1).ts, diagnosticOnly: true });
      } catch (e) {
        const reason = /^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY)$/.test(e.message) ? e.message : "FETCH_FAILED";
        return reply({ ok: false, tf, reason, diagnosticOnly: true }, 503);
      }
    }
    if (!paths.has(new URL(request.url).pathname)) return existing.fetch(request, env, ctx);
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Cache-Control": "no-store", "Vary": "Origin" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const r = await backgroundControlApi(request, env);
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(headers)) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  }, async scheduled(event, env, ctx) {
    if (env.CLOUD_SCAN_READY !== "true" || env.CLOUD_DELIVERY_READY !== "true" || env.CLOUD_CRON_READY !== "true") return;
    return cloudScheduled(event, env, ctx);
  } };
}
__name(withV13Controls, "withV13Controls");
var production_entry_default = withV13Controls(legacy_production_default);

// src/github/chartLabels.mjs
var glyphMasks2 = /* @__PURE__ */ new Map();
var chartAlphabet2 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.-/: +";
var coverage2 = Uint8Array.from(atob("AAAAAAIAN6Tg+vviqT4AAgAAAAAAAAADAHP4///8/P//+38AAwAAAAAAAwBh///8//////z+/3AAAwAAAAEBFu79/P/2npzz//z89h8AAgAABABz//v9+kYAADr2/vr/hAAEAAABAMP++f+zAAYHAKX/+f7RAgEBAQAT7//6/2wCBQUCXf/7//ceAAIDADP//v3/RAIBAAI2//79/0EAAwMATP/8/v8vAAoMACT5//v/WwAEBABb//v//RpD3+NQD/T/+v9qAAQEAGL/+//5Gcr//9oV7//6/3EABAQAYP/7//sWmv//qQ/x//r/bwAEBABV//v//iQJdXkOGfb/+v9lAAQDAEH//f7/NwAAAAAr/f/8/1AABAIAJfv/+/9UAQgHAkX//f7+MgADAQAH3v/5/4gABgYBef/5/+kOAAEAAwCj/vn/3AQAAADR//n+sgADAAADAET/+/3/pSMgm//9+/9TAAQAAAACAbr/+f7/+vj//vn/yAQCAQAAAAIBHd7///r+/vr//+cmAAIAAAAAAAIAG6n3//////mxIwACAAAAAAAAAAIAAC5piotsMgAAAgAAAAAAAAAAAAYoVoeQjpB4AAABAAAAAAABABGn2Pb//////+EAAAEAAAAAAAIAH////Pv9/Pr80gAAAQAAAAAAAgAc9P////z//f/VAAABAAAAAAACAB/sy49GhP/6/9UAAAEAAAAAAAAACBwAAABu//n/1QAAAQAAAAAAAAAAAAEIA3P/+f/VAAABAAAAAAAAAAACAAQAcv/5/9UAAAEAAAAAAAAAAAAABABy//n/1QAAAQAAAAAAAAAAAAAEAHL/+f/VAAABAAAAAAAAAAAAAAQAcv/5/9UAAAEAAAAAAAAAAAAABABy//n/1QAAAQAAAAAAAAAAAAAEAHL/+f/VAAABAAAAAAAAAAAAAAQAcv/5/9UAAAEAAAAAAAAAAAAABABy//n/1QAAAQAAAAAAAAACBAQIBHT/+f/WBAQFBAMAAAAAAAAAAAAAZ//5/9IAAAAAAAAAAAIAM358gH64//z/6n5+fn5lAAAABABv///////+//7//////9sAAAAEAGj++v7+///////+/vz+ywAAAAQAY/Lu8vLy8vLy8vLy8PLCAAAAAAALGxsbGxsbGxsbGxsbGxYAAAAAABRVmMzr/P3v0JEyAAAAAAAAAQAS2f/////8/P7///eMBAIBAAABABjx/P////////78//+gAAIAAAEAF/z/3aFuUmCg/P79+v9DAAMAAQAYqE0IAAAAAABb/v37/pYABAAAAAIAAAADBAMEAwDV//n/sgADAAAAAAIDAQAAAAABAMf/+f6oAAQAAAAAAAAAAAAAAgIY8f/6/3EABAAAAAAAAAAAAAAFAJf/+v3xGQACAAAAAAAAAAAABQBe//z5/2oAAwAAAAAAAAAAAAUAUPv8+f+eAAMAAAAAAAAAAAAEAFD6/vn/pgICAQAAAAAAAAAABQBS+/75/58AAgEAAAAAAAAAAAQAVf39+v+TAAIBAAAAAAAAAAAFAFn+/fr/hQADAQAAAAAAAAAAAwBe//3//3kACAUEBAQDAAAAAAIAY//8/O5TAAAAAAAAAAAAAAADAFP//Pz/yXSCfn5+fn1+XAABAAQAiP75//7////////////HAAIABACB///////+/v7+/v77/rkAAgAEAHry7vLy8vLy8vLy8u/ysQACAAAADhsbGxsbGxsbGxsbGxsUAAAAAAEBIWafz+v7/vTapk0AAAEAAAAAAwCp//////z7/v///7MYAAIAAAADAKr5+/////////z8/84LAQEAAAMAt//wzKeQkrn8//75/2sABAAAAQBqXxsAAAAAADvs/vr9sQADAAAAAAAAAAADBAQGAJH/+P+/AAIAAAAAAgQCAQMDAgIAl//3/aYABAAAAAAAAAAAAAAABVbz+vv/SAADAAAAAAADAEG3tLva/////4EAAgAAAAAAAAQAX//////9758yAAIAAAAAAAAABABe//////vxslcCAAEAAAAAAAADAErPzNPt/////7QLAgEAAAAAAAAAAAAAABVn8vv4/5IAAwAAAAAAAAAAAQEAAABg//v99BcAAgAAAQEAAAAAAAADAxHu//z/QQADAAAAAAQEAwIBAQMDC+v/+/5NAAMBABAJAAAAAAAAAABh//z+/zgAAwQAXN2WXjgiFhgyhPj+/P3qDgABBABZ//////nz8/////35/3wAAwAEAGH//Pv8/v///Pn///+nBAIBAAMAOMXt//////////vMYwABAQAAAAAAABtCZoCNjoFhMwIAAQEAAAAAAAAAAAAAAAIANZCOjpBAAAIAAAAAAAAAAAABAgzY/////3gABAAAAAAAAAAAAAQAnP/5/Pj8cQAEAAAAAAAAAAADAFL/+v7/+/9yAAQAAAAAAAAAAgEZ6v3////7/3IABAAAAAAAAAAEALL//8TK//n/cgAEAAAAAAAABABp//v1JLz/+P9yAAQAAAAAAAIAKPX7/2oAzP/4/3IABAAAAAABAwPI//+xAAHH//j/cgAEAAAAAAQAgf/86BgBAMf/+P9yAAQAAAADADv9+/9QAAUBx//4/3MBBQAAAQEO2f7/kwAAAADG//j/cAABAAAEAI///dkZERAQD8r/+P96DxEAAAMAuP788+vt7e3t+//+//Pt0AYAAwCu+/j+/////////////f/gBgADAL///////////////////+8GAAIAZI+Nj4+Pj4+P5v/8/8CPfwMAAAAAAAAAAAAAAADD//f/aAAAAAAAAAMEBAQEBAQFBMf+9/50BAgAAAAAAAAAAAAAAAEAyv/8/3QABAAAAAAAAAAAAAAAAQC98uzybAAEAAAAAAAAAAAAAAAAABUbGxsMAAAAAAACADCQjpCQkJCQkJCPkHcAAAAAAAMAW///////////////3gAAAAAAAwBV/Pn8/v///////f/TAAAAAAADAFb//P/18vLy8vLw8sgAAAAAAAMAVv/6/1QUFxQUFBQUEQAAAAAAAwBW//r/RAABAAAAAAAAAAAAAAADAFb/+v85AAAAAAABBAEAAAAAAAMAVv/7/pGQqqF/QwIAAwAAAAAAAwBW//z9////////y0EAAwAAAAADAFX7/f//////+Pz//VcAAgAAAAMAW//40rCluOr//vv/+CoBAgAAAgBCgCYAAAAAE4f//fr/pwADAAAAAAAAAAADBAIAAJn/+v7rDwABAAAAAQQCAAAAAAQCM//9/v4uAAMAAAABAAAAAAAAAgEm/f/9/zcAAwAAAAAEAwIBAQIHAEf//P/9KgACAAAJDQAAAAAAAAAJxf76/uMKAAECACTdl1QtGBYrX87//vr/kAADAAIAIPv///7z8v3///z6/+MWAQIAAgAk///7/f///fn8///dLgACAAABABOx5//////////ijBQAAgAAAAAAAAATPWKAjYtzRxAAAAIAAAAAAAAAAAEAADaS0fD9+N2rWwoBAQAAAAABAAqX+f///vz9////QAADAAAAAQIJvv/++v////////tCAAMAAAADAJD/+P3/yHdTW4vS/0cAAwAAAgAn+/z8/4QAAAAAAAJbLgACAAAEAIT/+P+7AAYIBwcHAAAAAAAAAAEAyf76/1AAAAAAAAAABgEAAAABABPu///0DSV1n6iSXRIAAgAAAAIALP7+/9x69f//////5VUAAgAAAwA9//3//P//////+vv//0oAAwADAEX//f///f/FpM7//vv/3QkBAQMAQ//9//3+ZgAAAIP//fz/SQADAwA6//78/8QAAgUAANv/+f6AAAQCACr9//r/iAIFAAQApP/3/5sABAEAFO7/+v96AQQABAGW//f/ngAEAAABzv/5/4wBBQAFAKj/9/6MAAQABACT/vn/zwAABAAH4//6/2IABAADADr//P3/gwoAEZ3//P34HgACAAACALP/+P3/4MXn//34/5UAAwAAAAIBGdf///v////7///FDAIBAAAAAAEAFZvv///////sjgwAAQAAAAAAAAIAACFcgo6DWx4AAAEAAAACACCQj5CQkJCQkJCQkI+QgwgAAQMAO//////////////////1EAABAwA4//7//////////fz7/OgQAAEDADXy8fLy8vLy8u/7//3+2wcBAQAABBQUFBQUFBYVLfL/+v99AAQAAAAAAAAAAAAAAAB0//v+8xsAAgAAAAABAQEBAQICCd//+f+gAAMAAAAAAAAAAAAABABV//z+/jYBAwAAAAAAAAAAAAACAMH++f/CAAIAAAAAAAAAAAAAAwE0/f78/1cABAAAAAAAAAAAAAADAJ7/+f/eCQEBAAAAAAAAAAAAAgAa8v76/3oABAAAAAAAAAAAAAAEAHr/+v7zGgACAAAAAAAAAAAAAAEI3v/5/58AAwAAAAAAAAAAAAAEAFX//P7+NAADAAAAAAAAAAAAAAIAwf74/sEAAgAAAAAAAAAAAAADATT+/vz/VQAEAAAAAAAAAAAAAAMAnv/5/94IAQEAAAAAAAAAAAACABnx/vn/eQAEAAAAAAAAAAAAAAQAff/+//UZAAEAAAAAAAAAAAABAQrS8u3ylAADAAAAAAAAAAAAAAAABR4bGxsHAQEAAAAAAAAAAAAAAAEAAmC55/z86L1mBgACAAAAAAACABq9/////Pz////GIgACAAAAAQEIzP/7/P/////9+//XDQEBAAAEAF7/+f7/q1xZo//++f9uAAQAAAQApf34/5oAAAAAif/4/bMAAwAAAgC3//r/OgMHBgMs//z/xQABAAAEAKb9+P9DAAcHADT/+v20AAMAAAMAWP/2/rQEAAABp/71/2gABAAAAAIDsP///8+HhMr///++BwIBAAAAAQEFdeT8//////zrgQkBAQAAAAABAABd2vz8///8++RqBQABAAAAAQIKtf////7W1fz////CDwIBAAADAJD/9//IMQMCLL7/9/+gAAMAAgAX9Pz98BsAAQEAEej+/PshAAIDAEL/+v+7AAQAAAUArP/5/1EABAMATP75/7oABAAABQCs//j+WwAEAwA3//3+7xcAAgIAEOf+/P9FAAMBAA3p/fv/wSkAACW7//z98hYAAQADAIH/+f3/+c3M9//9+P+SAAMAAAECCLf///z+///++///wg0CAQAAAAEABX3h////////5IUJAAEAAAAAAAEAAA9JdoyNeEwTAAABAAAAAAAAAwAfitLz/fXYlzAAAgAAAAAAAAIAUuj/////////9XUAAwAAAAADAD7+//v///n///v//2oAAwAAAAIDzv/5/9pOIDm1//v98xoAAQADADf//P34LQAAAAfd//n/dgAEAAQAb/74/8UABAEGAI7/+P7BAAEABACK//f/pwEEAAQBb//5/+sPAAEEAI7/9/+rAQMABAJz//r//SsAAgQAff74/9UABAQHAKH/+/3/QAADAwBR//z9/1oAAAAo8P7+/P9OAAQBABHt/fz++ZFce+T//f/8/1QABAADAHH/+/v+//////////z/UQAEAAADAI//////////xt3//P9EAAMAAAABAESi0ubgwHEO3f/9/i0AAwAAAAACAAABCgcAACX8/v/qDwABAAAAAAMGBAAAAAgAdf/4/rsAAgAAAAACAAAAAQIAAB7o/vn/ZgAEAAACADCoRhEAAApK2v/7/uQOAQEAAAIANP//6czG4P//+v7/TgADAAAAAgA1//z//////P///WgAAwAAAAACACjn////////8rA4AAMAAAAAAAAAABNCbIiOf1olAAADAAAAAAAAAAAAAAEAapCOjpByAAAAAAAAAAAAAAABAA/y//////wZAAIAAAAAAAAAAAMASf/6+/v5/1gABAAAAAAAAAAABACR/vv///v/oQADAAAAAAAAAAABBNb//ujl///iCQABAAAAAAAAAgAu/fz/n5b/+v88AAMAAAAAAAAEAHT/9/9gUv/3/4QABAAAAAAAAAIAvP/8/y0f/f3/ywABAAAAAAABABjz///lCQLb//75IwACAAAAAAQAVv/5/68AAKL/9/9mAQQAAAAAAwCg//f/dgUEZ//4/68AAwAAAAEACeH//PwkAAAX+P7/6xAAAQAAAwA7//3/9n92dnrw//z/SgADAAAEAIP/+//+////////+/+SAAQAAAEAyf/8///////////9/9cEAAACACP5/v7+2NPT09PW/f/+/TAAAwQBZv/6/9kDAAAAAADS//n/dQAEAwCv//j/ngAEAAAEAJP/+P++AAIAD+v++v9dAQQAAAQBUf/7/vMYAABJ/////SMAAgAAAgAZ9////1kAAIny7PLFAgEAAAAAAQC48uzylwAAFRsaGxEAAAAAAAAAABAbGhsXAAIAM5COkJCQkJCMfFoqAAACAAAABABg//////////////a8QQACAAAEAFr8+fz9///////7////VgACAAQAW//8//nHxcbL6//++v/sEQEBBABb//r/4gAAAAAUmv/9/P9LAAQEAFv/+v/jCQIDAwAa9v/6/WQABAQAW//6/+MKAwQEABb0//v/UgAEBABb//r/4gAAAAAJh//4//MXAAEEAFv/+//3ube3vN7/////XwADAAQAW//8//////////zmmCcAAwAABABb//z//////////++9bQoAAQAEAFv/+//0mpeXnL76////xA8CAQQAW//6/+EAAAAAADXn/Pf/kQADBABb//r/4wsEBQQGAH3/+f3pDAAEAFv/+v/jBwABAAQDU//8//0qAAQAW//6/+MKAwQDCAFb//v+/zIABABb//r/4QAAAAAAALP/+//6IQAEAFv/+//qSENESGa4//77/dUDAQQAW/77/v/////////7+///XAADBABc////////////////+HcAAgAEAFby7/Ly8vLy8OnXtXkmAAIAAAAAChsbGxsbGxsaFAUAAAADAAAAAAAAAAADAAhgsuD4/fPXoEgDAQAAAAAAAwBB0P////37/v//8hQAAQAAAAIAU/3//fr///////rsFgABAAADASf1/vz9/+mpjaPb//MTAAEAAAMAsP/7/f+qFQAAAAhk3BoAAQACACf7/vz+zQMABAQDAAAZDQAAAAQAcf/7/P9TAAUAAAABAwAAAAAAAwCp//r/7xIBAQAAAAAAAQAAAAAAAMr/+v/KAAEAAAAAAAAAAAAAAQAD3f/6/7MAAwAAAAAAAAAAAAABAAjk//r/qgADAAAAAAAAAAAAAAEABuL/+v+tAAMAAAAAAAAAAAAAAQAB1v/6/7wAAgAAAAAAAAAAAAAAAgC9//r/2wQAAQAAAAAAAAAAAAAEAJL++v77KQICAAAAAAEDAAAAAAMAT//8+/+KAAcCAQIEAAAAAAAAAQEM5f38/fY9AAAAAAAFdRkAAQAABABu//n+//R4LBYnYc/+FQABAAABAgO4//r8///+8vv//+gVAAEAAAABAQ62///++f3//fn/+hcAAQAAAAABAABo0P3///////a0DAEBAAAAAAABAAAEOWiHjYBdKQAAAAACAByQj5CQj4l4WC0BAAACAAAAAAMANP//////////+MxzDAACAAAAAwAw/Pv8/P7//vr////WLwACAAADADH//v//9fL6///7+v/nHAECAAMAMf/+/f9UFCda0f/++v+nAAMAAwAx//79/0EAAAAO0v78/folAAIDADH//v3/RgEFBwBR//z7/24ABAMAMf/+/f9FAAMBARPv//r/pQAEAwAx//79/0UAAwAAAM7/+v/FAAEDADH//v3/RQADAAIAuf/6/9cCAAMAMf/+/f9FAAMAAwCy//r/3gUAAwAx//79/0UAAwADALT/+v/bBAADADH//v3/RQADAAEAwv/6/88AAAMAMf/+/f9FAAMBAAXd//r/uAADAwAx//79/0UAAwMDKPv++v6MAAQDADH//v3/SAQHAwCM//v9/0oAAwMAMf/+/f83AAAAYfr9/P3gCQEBAwAx//7+/6F+k8v///36/14AAwADADH+/f7+//////r7//+TAAMAAAMAMv/////////////mbQACAAAAAwAv8vHy8vLu486jXxIAAgAAAAAAAAUbGxsbGxgPAAAAAAMAAAAAAAACAGWQjpCQkJCQkJCQkI+QKAACAAMAvf////////////////9LAAMAAwCx/Pn8/f/////////9/0cAAwADALP//P/78vLy8vLy8vDyQwADAAMAs//4/70UFxQUFBQUFBQGAAAAAwCz//j/tgAAAAAAAAAAAAAAAAADALP/+P+5BgkGBgYGBgYDAAAAAAMAs//4/7IAAAAAAAAAAAAAAAAAAwCz//r/2nt9e3t7e3l7LQACAAADALP//P////////////9lAAQAAAMAs//8//79/f39/f35/V0ABAAAAwCz//z//fj4+Pj4+PT4WwAEAAADALP/+P+/Gx4bGxsbGxsKAAAAAAMAs//4/7UAAAAAAAAAAAAAAAAAAwCz//j/twIFAgICAgICAQAAAAADALP/+P+4BAcEBAQEBAQEAQAAAAMAs//4/7IAAAAAAAAAAAAAAAAAAwCz//r/236Afn5+fn59fiMAAQADALL+/P7/////////////TAADAAMAtv/////+/v7+/v7+/P5HAAMAAwCq8u/y8vLy8vLy8vLw8kMAAwAAABMbGxsbGxsbGxsbGxsbCAAAAAIAR5COkJCQkJCQkJCQjpBFAAIABACF/////////////////4AABAAEAHz8+Pz8//////////v/egAEAAQAfv/7//7y8vLy8vLy7vJ0AAQABAB+//n/5hsUFRQUFBQUFAoAAAAEAH7/+f/jAwAAAAAAAAAAAAAAAAQAfv/5/+UNBgcGBgYGBgQBAAAABAB+//n/4gAAAAAAAAAAAAAAAAAEAH7/+v/xf3t8e3t7eXtMAAIAAAQAfv/7/////////////6kABAAABAB+//v///39/f39/fn9nQAEAAAEAH7/+//++Pj4+Pj49PiZAAQAAAQAfv/5/+cjGxwbGxsbGxEAAAAABAB+//n/4wEAAAAAAAAAAAAAAAAEAH7/+f/kCgIDAgICAgIBAAAAAAQAfv/5/+QIAAEAAAAAAAAAAAAABAB+//n/5AgAAQAAAAAAAAAAAAAEAH7/+f/kCAABAAAAAAAAAAAAAAQAfv74/uMIAAEAAAAAAAAAAAAABACA//3/5wgAAQAAAAAAAAAAAAAEAHjy7PLZCAABAAAAAAAAAAAAAAAADRsbGxgBAAAAAAAAAAAAAAAAAAAAAQAAMI3O7/3536tTAwABAAAAAAEACZH2////+/z///+3BgEBAAABAgq+///7/P//////++4LAAEAAAMAnf/5/v//yJePsev/4gkAAQADADn/+/397k4AAAAAGJXwCwABAAMApf77/f9QAAMEBAMAAFkTAAEBAA3o//v/xgAEAQAAAAECAAAAAAMANf/++/95AQQAAAAAAAECAAAABABZ//z8/0sAAwABAQEBAQEBAAAEAG7/+v7/MwACAAAAAAAAAAAAAAQAd//6//8sAAAnz8/Pz8zPmQACBAB0//r//y4AADH////////FAAIEAGb/+/7/PQAAMv////36/bsAAgMASf/9/P9eAQEit7fC//z/vQACAgAh+f/7/5sABAAAAB7//P+9AAIAAQHN/vv+6hABBQYELv/8/70AAgAEAHL/+/z/nwAAAAAe//z/vQACAAEBD+T//P3/rj8ZHGX/+/+7AAIAAAMASf//+/3///P2///5/cUAAgAAAAMAXfj///r7///7////lQADAAAAAAMAL6rw///////6w1gBAQAAAAAAAAMAACNagI6GZDEAAAAAAAIAHJCPj5AnAAICAB6Qj4+QJAACAwA0/////0kAAwMAOf////9DAAMDADD8+/r8RAADAwA1/Pv6/D4AAwMAMf/+/f9FAAMDADb//v3/PwADAwAx//79/0UAAwMANv/+/f8/AAMDADH//v3/RQADAwA2//79/z8AAwMAMf/+/f9HAwYGAzj//v3/PwADAwAx//79/zsAAAAALP/+/f8/AAMDADH//v7/yre4uLfG///9/z8AAwMAMf/+//////////////3/PwADAwAx//7//////////////f8/AAMDADH//v//3M/Pz8/Z///9/z8AAwMAMf/+/f9BAAAAADL//v3/PwADAwAx//79/0YBBAQBN//+/f8/AAMDADH//v3/RQADAwA2//79/z8AAwMAMf/+/f9FAAMDADb//v3/PwADAwAx//79/0UAAwMANv/+/f8/AAMDADH//v3/RQADAwA2//79/z8AAwMAMf79/P5FAAMDADb+/fz+PwADAwAy/////0YAAwMAN/////9AAAMDAC/y8fDyQgADAwAz8vHw8jwAAwAABRsbGxsHAAAAAAYbGxsbBwAAAAIAXZCOkJCQkJCQkJCOkGUAAgAABACu////////////////vAADAAAEAKX/+////Pz8/P7//P+zAAMAAAQAnPLu8vT/////9fLv8qoAAwAAAAANFBYURf/+/f9RFBcUDgAAAAAAAAAAAAAx//79/z4AAAAAAAAAAAAAAQEEATb//v3/QwEEAQEAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAwQHBDj//v3/RQQHBAMAAAAAAAAAAAAAJv/+/f80AAAAAAAAAAACAFJ+fn6Z//7+/59+fn5ZAAEAAAQAsf/////+/v7+/////8AAAwAABACl/vr+/////////vv+swADAAAEAJ3y7vLy8vLy8vLy7/KqAAMAAAAAEhsbGxsbGxsbGxsbGxMAAAAAAAABAAZ/kI+QkJCQj5B+AwABAAAAAAEADO7//////////+wFAAEAAAAAAQAL4v/9///+/Pr83AUAAQAAAAABAArW8vDy8vn//f/fBQABAAAAAAAAARIUFBgUjv/5/98FAAEAAAAAAAAAAAAAAACC//n/3wUAAQAAAAAAAAABAQEFAYX/+f/fBQABAAAAAAAAAAAAAAQAhP/5/98FAAEAAAAAAAAAAAAABACE//n/3wUAAQAAAAAAAAAAAAAEAIT/+f/fBQABAAAAAAAAAAAAAAQAhP/5/98FAAEAAAAAAAAAAAAABACE//n/3wUAAQAAAAAAAAAAAAAEAIT/+f/fBQABAAAAAgEAAAAAAAQAhP/5/98FAAEAAAAAAAIAAAAABAGE//n/3wQAAQABADYCAAQDAgEGAJb/+f/XAQABAAQApLodAAAAAAAF3P/6/78AAgAABACU/+uNQRwZPbb//fv/jAAEAAAEAJb5/f//9fP///79+/8xAAIAAAQAnP///fv///v6////hgADAAAAAQEmidT7////////2GkAAgAAAAAAAAAABTJgg4+IbD8IAAEAAAAAAAIARJCMkIIHAAEAAwAukI6NlGEABACA////9A0AAQIAGNz////1MQEEAHf89vzkDAACAgjH//j78TEAAgQAef/5/+cMAAQAqf/6/P9OAAQABAB5//n/5wwCAIj/+vv/agAEAAAEAHn/+f/nEQBn//v6/4YABAAAAAQAef/5/+sARP38+/+jAAQBAAAABAB5//n/3TXt/vv/vQUCAQAAAAAEAHn/+v/t5P/8/+8UAAIAAAAAAAQAef/7/////f/8/V4AAwAAAAAABAB5//v///3///3/6BECAQAAAAAEAHn/+//+/v7+/vz/jwADAAAAAAQAef/7/v7/UJ//+/35LAADAAAABAB5//v9/XgAJfX9+/+6AAMAAAAEAHn/+f/oBQMAhP/7/P9SAAMAAAQAef/5/+cOAAIO4v77/t0KAgEABAB5//n/5wwABABe//z8/38AAwAEAHn/+f/nDAABAgLI//v99CEBAgQAef74/uYMAAEDADv+/Pr/rAADBAB7//3/6gwAAQADAKb/////RQAEAHPy7PLbCwABAAIBHuPx7/LDCgAADRsbGxkBAAAAAAAAExsbGx8GAAAAAHaQjJBTAAIAAAAAAAAAAAAAAAAA3v///5wABAAAAAAAAAAAAAAAAADP/Pb8kgAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+UAAQAAAAAAAAAAAAAAAAA0v/5/5QABAAAAAAAAAAAAAAAAADS//n/lAAEAAAAAAAAAAAAAAAAANL/+f+WBAgEBAQEBAQEAAAAAAAA0v/5/4wAAAAAAAAAAAAAAAAAAADS//v/yX6Afn5+fn5+eg4AAAAAANH+/f7/////////////HwAAAAAA1f/////+/v7+/v79/vUdAAAAAADH8vDy8vLy8vLy8vHy6hwAAAAAABYbGxsbGxsbGxsbGxsaAwAABYGQj42QPAACAgA3kI6PkIYKAAAI8v////+pAAMEAKD/////+xMAAAji/Pr6/OYMAAAI4Pz6+/zrEgAACOX//f/9/0MAADr//v/+/+4SAAAI5f/++/j/jAAAgv/5+v7/7hIAAAjl///a1P/RAgDJ/9vT///uEgAACOX//8eY//skGfj/pLv//+4SAAAI5f//yVb//2BU//9iuf//7hIAAAjl///SHPL/r6j/+yXB///uEgAACOX//9oAxP/29f/WAsn//+4SAAAI5f//3QCE//z8/5oAzv//7hIAAAjl///cAEL9+Pf9WADO///uEgAACOX//9oAD/j///8eAMz//+4SAAAI5f//2AIAX3t7ZwEAyv//7hIAAAjl///YAQAAAAAAAQDK///uEgAACOX//9gBAAQEBAQBAMr//+4SAAAI5f//2AEAAQAAAAEAyv//7hIAAAjl///YAQABAAAAAQDK///uEgAACOT+/tcBAAEAAAABAMn+/u0SAAAI6P//2wEAAQAAAAEAzf//8RIAAAjZ8vLNAQABAAAAAQDA8vLiEQAAARgbGxcAAAAAAAAAABYbGxkCAAIAQJCOjpA7AAIAAgA+kIuQRQACBAB4/////74AAgAEAHT///+BAAQEAHH8+Pz7/C8AAwQAbfz0/HgABAQAcv/7//v/lQADBABu//f/egAEBABy//v//f7tEwAFAG7/9/96AAQEAHL/+////P9rAAgAbv/3/3oABAQAcv/6/9b6/tEDBABu//f/egAEBABy//j/gNP//0MAAG7/9/96AAQEAHL/9/9jdf//rAAAbv/3/3oABAQAcv/3/20U+v/2JQBv//f/egAEBABy//f/eQCz/v+GAHL/9/96AAQEAHL/9/95AUr//uUBa//3/3oABAQAcv/3/3YABtP+/0Vd//f/egAEBABy//f/dgAAbf/+rmT/9/96AAQEAHL/9/92AAIU7f/wo//5/3oABAQAcv/3/3YACACW//z3//v/egAEBABy//f/dgAHADD8/f//+/96AAQEAHL/9/92AAQCAL7/+//7/3oABAQAcv72/nYABAQAVP/7/vr+egAEBAB0//v/eAAEAQEI4P////98AAQEAGzy6/JwAAQABAB28u/u8nQABAAADBsaGw0AAAAAAQQbGxsbDQAAAAAAAQAASq7j+vvkslAAAAEAAAAAAAECBpv////8/P///6UKAQEAAAAAAgCl//37//////v8/7MCAgEAAAMAVv/6/v/tm5jp//75/2UABAAAAQPP/vv+5yYAAB7e/vv93AcBAAMAMv7++/9zAAgIAGP//P3/QQADBABx//r//CsCAgICHvf/+v6AAAQEAJ//+v/nDAABAQAE2//6/64AAwIAu//6/9EAAAEAAQDE//r/yQABAADK//r/xAABAAACALf/+v/YAgAAANH/+v+/AAIAAAMAsv/6/94FAAAAz//6/8EAAQAAAwCz//r/3AQAAQDF//r/yQAAAAACALv/+v/SAQADALD/+v/aAwABAAAAzv/6/74AAgQAi/76//IYAAEBAA3p//r/mwAEBABV//z9/0QCBQUDNv7++/9lAAQCABby/vr/rAAAAACd//v++CEAAgADAJz/+v7/iCAefv7++/+tAAMAAAIBHvD/+/7/+Pf///v/9ykBAwAAAAIASvj///r+/vn+//1XAAIAAAAAAAMANr38//////3DPgADAAAAAAAAAAMAADZsi4tuOQAAAwAAAAAAAQBwkI6QkJCPh3JQIwAAAgAAAAABANH////////////yu0sAAgAAAAEAxPz5/P3///77+////3wAAgAAAQDG//z/+vLy9////fz8/z4AAwABAMb/+f+pFBgfRLP//fv+qAADAAEAxv/5/6AAAAAAAtn/+//aAwAAAQDG//n/ogEEAgcBof/6/+wPAAABAMb/+f+jAgUCBwCi//r/6w8AAAEAxv/5/6AAAAAABdz/+//ZAwAAAQDG//n/rBsfJ027//37/qUAAwABAMb//P/8+Pj8///9+/3/OQADAAEAxv/8//79/fz5+v///3MAAgAAAQDG//z/////////8LVEAAIAAAABAMb/+v/Pe3x0YUIZAAACAAAAAAEAxv/5/5sAAAAAAAACAwAAAAAAAQDG//n/pAQHBAQDAQAAAAAAAAABAMb/+f+iAAMAAAAAAAAAAAAAAAEAxv/5/6IAAwAAAAAAAAAAAAAAAQDF/vj+oQADAAAAAAAAAAAAAAABAMn//f+kAAMAAAAAAAAAAAAAAAEAvPLs8poAAwAAAAAAAAAAAAAAAAAVGxsbEQAAAAAAAAAAAAAAAAAAAAEAAEqu4/r75LJQAAABAAAAAAABAgab/////Pz///+kCgEBAAAAAAIApf/9+//////7/P+yAgIBAAADAFb/+v7/7ZuY6f/++v9kAAQAAAEDz/77/ucmAAAe3v77/dsGAQADADL+/vv/cwAICABj//v9/0AAAwQAcf/6//wrAgICAh73//r+gAAEBACf//r/5wwAAQEABNv/+v+tAAMCALv/+v/RAAABAAEAxP/6/8gAAQAAyv/6/8QAAQAAAgC3//r/1wIAAADR//r/vwACAAADALL/+v/eBQAAAM//+v/BAAEAAAMAs//6/90EAAEAxf/6/8kAAAAAAgC7//r/0wEAAwCw//r/2gMAAQAAAM7/+v/AAAIEAIv++v/yGAABAQAN6f/6/50ABAQAVf/8/f9EAgUFAzb+/vv/aAAEAgAW8v76/6wAAAAAnf/7/vokAAIAAwCc//r+/4ggHn7+/vv/tgACAAACAR7w//v+//j3///+//4zAQMAAAACAEr4///6/v/8/v32aAADAAAAAAADADe9/P/////8/5AABAAAAAAAAAADAAA2bouY+v798mAAAgAAAgAkkI+QkJCQjoVsRRQAAAIAAAADAEP/////////////5pkaAAEAAAMAPvz6/Pz////9+f7//+AgAQIAAwA///3///Xy8vz///74/6sAAwADAD///f7/RxQYKHH3/v3+9BcAAgMAP//9/v8zAAAAAIr/+/7/OgADAwA///3+/zgBBAYFU//8/f5GAAMDAD///f7/OgQHBwBj//v+/zUAAwMAP//9/v8oAAAAE8r++f3mCwEBAwA///3//6OJjKPk/////2YAAwADAD///f/////////9+ORrAAIAAAMAP//9//////r6/P6rDQACAAAAAwA///3///Pw///+/P51AAMAAAADAD///f7/RhJD2v/8//okAQIAAAMAP//9/v8zAAAm8v36/6kAAwAAAwA///3+/zgBCQCA//v9/joAAwADAD///f7/NwAEAhDn/vv/wgADAAMAP//9/v83AAMEAHH//Pz/UwADAwA//vz9/jcAAwECCt/++v3YBgIDAED/////OAADAAQAZP////9vAAMAPPLw8fI0AAMAAQIGyfLu8doWAAAHGxsbGwYAAAAAAQAMGxsbHgsAAAADABJzwer8/fDWqGcgAAAAAAAAAgBE3P////z7/v///+8qAAIAAAMAN/r//Pz////////4/zYAAgAAAgHF//r+/9KbjZ7F8v//MwACAAIAJvz+/P+MAgAAAAAcaNE3AAIAAwBI//z/+BYDBwQDAQAABQoAAAADAEn//f39RAAAAwMBAgQAAAAAAAIAKf79/f/oZRAAAAAEAQEBAAAAAAICxf/5////5JtHBwAAAwAAAAAAAgAu6f/9+vv////ZfRMAAwAAAAAAAgAksv////r4/f//4EUAAgAAAAAAAgAAP6Tt/////Pv/+j4AAwAAAAAAAgIAABliuP///vv/1QYBAQAAAAAAAAMDAAAAO97+/f3/PQADAAAAAAMAAAABBAUARv79+/5pAAQAAAgAAAEEAwIBBAYX9//6/3EABAMAOr1BAAAAAAAAAFP//Pv/XAAEAwA3///IeT4gFidq7f79/P0nAAIDADj5+v////jy+////fn/rQACAAMAOf////r7/v/9+f3//9IYAgIAAQELZLjs/////////+CIEAABAAAAAAAAABpIb4iPhmtBDgAAAQAAAAABepCPkJCQkJCQkJCQkI+QggUAAALj///////////////////yCAAAAtj//f////z8/Pz+///9/+YIAAACzfLw8vL0//////Xy8vDy2ggAAAARFBQXFEX//v3/URQXFBQSAQAAAAAAAAAAMf/+/f8+AAAAAAAAAAAAAQEBBAE2//79/0MBBAEBAQAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1/v38/kIAAwAAAAAAAAAAAAADADb/////QwADAAAAAAAAAAAAAAMAMvLx8PI/AAMAAAAAAAAAAAAAAAAGGxsbGwcAAAAAAAAAAgBckIyQcAABAAABAGmQjJBjAAIEAKz////RAAEAAAIAxv///7oABAQAofz2/MQAAQAAAgC5/PX8rgAEBACj//n/xgABAAACALv/+P+wAAQEAKP/+f/GAAEAAAIAu//4/7AABAQAo//5/8YAAQAAAgC7//j/sAAEBACj//n/xgABAAACALv/+P+wAAQEAKP/+f/GAAEAAAIAu//4/7AABAQAo//5/8YAAQAAAgC7//j/sAAEBACj//n/xgABAAACALv/+P+wAAQEAKP/+f/GAAEAAAIAu//4/7AABAQAo//5/8YAAQAAAgC7//j/sAAEBACj//n/xgABAAACALv/+P+wAAQEAKL/+f/GAAEAAAIAu//4/7AABAQAnP/5/8UAAQAAAgG6//j/qQAEBACG/vn/2QADAgIEAND/+f+TAAQEAFz/+/39QwAAAAA5+/77/2kABAIAHvj9/f/nXB4dV+P//f38JwACAAMAn//4/v//9vX///75/6wAAgAAAQIU0////Pr+//r8///bGwICAAAAAQASlOn////////smxcAAQAAAAAAAQAAGVB5jI17UxwAAAIAAAAALZCOkI8YAAEAAAEAEoyQjZA2AAAr/////1QABAAAAwBF/////zkAAQDQ/PX8jQAEAAAEAH789vzcBAAEAJf/+P/EAAEAAAIAtv/4/6YAAwQAVv/7/+8TAAEBAAvl//r/ZQAEAgAe9v/9/0EAAwIANP7+/vwqAAIAAQDK//j/dwAEBABp//n/2AQAAQAEAI3/+P+wAAMEAKP/+P+dAAQAAAMATf/7/+EIAAAD1v/6/1wABAAAAQAX8v/+/S4AACP5/v75IwACAAAAAQDC//n/YgAAVf/6/9ABAQAAAAAEAIT/9/+cAACP//f/lAAEAAAAAAMARf/7/9EBAMb/+f9TAAQAAAAAAQAR7f//9xgO8v//9RwAAQAAAAAAAgC6//n/QTT/+//IAAEAAAAAAAAEAHv/9/90aP/3/4oABAAAAAAAAAMAPP/7/7Kq//r/SwADAAAAAAAAAQAM6P/+8vD///EVAAEAAAAAAAAAAwCx/vv///v+wAACAAAAAAAAAAAEAHL//////v+DAAQAAAAAAAAAAAMAMfHx8vLw8j4AAwAAAAAAAAAAAAABGhsbGxsbAgAAAAAAACGQjpBgAAIAAAAAAAACAFqQjZAqKv///8YAAgAAAAAAAAMAuP///zkL3/z80wEAAAAAAAAAAQDB/PzrGQDJ///nDgABAQICAQAAANb//9sGAKz//vcfAAIAAAAAAQAL5P//wQAAi//6/zMAARgfHxkBABjw//+mAABq//n/TAAL2/v76RUAJv38/4YAAEr/+P9mACz+//7/QwA6//r/aAAALf77/4IAWP/7+f58AE//+v9KAAAV8f//ngCK//3+/7YAYP/7/y8AAAPa//+2ALj/7u7/5gBv//7zGAACAL3//8kG3v+xp//+H33//98FAAQAnf//1y73/3dj//9WjP//xQABBAB7///ga///Riz//5Sg//+pAAQEAFr//+2v//geCOv/zcT//4gABAMAOv///PH/1gQAu//29f3/aQAEAgAg+P///f+lAACB//z//P9KAAMBAAnk//36/20AAEf//P7//i4AAwABAMn++/3/OQAAFvH+/P7wGAABAAMArf/+/+4PAAIAyP/+/+AEAAEABACC8uzytAACBACF8uzyuAABAAAAAAwbGhsQAAEAAAobGhsSAAAAAEWTjZCLEAEBAAABAQqIkI2STwABI/n///+RAAMAAAMAgv////8uAAMAWv/4+v44AAMCACz6+/f/bAADAAMAuf/5/80EAwMBwf/6/8kCAwEAAgEl9f36/3MAAGX/+/z7MwADAAAAAwB4//r98xkP7f36/4wABAAAAAABAwXP//r/p57/+v7eDAIBAAAAAAADADn9/P3///78/0wAAwAAAAAAAAADAJP//P7+/P+pAAMAAAAAAAAAAAECD93//f7+6hsBAgAAAAAAAAAAAAQAZP/7+/99AAQAAAAAAAAAAAABAwTB//z9/9ILAgEAAAAAAAAAAAMAcP/8/f38/4cABAAAAAAAAAACAR/y/f3///78+i8AAwAAAAAAAAMAsf/6/8/J//r/xAEDAAAAAAADAFT/+/z/NCj8/Pv/aAADAAAAAgIQ5P76/5wAAI//+v3uGgECAAADAJb/+v7nEwICDOD++v+oAAMAAwA7/fv7/1sAAwMATv/7+/9LAAMCB9X//f+6AAMAAAMAq//9/+ENAQBx9+7x5SUAAgAAAgEb3/Hu9oAAABsaGhsUAAAAAAAAAAARGxsaHAAIg4+NkHIAAQAAAAABAGmQjo+JDQGY/////zcBAwAAAgEr/////6gCAA7n+vf+vAACAAADAK3/9/ruFgAEAG7//P3/RAADAwA3/f37/34ABAECB9f++v/HAQICALr/+v7iDQIBAAMAUf/8/P9QAABD//38/2EABAAAAAMAwf/5/tIDAMf/+f/OAwIBAAAAAwA4/vz8/05B//z8/0YAAwAAAAAAAwCn//r+2NP++v+2AAMAAAAAAAACASP2/f7///79+y4AAwAAAAAAAAADAIv/+/7+/P+bAAMAAAAAAAAAAAECEun//f7+8RwBAgAAAAAAAAAAAAQAbv/8+/99AAMAAAAAAAAAAAAAAwEw//79/z0BAwAAAAAAAAAAAAADADb//v3/QwADAAAAAAAAAAAAAAMANf/+/f9CAAMAAAAAAAAAAAAAAwA1//79/0IAAwAAAAAAAAAAAAADADX//v3/QgADAAAAAAAAAAAAAAMANf79/P5CAAMAAAAAAAAAAAAAAwA2/////0MAAwAAAAAAAAAAAAADADLy8fDyPwADAAAAAAAAAAAAAAAABhsbGxsHAAAAAAAAAAIAHJCPkJCQkJCQkJCQkI+QhgoAAwA0///////////////////7EwADADH//v///////////Pz7/OoSAAMALvLx8vLy8vLy8fL///798xAAAAAEFBQUFBQUFRcVyP/9+/+BAAMAAAAAAAAAAAAAAH3//fz/uAACAQAAAAEBAQEBBABG//z8/+MWAQIAAAAAAAAAAAIBF+X+/Pz8PgADAAAAAAAAAAAABAC1//v7/3UABAAAAAAAAAAAAAQAd//7+/+uAAQAAAAAAAAAAAADADv8/Pz/3RECAgAAAAAAAAAAAgIQ3v/8/Pk2AAMAAAAAAAAAAAAEAKv/+/v/awAEAAAAAAAAAAAABABr//v7/6QABAAAAAAAAAAAAAMAMvj8+//VCwIBAAAAAAAAAAABAgvW//v/+jIDBwQEBAQEBAEAAAMAoP/7/fdNAAAAAAAAAAAAAAADAFf/+/3/5HmAfn5+fn5+fX4cAAQAh/36/v7//////////////zwABACB///////+/v7+/v7+/vz+OAAEAHry7vLy8vLy8vLy8vLy8PI1AAAADhsbGxsbGxsbGxsbGxsbGwYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQICAgIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABABUsKyssFwABAAAAAAAAAAAAAAQAff/+/v+HAAQAAAAAAAAAAAAABAB8//v7/4UABAAAAAAAAAAAAAAEAHv++vr+hAAEAAAAAAAAAAAAAAQAfv////+HAAQAAAAAAAAAAAAABAB28u7u8n4ABAAAAAAAAAAAAAAAAA0bGxsbDgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAgICAgICAgIBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGiUlJSUlJSUlHAAAAAAAAAAAAgCy/vv+/v7++/7BAAEAAAAAAAACALH++/7+/v77/sAAAQAAAAAAAAIAt///////////xwABAAAAAAAAAgCb3tve3t7e296oAAEAAAAAAAAAAAIDAwMDAwMDAwIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQEBAQEBAQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeJCRRQACAAAAAAAAAAAAAAADAD7///8sAAIAAAAAAAAAAAAAAAIAv/39jwADAAAAAAAAAAAAAAADAEH//vQeAQIAAAAAAAAAAAAAAAIAv///kQADAAAAAAAAAAAAAAADAEP//vMdAQIAAAAAAAAAAAAAAAIAwf//jwADAAAAAAAAAAAAAAADAEX//vIbAQIAAAAAAAAAAAAAAAIAw/7/jQADAAAAAAAAAAAAAAADAEf//vEaAQIAAAAAAAAAAAAAAAIBxf7/igADAAAAAAAAAAAAAAADAEn//vAZAQIAAAAAAAAAAAAAAAIBxv7/iAAEAAAAAAAAAAAAAAAEAEv//u8XAQIAAAAAAAAAAAAAAAICyP7/hgADAAAAAAAAAAAAAAADAE3//u4WAQIAAAAAAAAAAAAAAAICyv7/hAADAAAAAAAAAAAAAAADAE///u0VAQIAAAAAAAAAAAAAAAICzP7/gQAEAAAAAAAAAAAAAAAEAFD//u0UAQIAAAAAAAAAAAAAAAEFzv7/fQADAAAAAAAAAAAAAAADAFL//+kUAQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgQEBAQCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAEycmpqcUgACAAAAAAAAAAAAAAQAhf////+OAAQAAAAAAAAAAAAABAB6+/f3+4MABAAAAAAAAAAAAAAEAHr79/f7gwAEAAAAAAAAAAAAAAQAhf////+OAAQAAAAAAAAAAAAAAgBJl5WVl08AAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwYGBgYDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABABUsKyssFwABAAAAAAAAAAAAAAQAff/+/v+HAAQAAAAAAAAAAAAABAB8//v7/4UABAAAAAAAAAAAAAAEAHv++vr+hAAEAAAAAAAAAAAAAAQAfv////+HAAQAAAAAAAAAAAAABAB28u7u8n4ABAAAAAAAAAAAAAAAAA0bGxsbDgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMEBAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQBfgYFnAAEAAAAAAAAAAAAAAAACAMr//9oAAQAAAAAAAAAAAAAAAAIAufv7yAABAAAAAAAAAAAAAAAAAgC8///LAAEAAAAAAAAAAQQEBAQGBL3//8wEBQQEBAQBAAAAAAAAAAAAt///xwAAAAAAAAAAACWXlpeXmJfk///ql5eXl5aXKgAAQv////////////////////9LAABB/////////////////////0oAACy3tbe3t7fs///wt7e3t7W3MwAAAAAAAAAAALn//8gAAAAAAAAAAAABAwMDAwUDvf//zAMEAwMDAwEAAAAAAAAAAgC8///LAAEAAAAAAAAAAAAAAAACALn7+8gAAQAAAAAAAAAAAAAAAAIAyf//2QABAAAAAAAAAAAAAAAAAQB4o6OBAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwQEAwAAAAAAAAAA"), (c) => c.charCodeAt(0));
function chartLabels2(raw, stride, pw, ph, scale, offset, ink3) {
  function mask(index, w, h) {
    const id = index + ":" + w + ":" + h;
    if (glyphMasks2.has(id)) return glyphMasks2.get(id);
    const a = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = Math.max(0, Math.min(19, (i + 0.5) * 20 / w - 0.5));
      const y = Math.max(0, Math.min(21, (j + 0.5) * 22 / h - 0.5));
      const dx = x - Math.floor(x), dy = y - Math.floor(y);
      const k = index * 440 + Math.floor(y) * 20 + Math.floor(x);
      const r = x >= 19 ? 0 : 1, b = y >= 21 ? 0 : 20;
      a[j * w + i] = Math.round((1 - dy) * ((1 - dx) * coverage2[k] + dx * coverage2[k + r]) + dy * ((1 - dx) * coverage2[k + b] + dx * coverage2[k + b + r]));
    }
    if (a.length <= 2048) {
      if (glyphMasks2.size >= 384) glyphMasks2.delete(glyphMasks2.keys().next().value);
      glyphMasks2.set(id, a);
    }
    return a;
  }
  return function label(x, y, value, color = ink3, size = 2) {
    const w = Math.round(5 * size * scale), h = Math.round(7 * size * scale), top = Math.round(y * scale);
    for (const ch of String(value).toUpperCase()) {
      const left = Math.round((offset() + x) * scale), index = chartAlphabet2.indexOf(ch);
      x += size * 6;
      if (index < 0 || ch === " ") continue;
      const a = mask(index, w, h);
      for (let j = Math.max(0, -top); j < Math.min(h, ph - top); j++) {
        let pos = (top + j) * stride + 1 + 3 * Math.max(0, left);
        for (let i = Math.max(0, -left); i < Math.min(w, pw - left); i++, pos += 3) {
          const alpha = a[j * w + i];
          if (!alpha) continue;
          if (alpha === 255) {
            raw[pos] = color[0];
            raw[pos + 1] = color[1];
            raw[pos + 2] = color[2];
            continue;
          }
          for (let k = 0; k < 3; k++) raw[pos + k] = Math.round((raw[pos + k] * (255 - alpha) + color[k] * alpha) / 255);
        }
      }
    }
  };
}

// src/engine/indicators.mjs
function calcWma2(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || period <= 0 || values.length < period) return out;
  const denom = period * (period + 1) / 2;
  const direct = () => {
    for (let i = period - 1; i < values.length; i++) {
      let weightedSum2 = 0;
      for (let j = 0; j < period; j++) weightedSum2 += values[i - period + 1 + j] * (j + 1);
      out[i] = weightedSum2 / denom;
    }
    return out;
  };
  if (!Number.isSafeInteger(period)) return direct();
  const numeric = new Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value !== null && !["number", "string", "boolean"].includes(typeof value)) return direct();
    const n = Number(value);
    if (!Number.isFinite(n)) return direct();
    numeric[i] = n;
  }
  let windowSum = 0, weightedSum = 0;
  for (let j = 0; j < period; j++) {
    windowSum += numeric[j];
    weightedSum += numeric[j] * (j + 1);
  }
  out[period - 1] = weightedSum / denom;
  for (let i = period; i < values.length; i++) {
    const next = numeric[i], previous = numeric[i - period];
    weightedSum = weightedSum - windowSum + period * next;
    windowSum = windowSum - previous + next;
    if ((i - period + 1) % 128 === 0) {
      windowSum = 0;
      weightedSum = 0;
      for (let j = 0; j < period; j++) {
        const value = numeric[i - period + 1 + j];
        windowSum += value;
        weightedSum += value * (j + 1);
      }
    }
    out[i] = weightedSum / denom;
  }
  return out;
}
function calcEma2(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
function calcRsi2(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gainSum = 0, lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? avgGain === 0 ? 50 : 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? Math.abs(diff) : 0)) / period;
    out[i] = avgLoss === 0 ? avgGain === 0 ? 50 : 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}
function calcAtr2(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length < period + 1) return out;
  const trs = new Array(candles.length).fill(null);
  for (let i = 1; i < candles.length; i++) {
    trs[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += trs[i];
  let atr = sum / period;
  out[period] = atr;
  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = atr;
  }
  return out;
}
function calcAdx2(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length < period * 2) return out;
  const plusDm = new Array(candles.length).fill(0);
  const minusDm = new Array(candles.length).fill(0);
  const tr = new Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }
  let smoothTr = 0, smoothPlus = 0, smoothMinus = 0;
  for (let i = 1; i <= period; i++) {
    smoothTr += tr[i];
    smoothPlus += plusDm[i];
    smoothMinus += minusDm[i];
  }
  const dx = new Array(candles.length).fill(null);
  const computeDx = (sTr, sP, sM) => {
    if (sTr === 0) return 0;
    const pdi = 100 * sP / sTr;
    const mdi = 100 * sM / sTr;
    return pdi + mdi === 0 ? 0 : 100 * Math.abs(pdi - mdi) / (pdi + mdi);
  };
  dx[period] = computeDx(smoothTr, smoothPlus, smoothMinus);
  for (let i = period + 1; i < candles.length; i++) {
    smoothTr = smoothTr - smoothTr / period + tr[i];
    smoothPlus = smoothPlus - smoothPlus / period + plusDm[i];
    smoothMinus = smoothMinus - smoothMinus / period + minusDm[i];
    dx[i] = computeDx(smoothTr, smoothPlus, smoothMinus);
  }
  let adxSum = 0;
  for (let i = period; i < period * 2; i++) adxSum += dx[i];
  let adx = adxSum / period;
  out[period * 2 - 1] = adx;
  for (let i = period * 2; i < candles.length; i++) {
    adx = (adx * (period - 1) + dx[i]) / period;
    out[i] = adx;
  }
  return out;
}
function calcAnchoredVwapSeries2(candles5m, anchorFn) {
  const out = new Array(candles5m.length).fill(null);
  let currentAnchor = null;
  let cumPv = 0;
  let cumVol = 0;
  for (let i = 0; i < candles5m.length; i++) {
    const c = candles5m[i];
    const anchor = anchorFn(c.ts);
    if (anchor !== currentAnchor) {
      currentAnchor = anchor;
      cumPv = 0;
      cumVol = 0;
    }
    const typical = (c.high + c.low + c.close) / 3;
    cumPv += typical * c.volume;
    cumVol += c.volume;
    out[i] = cumVol > 0 ? cumPv / cumVol : null;
  }
  return out;
}
function evaluateMaZone2(close, wma12, ema21, { trendFilterEnabled = true } = {}) {
  if (!Number.isFinite(close) || !Number.isFinite(wma12) || !Number.isFinite(ema21)) {
    return { state: "UNAVAILABLE", allowedSide: "NONE", upper: null, lower: null };
  }
  const upper = Math.max(wma12, ema21);
  const lower = Math.min(wma12, ema21);
  if (close > upper) return { state: "STRONG BULLISH", allowedSide: trendFilterEnabled ? "LONG" : "BOTH", upper, lower };
  if (close < lower) return { state: "STRONG BEARISH", allowedSide: trendFilterEnabled ? "SHORT" : "BOTH", upper, lower };
  return { state: "MIXED / WAIT", allowedSide: trendFilterEnabled ? "WAIT" : "BOTH", upper, lower };
}
function evaluateVwapAlignment2(price, avwap15m, avwap1h, avwap4h) {
  if (![price, avwap15m, avwap1h, avwap4h].every(Number.isFinite)) return "UNAVAILABLE";
  if (price > avwap15m && avwap15m > avwap1h && avwap1h > avwap4h) return "BULLISH";
  if (price < avwap15m && avwap15m < avwap1h && avwap1h < avwap4h) return "BEARISH";
  return "MIXED";
}
function stepRetestState2(prevState, candle, level, side) {
  const state = prevState || { phase: "IDLE", direction: side || null, breakCandleTs: null };
  if (!Number.isFinite(level)) return { phase: "IDLE", direction: null, breakCandleTs: null, confirmed: false };
  if (state.phase === "IDLE") {
    if (side !== "SHORT" && candle.close > level) return { phase: "WAIT RETEST", direction: "LONG", breakCandleTs: candle.ts, confirmed: false };
    if (side !== "LONG" && candle.close < level) return { phase: "WAIT RETEST", direction: "SHORT", breakCandleTs: candle.ts, confirmed: false };
    return { phase: "IDLE", direction: null, breakCandleTs: null, confirmed: false };
  }
  if (state.phase === "WAIT RETEST") {
    if (state.direction === "LONG") {
      if (candle.close < level) return { phase: "FAILED", direction: "LONG", breakCandleTs: state.breakCandleTs, confirmed: false };
      if (candle.low <= level && candle.close > level) return { phase: "RETEST OK", direction: "LONG", breakCandleTs: state.breakCandleTs, confirmed: true };
      return state;
    }
    if (state.direction === "SHORT") {
      if (candle.close > level) return { phase: "FAILED", direction: "SHORT", breakCandleTs: state.breakCandleTs, confirmed: false };
      if (candle.high >= level && candle.close < level) return { phase: "RETEST OK", direction: "SHORT", breakCandleTs: state.breakCandleTs, confirmed: true };
      return state;
    }
  }
  return { phase: "IDLE", direction: null, breakCandleTs: null, confirmed: false };
}
function computeIndicatorBundle2(candles5m, { projectAnchors = false } = {}) {
  const closes = candles5m.map((c) => c.close);
  const volumes = candles5m.map((c) => c.volume);
  const wma12 = calcWma2(closes, 12);
  const wma144 = calcWma2(closes, 144);
  const ema21 = calcEma2(closes, 21);
  const ema50 = calcEma2(closes, 50);
  const ema200 = calcEma2(closes, 200);
  const dailyVwap = projectAnchors ? null : calcAnchoredVwapSeries2(candles5m, getDailySessionStartMs);
  const avwap15m = projectAnchors ? null : calcAnchoredVwapSeries2(candles5m, getAvwap15mAnchorMs);
  const avwap1h = projectAnchors ? null : calcAnchoredVwapSeries2(candles5m, getAvwap1hAnchorMs);
  const avwap4h = projectAnchors ? null : calcAnchoredVwapSeries2(candles5m, getAvwap4hAnchorMs);
  const rsi14 = calcRsi2(closes, 14);
  const adx14 = calcAdx2(candles5m, 14);
  const atr14 = calcAtr2(candles5m, 14);
  const volEma20 = calcEma2(volumes, 20);
  const volSma20 = calcSma2(volumes, 20);
  const volMa20 = volEma20;
  const orbByIndex = new Array(candles5m.length).fill(null);
  const span = candles5m[1]?.ts - candles5m[0]?.ts;
  let session = null, high = -Infinity, low = Infinity, first = 0;
  for (let i = 0; i < candles5m.length; i++) {
    const c = candles5m[i], start = getDailySessionStartMs(c.ts);
    if (start !== session) {
      session = start;
      high = -Infinity;
      low = Infinity;
      first = i;
    }
    if (c.ts < start + 36e5) {
      high = Math.max(high, c.high);
      low = Math.min(low, c.low);
    } else if (span > 0 && span <= 36e5 && candles5m[first].ts === start && i - first >= 36e5 / span) orbByIndex[i] = { high, low };
  }
  return { wma12, wma144, ema21, ema50, ema200, dailyVwap, avwap15m, avwap1h, avwap4h, rsi14, adx14, atr14, volMa20, volSma20, volEma20, orbByIndex };
}
function calcSma2(values, period) {
  const out = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

// src/engine/mtfStatus.mjs
var STATUS_TFS2 = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "1d"];
function timeframeStatus2(candles, tf, nowMs = Date.now()) {
  const span = RESOLUTION_MS[tf];
  if (!STATUS_TFS2.includes(tf)) return null;
  const v = validateCandles(candles, { timeframe: tf, nowMs });
  if (!v.ok || v.candles.length < 200 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) return null;
  return statusAt2(v.candles, tf, computeIndicatorBundle2(v.candles), v.candles.length - 1);
}
function statusAt2(rows, tf, b, i) {
  if (i < 199) return null;
  const c = rows[i], adx = b.adx14[i], wma = b.wma12[i], ema = b.ema21[i];
  if (![adx, wma, ema].every(Number.isFinite)) return null;
  const zone = evaluateMaZone2(c.close, wma, ema);
  return { tf, ts: c.ts, price: c.close, adx, wma12: wma, ema21: ema, status: adx < 20 ? "CHOPPY" : zone.allowedSide === "LONG" ? "BULLISH" : zone.allowedSide === "SHORT" ? "BEARISH" : "MIXED" };
}
function statusTransition2(market, previous, current) {
  if (!current || !previous || previous.tf !== current.tf || current.ts <= previous.ts || current.status === previous.status) return null;
  return { id: [market, current.tf, current.ts, current.status].join(":"), market, ...current, previousStatus: previous.status, entryAuthorized: false };
}

// src/github/workerChartPng.mjs
var ist2 = (ms) => formatIstTimestamp(ms);
var u322 = (n) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
var join2 = (...a) => {
  const b = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) {
    b.set(x, i);
    i += x.length;
  }
  return b;
};
var enc3 = new TextEncoder();
var pngCrc2 = Uint32Array.from({ length: 256 }, (_, c) => {
  for (let bit = 0; bit < 8; bit++) c = c >>> 1 ^ (c & 1 ? 3988292384 : 0);
  return c;
});
function chunk2(name, data) {
  const b = join2(enc3.encode(name), data);
  let c = 4294967295;
  for (let i = 0; i < b.length; i++) c = c >>> 8 ^ pngCrc2[(c ^ b[i]) & 255];
  return join2(u322(data.length), b, u322(c ^ 4294967295));
}
var ink2 = [23, 41, 72];
var muted2 = [84, 103, 128];
var grid2 = [222, 230, 241];
var blue2 = [0, 0, 255];
var red2 = [255, 0, 0];
var fmt3 = (v) => Number.isFinite(v) ? v.toFixed(2) : "-";
function samePlotWindow2(name, from, to) {
  const period = {
    VWAP_STANDARD: 864e5,
    VWAPH: 864e5,
    VWAPL: 864e5,
    VWAPC: 864e5,
    AVWAP15M: 9e5,
    AVWAP30M: 18e5,
    AVWAP1H: 36e5,
    AVWAP4H: 144e5
  }[name];
  return !period || Number.isFinite(from) && Number.isFinite(to) && Math.floor(from / period) === Math.floor(to / period);
}
async function workerChartPng2(chart) {
  const marketPrice2 = (v) => Number.isFinite(v) ? v.toFixed(["XRPUSD", "SOLUSD"].includes(chart?.market) ? 4 : 2) : "-";
  const panels = chart?.panels ?? [chart], summary = chart?.summary;
  if (!panels.length || panels.length > 10 || summary?.length > 10) throw Error("INVALID_CHART");
  const master = summary && chart.masterDetails;
  const wrap = (v) => String(v ?? "").replace(/[^\x20-\x7e]/g, " ").split(/\s+/).reduce((a, t) => {
    if (!a.length || a.at(-1).length + t.length + 1 > 55) a.push(t);
    else a[a.length - 1] += " " + t;
    return a;
  }, []);
  const detailRows = master ? [...wrap("SIGNAL " + master.action), ...String(master.sharedDetails ?? "").split("\n").flatMap(wrap), ...master.events.flatMap(wrap), ...String(master.studies ?? "").split("\n").flatMap(wrap)] : [];
  const compact = !!chart?.compact && !summary, hd = !!chart?.hd && compact, scale = hd || compact && chart.pageNumber === 1 ? 1.5 : 1;
  if (chart?.hd && (!hd || panels.length !== STATUS_TFS2.length || panels.some((p, i) => p.tf !== STATUS_TFS2[i]))) throw Error("INVALID_HD_LAYOUT");
  const logicalWidth = master ? 1440 : compact ? 1440 : 720, logicalHeight = hd ? 2700 : 540 * (compact ? Math.ceil(panels.length / 2) : panels.length);
  const w = logicalWidth * scale, h = master ? 430 + Math.ceil(summary.length / 2) * 280 + summary.length * 76 + detailRows.length * 22 : summary ? 120 + summary.length * 74 : logicalHeight * scale, stride = w * 3 + 1;
  let offsetX = 0;
  const raw = new Uint8Array(stride * h).fill(255);
  for (let i = 0; i < h; i++) raw[i * stride] = 0;
  function rect(x, y, width, height, color) {
    x = Math.round((x + offsetX) * scale);
    y = Math.round(y * scale);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
    for (let j = Math.max(0, y); j < Math.min(h, y + height); j++)
      for (let i = Math.max(0, x); i < Math.min(w, x + width); i++) raw.set(color, j * stride + 1 + i * 3);
  }
  function blendPixel(x, y, color, alpha) {
    if (x < 0 || x >= w || y < 0 || y >= h || alpha <= 0) return;
    const at = y * stride + 1 + x * 3;
    for (let k = 0; k < 3; k++) raw[at + k] = Math.round(raw[at + k] * (1 - alpha) + color[k] * alpha);
  }
  function strokeSegment(x0, y0, x1, y1, color, width = 2) {
    x0 = (x0 + offsetX) * scale;
    x1 = (x1 + offsetX) * scale;
    y0 *= scale;
    y1 *= scale;
    const dx = x1 - x0, dy = y1 - y0, steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 1.5));
    const radius = Math.max(0.5, width * scale / 2);
    for (let i = 0; i <= steps; i++) {
      const x = x0 + dx * i / steps, y = y0 + dy * i / steps;
      for (let py = Math.floor(y - radius - 0.5); py <= Math.ceil(y + radius + 0.5); py++)
        for (let px = Math.floor(x - radius - 0.5); px <= Math.ceil(x + radius + 0.5); px++) {
          const coverage3 = Math.max(0, Math.min(1, radius + 0.5 - Math.hypot(px + 0.5 - x, py + 0.5 - y)));
          blendPixel(px, py, color, coverage3);
        }
    }
  }
  const label = chartLabels2(raw, stride, w, h, scale, () => offsetX, ink2);
  if (master) {
    const bg = [15, 23, 36], fg = [230, 238, 248], green = [74, 222, 128], bear = [248, 113, 113], yellow = [250, 204, 21];
    rect(0, 0, w, h, bg);
    label(20, 18, "629 / " + (chart.market ?? "BTCUSD") + " - MTF TREND", fg, 3);
    label(20, 54, "CLOSED CANDLES / IST / AUTO ORDERS OFF", fg, 2);
    summary.forEach((p, i) => {
      const x = 12 + i % 2 * 714;
      const y2 = 90 + Math.floor(i / 2) * 280;
      rect(x, y2, 702, 268, [24, 37, 53]);
      rect(x, y2, 702, 36, [31, 47, 65]);
      label(x + 12, y2 + 8, String(p.tf).toUpperCase(), fg, 3);
      if (p.missing) {
        label(x + 180, y2 + 10, "WAIT DATA", yellow, 2);
        label(x + 12, y2 + 65, String(p.reason ?? "MISSING DATA").slice(0, 90), fg, 1);
        return;
      }
      const signal = p.signal ?? "WAIT";
      const { text: signalLabel, color: sc } = displaySignal629(p);
      rect(x + 175, y2 + 4, 225, 28, sc);
      label(x + 180, y2 + 10, signalLabel, signal === "WAIT" ? ink2 : [255, 255, 255], 3);
      rect(x + 415, y2 + 4, 150, 28, directionColor629(p.direction ?? "MIXED"));
      label(x + 420, y2 + 10, p.direction ?? "MIXED", String(p.direction ?? "").startsWith("WAIT") ? ink2 : [255, 255, 255], 2);
      const c = p.candle;
      const valid = c && ["open", "high", "low", "close"].every(
        (k) => Number.isFinite(c[k])
      ) && c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close);
      if (valid) {
        const color = c.close > c.open ? blue2 : c.close < c.open ? red2 : yellow;
        const range = c.high - c.low;
        const Y = (v2) => range > 0 ? y2 + 60 + (c.high - v2) * 132 / range : y2 + 126;
        rect(
          x + 74,
          Y(c.high),
          4,
          Math.max(2, Y(c.low) - Y(c.high)),
          color
        );
        rect(
          x + 48,
          Y(Math.max(c.open, c.close)),
          56,
          Math.max(3, Math.abs(Y(c.open) - Y(c.close))),
          color
        );
        label(x + 12, y2 + 207, p.candleColor ?? "DOJI", color, 2);
        label(x + 155, y2 + 48, "CLOSE PRICE", fg, 2);
        label(x + 155, y2 + 72, marketPrice2(c.close), color, 3);
        label(x + 155, y2 + 110, "VOLUME " + fmt3(c.volume), fg, 2);
      } else {
        label(x + 12, y2 + 90, "WAIT DATA", yellow, 2);
      }
      const v = p.volumeInfo;
      label(x + 155, y2 + 136, "VOL " + (v?.status === "OK" ? v.strength + " " + fmt3(v.ratio) + "X" : "WAIT DATA"), fg, 2);
      label(x + 155, y2 + 162, "RSI " + fmt3(p.rsi) + " / ADX " + fmt3(p.adx), fg, 2);
      label(x + 155, y2 + 188, "MA ABOVE " + (p.above ?? "-") + " BELOW " + (p.below ?? "-") + " / " + (p.total ?? "-"), fg, 2);
      label(x + 155, y2 + 212, "TREND " + (p.direction ?? "MIXED"), fg, 2);
      label(
        x + 12,
        y2 + 234,
        Number.isFinite(p.closedAt) ? ist2(p.closedAt) : "WAIT DATA",
        fg,
        1
      );
      const cross = (p.crosses ?? [])[0];
      label(x + 12, y2 + 250, cross ? ("CROSS " + (cross.pair ?? "MA") + " " + (cross.direction ?? "")).slice(0, 100) : "NO CROSS IN AVAILABLE HISTORY", fg, 1);
      label(
        x + 360,
        y2 + 234,
        String(p.statusText ?? signal).slice(0, 50),
        yellow,
        1
      );
    });
    let y = 100 + Math.ceil(summary.length / 2) * 280;
    label(12, y, "NEAREST MA LEVELS", fg, 2);
    y += 24;
    label(12, y, "TF", fg, 2);
    label(90, y, "SUPPORT", green, 2);
    label(300, y, "CLOSE", yellow, 2);
    label(490, y, "RESISTANCE", bear, 2);
    y += 22;
    const shortName = (n) => String(n ?? "-").replace("VWAP_STANDARD", "VWAP").replace(/^(WMA12|WMA144|EMA21|EMA50|EMA200)C$/, "$1");
    summary.forEach((p, i) => {
      rect(0, y, w, 42, i % 2 ? [24, 37, 53] : [31, 47, 65]);
      label(12, y + 10, p.tf, fg, 2);
      if (p.missing) label(90, y + 10, "WAIT DATA", yellow, 2);
      else {
        label(90, y + 3, fmt3(p.maSupport?.value), green, 2);
        label(90, y + 20, shortName(p.maSupport?.name), green, 1);
        label(300, y + 10, marketPrice2(p.close), yellow, 2);
        label(490, y + 3, fmt3(p.maResistance?.value), bear, 2);
        label(490, y + 20, shortName(p.maResistance?.name), bear, 1);
      }
      y += 44;
    });
    y += 8;
    label(12, y, "ATR / ESTIMATED RANGE", fg, 2);
    y += 24;
    label(12, y, "TF", fg, 2);
    label(90, y, "LOW", bear, 2);
    label(300, y, "CLOSE", yellow, 2);
    label(490, y, "HIGH", green, 2);
    y += 22;
    summary.forEach((p, i) => {
      rect(0, y, w, 30, i % 2 ? [24, 37, 53] : [31, 47, 65]);
      label(12, y + 7, p.tf, fg, 2);
      if (p.missing) {
        label(90, y + 7, "WAIT DATA", yellow, 2);
      } else {
        label(90, y + 7, Number.isFinite(p.atr) ? fmt3(p.close - p.atr) : "-", bear, 2);
        label(300, y + 7, marketPrice2(p.close), yellow, 2);
        label(490, y + 7, Number.isFinite(p.atr) ? fmt3(p.close + p.atr) : "-", green, 2);
      }
      y += 32;
    });
    y += 10;
    label(12, y, "INDICATOR DETAILS / MARKET UPDATE", fg, 2);
    y += 25;
    for (const line of detailRows) {
      label(12, y, line, fg, 2);
      y += 22;
    }
  } else if (summary) {
    rect(0, 0, w, 54, ink2);
    label(18, 16, "ASSTRADES / " + (chart.market ?? "BTCUSD") + "    MASTER SUMMARY", [255, 255, 255], 3);
    label(18, 76, "TF      CLOSE       ABOVE   BELOW    ATR14     RANGE");
    summary.forEach((p, i) => {
      const y = 112 + i * 74;
      rect(0, y, w, 72, i % 2 ? [250, 252, 254] : [239, 245, 252]);
      label(18, y + 24, p.tf, ink2, 3);
      if (p.missing) return label(114, y + 26, "WAIT DATA", muted2);
      if (p.candleColor) rect(88, y + 21, 14, 14, p.candleColor === "BLUE" ? blue2 : p.candleColor === "RED" ? red2 : [128, 128, 128]);
      label(114, y + 21, marketPrice2(p.close));
      label(114, y + 46, ist2(p.closedAt), muted2, 1);
      label(258, y + 14, p.above + "/" + p.total, [20, 120, 65]);
      rect(254, y + 40, 98, 22, directionColor629(p.direction ?? "WAIT"));
      label(258, y + 44, p.direction ?? "-", String(p.direction ?? "").startsWith("WAIT") ? ink2 : [255, 255, 255], 2);
      label(354, y + 14, p.below + "/" + p.total, red2);
      const badge = displaySignal629(p);
      rect(385, y + 40, 73, 22, badge.color);
      label(390, y + 44, badge.text, (p.signal ?? "WAIT") === "WAIT" ? ink2 : [255, 255, 255], 1);
      label(462, y + 26, fmt3(p.atr));
      label(576, y + 26, (p.phase ?? "-").replace("FAILED_", "FAIL ").replaceAll("_", " "), ink2, p.phase?.length > 11 ? 1 : 2);
    });
  } else panels.forEach((p, index) => {
    offsetX = compact ? index % 2 * 720 : 0;
    const top = (compact ? Math.floor(index / 2) : index) * 540;
    rect(0, top, 720, 42, [237, 243, 252]);
    if (p?.missing) {
      label(18, top + 12, p.tf + " / WAIT DATA");
      if (p.reason) label(18, top + 48, String(p.reason).slice(0, 110), muted2, 1);
      return;
    }
    const rows = p?.candles?.slice(-60);
    if (!rows?.length || rows.some((c) => !["open", "high", "low", "close"].every((k) => Number.isFinite(c[k])) || c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close))) throw Error("INVALID_CHART");
    const end = rows.at(-1);
    label(12, top + 11, p.tf ?? "BTC", ink2, 3);
    label(86, top + 14, (chart.market ?? "BTCUSD") + "  " + marketPrice2(end.close));
    if (p.study) label(350, top + 14, p.study.replace("_", " "), muted2);
    else if (Number.isFinite(p.atr)) label(350, top + 14, "ATR " + fmt3(p.atr), muted2);
    if (Number.isFinite(p.closedAt)) label(534, top + 14, ist2(p.closedAt), muted2);
    if (compact) {
      const direction = p.direction ?? "MIXED", signal = p.signal ?? "WAIT", phase = (p.phase ?? "NO RETEST").replaceAll("_", " ");
      const green = [20, 120, 65], bear = [180, 35, 45], amber = [250, 210, 75], white = [255, 255, 255];
      rect(0, top, 720, 42, [237, 243, 252]);
      label(10, top + 8, p.tf, ink2, 2);
      if (chart.pageNumber === 1) label(10, top + 20, chart.market ?? "BTCUSD", ink2, 1);
      rect(65, top + 4, 100, 22, directionColor629(direction));
      label(72, top + 5, "MA TREND", direction.startsWith("WAIT") ? ink2 : white, 1);
      label(72, top + 12, direction, direction.startsWith("WAIT") ? ink2 : white, 2);
      const { text: signalLabel, color: signalColor } = displaySignal629(p);
      rect(170, top + 4, 100, 22, signalColor);
      label(176, top + 8, signalLabel, ["BUY", "SELL", "HOLD", "RUNNING", "SL", "EXIT", "TARGET", "MIXED", "T1", "T2", "T3"].includes(signal) ? white : ink2, 2);
      const headerReason = p.entryReasonText || "RANGE " + phase;
      rect(275, top + 4, 205, 22, [220, 230, 240]);
      label(280, top + 9, headerReason.slice(0, 32), ink2, 1);
      label(490, top + 7, "C " + marketPrice2(end.close), end.close >= end.open ? blue2 : red2, 2);
      if (Number.isFinite(p.closedAt)) label(490, top + 29, ist2(p.closedAt), muted2, 1);
      if (p.statusText) label(10, top + 30, (p.statusText + (p.entryReasonText ? " | RANGE " + phase : "")).slice(0, 76), ink2, 1);
      if (hd) {
        const crosses = (p.crosses ?? []).slice(0, 3).map((e) => (e.fresh ? "NEW " : "HIST ") + e.pair.replace("dailyVwap", "VWAP") + " " + e.direction).join(" | ") || "NO CROSS HISTORY";
        if (chart.offlinePreview) label(10, top + 517, chart.market + " / OFFLINE SYNTHETIC / AUTO ORDERS OFF", ink2, 2);
        label(10, top + 44, "CROSS " + crosses, muted2, 1);
        const retest = p.retest || (/^RETEST_/.test(p.phase ?? "") ? p.phase : "NONE");
        const range = ["BO " + (p.breakout || (p.phase === "BREAKOUT" ? "ACTIVE" : "NONE")), "BD " + (p.breakdown || (p.phase === "BREAKDOWN" ? "ACTIVE" : "NONE")), "RETEST " + retest].join(" | ");
        label(10, top + 59, (p.levelText ? p.levelText + "  RETEST " + retest : range).slice(0, 112), ink2, 1);
      } else {
        if (!p.statusText && Number.isFinite(p.atr)) label(10, top + 30, "ATR " + fmt3(p.atr), muted2, 1);
        chartNoteLines629(p.retest, p.breakout).forEach((note, i) => label(10, top + 43 + i * 8, note, ink2, 1));
      }
    }
    if (p.plot) {
      const values2 = p.plot.filter(Number.isFinite);
      if (!values2.length) return label(20, top + 180, "WAIT DATA");
      const low = Math.min(...values2), high = Math.max(...values2);
      const y = (v) => top + 88 + (high - v) * 246 / (high - low || 1);
      for (let j = 0; j <= 4; j++) {
        rect(14, top + 88 + j * 61.5, 574, 1, grid2);
        label(596, top + 82 + j * 61.5, fmt3(high - j * (high - low) / 4), muted2, 1);
      }
      for (let j = 1; j < p.plot.length; j++) {
        const a = p.plot[j - 1], b = p.plot[j];
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        const n = Math.max(12, Math.ceil(Math.abs(y(a) - y(b))));
        for (let i = 0; i <= n; i++) rect(14 + 570 * (j - 1 + i / n) / (p.plot.length - 1), y(a) + (y(b) - y(a)) * i / n, 3, 3, blue2);
      }
      label(16, top + 366, p.study + "  " + fmt3(values2.at(-1)));
      return;
    }
    const lines = Object.entries(p.overlays ?? {}).filter(([, o]) => o.enabled !== false && Array.isArray(o.values));
    const levels = (p.levels ?? []).filter(Number.isFinite);
    const values = [...rows.flatMap((c) => [c.high, c.low]), ...lines.flatMap(([, o]) => o.values.slice(-rows.length).filter(Number.isFinite)), ...p.study ? levels : []];
    const min = Math.min(...values), max = Math.max(...values), pad = (max - min || 1) * 0.04;
    const lo = min - pad, hi = max + pad, span = hi - lo;
    const height = hd ? 236 : p.volume ? 260 : 324;
    const plotWidth = hd ? 630 : compact ? 475 : 582, plotTop = hd ? 82 : 58;
    const X = (i) => Math.round(10 + (i + 0.5) * plotWidth / rows.length), Y = (v) => top + plotTop + Math.round((hi - v) * height / span);
    for (let i = 0; i <= 4; i++) {
      const y = top + plotTop + i * height / 4;
      rect(8, y, plotWidth + 4, 1, grid2);
      if (!compact || hd) label(hd ? 650 : 602, y - 6, fmt3(hi - i * span / 4), muted2, 1);
    }
    for (const level of levels.filter((v) => v >= lo && v <= hi)) for (let x = 10; x < plotWidth + 8; x += 12) rect(x, Y(level), 7, 2, muted2);
    for (const [name, value] of p.tradeLevels ?? []) {
      if (!Number.isFinite(value) || value < lo || value > hi) continue;
      const color = name === "ENTRY" ? ENTRY_COLORS_629.BUY : ENTRY_COLORS_629[name] ?? ENTRY_COLORS_629.BUY;
      for (let x = 10; x < plotWidth + 8; x += 12) rect(x, Y(value), 7, 1, color);
      label(12, Math.max(top + plotTop, Y(value) - 9), name + " " + fmt3(value), color, 1);
    }
    const peak = Math.max(1, ...rows.map((c) => c.volume ?? 0), ...(p.volumeLine ?? []).filter(Number.isFinite));
    for (const [name, o] of lines) {
      const a = o.values.slice(-rows.length), offset = rows.length - a.length;
      const color = /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((v) => parseInt(v, 16)) : ink2;
      const width = Number.isInteger(o.width) && o.width >= 1 && o.width <= 5 ? o.width : 2;
      for (let i = 1; i < a.length; i++) {
        if (!Number.isFinite(a[i - 1]) || !Number.isFinite(a[i])) continue;
        if (!samePlotWindow2(name, rows[i - 1 + offset].ts, rows[i + offset].ts)) continue;
        const x = X(i - 1 + offset), y = Y(a[i - 1]), dx = X(i + offset) - x, dy = Y(a[i]) - y, n = Math.max(dx, Math.abs(dy));
        for (let j = 0; j < n; j++) {
          const pos = x + j * dx / n;
          if (o.style === "dashed" && pos % 12 >= 8 || o.style === "dotted" && pos % 8 >= 2) continue;
          if (hd) strokeSegment(pos, y + j * dy / n, pos + dx / n, y + (j + 1) * dy / n, color, width);
          else rect(pos - Math.floor(width / 2), y + j * dy / n - Math.floor(width / 2), width, width, color);
        }
      }
    }
    drawChartMarkers629({ p, rows, span: RESOLUTION_MS[p.tf], X, Y, rect, label, top: top + plotTop, plotHeight: height, plotWidth });
    rows.forEach((c, i) => {
      const x = X(i), color = c.close >= c.open ? blue2 : red2;
      rect(x, Y(c.high), 1, Y(c.low) - Y(c.high) + 1, color);
      rect(x - 3, Y(Math.max(c.open, c.close)), 7, Math.max(2, Math.abs(Y(c.close) - Y(c.open))), color);
      const vol = Math.round(57 * c.volume / peak);
      if (p.volume && vol > 0) rect(x - 3, top + 398 - vol, 7, vol, color);
    });
    if (p.volume) {
      label(compact ? 494 : 604, top + 374, p.volumeMA ?? "VOL", muted2);
      if (compact && p.volumeStrength) label(494, top + 392, p.volumeStrength + " " + fmt3(p.volumeRatio) + "X", ink2, 1);
      for (let i = 1; i < (p.volumeLine?.length ?? 0); i++) {
        const a = p.volumeLine[i - 1], b = p.volumeLine[i];
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        const n = Math.ceil(Math.max(X(i) - X(i - 1), 57 * Math.abs(a - b) / peak));
        for (let j = 0; j <= n; j++) rect(X(i - 1) + (X(i) - X(i - 1)) * j / n, top + 398 - 57 * (a + (b - a) * j / n) / peak, 2, 2, [255, 144, 0]);
      }
    }
    if (hd) {
      const supportColor = [20, 120, 65], resistanceColor = [180, 35, 45];
      if (Number.isFinite(p.closedAt)) label(10, top + 325, ist2(p.closedAt), muted2, 1);
      label(180, top + 325, "O " + marketPrice2(end.open) + " H " + marketPrice2(end.high) + " L " + marketPrice2(end.low) + " C " + marketPrice2(end.close), ink2, 1);
      const overlays = Object.entries(p.overlays ?? {}).filter(([, o]) => o.enabled !== false && Array.isArray(o.values)).slice(0, 14);
      overlays.forEach(([name, o], i) => {
        const value = o.values.at(-1), delta = value - end.close;
        const color = /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((v) => parseInt(v, 16)) : ink2;
        const x = 10 + (i < 7 ? 0 : 355), y = top + 350 + i % 7 * 14;
        rect(x, y + 3, 9, 3, color);
        label(x + 13, y, name + " " + fmt3(value) + " \u0394 " + (delta > 0 ? "+" : "") + fmt3(delta) + " " + (delta > 0 ? "ABOVE" : delta < 0 ? "BELOW" : "EQUAL"), delta > 0 ? red2 : delta < 0 ? [0, 128, 0] : ink2, 1);
      });
      for (const [name, items, x, color] of [["SUP", p.nearestSupports ?? [], 10, supportColor], ["RES", p.nearestResistances ?? [], 365, resistanceColor]]) {
        items.slice(0, 3).forEach((item, i) => {
          const delta = item.value - end.close;
          label(x, top + 451 + i * 18, name + " " + (i + 1) + " " + item.name + " " + fmt3(item.value) + " \u0394 " + (delta > 0 ? "+" : "") + fmt3(delta), color, 1);
        });
      }
    } else {
      if (Number.isFinite(p.closedAt)) {
        label(10, top + (compact ? 410 : 407), ist2(p.closedAt), muted2, 1);
        label(250, top + 407, "O " + marketPrice2(end.open) + " H " + marketPrice2(end.high) + " L " + marketPrice2(end.low) + " C " + marketPrice2(end.close), muted2, 1);
      }
      Object.entries(p.overlays ?? {}).filter(([, o]) => o.enabled !== false && Array.isArray(o.values)).slice(0, 15).forEach(([k, o], i) => {
        const v = o.values.at(-1), color = /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((x2) => parseInt(x2, 16)) : ink2;
        const x = 10 + i % 3 * 236, y = top + 425 + Math.floor(i / 3) * 19;
        rect(x, y + 3, 10, 3, color);
        label(x + 14, y, k + " " + fmt3(v) + " " + (end.close > v ? "ABOVE" : end.close < v ? "BELOW" : "EQUAL"), v > end.close ? red2 : v < end.close ? [0, 128, 0] : ink2, 1);
      });
    }
    if (compact && !hd) {
      const ladder = [{ name: "CLOSE", value: end.close, color: end.close >= end.open ? blue2 : red2 }, ...Object.entries(p.overlays ?? {}).filter(([, o]) => o.enabled !== false && Array.isArray(o.values)).map(([name, o]) => ({ name, value: o.values.at(-1), color: /^#[0-9a-f]{6}$/i.test(o.color) ? o.color.slice(1).match(/../g).map((v) => parseInt(v, 16)) : ink2 }))].filter((o) => Number.isFinite(o.value)).sort((a, b) => b.value - a.value);
      rect(494, top + 48, 226, 300, [245, 248, 252]);
      label(500, top + 54, "PRICE / DIFF", ink2, 2);
      ladder.slice(0, 18).forEach((o, i) => {
        const large = ladder.length <= 10, size = chart.pageNumber === 1 ? 1 : large ? 2 : 1;
        const y = top + 78 + i * (large ? 25 : 14);
        if (o.name === "CLOSE") rect(498, y - 2, 218, large ? 22 : 13, [220, 235, 255]);
        rect(500, y, 8, large ? 14 : 7, o.color);
        label(512, y, o.name.replace("VWAP_STANDARD", "VWAP").replace(/^(WMA12|WMA144|EMA21|EMA50|EMA200)C$/, "$1"), ink2, size);
        const val = fmt3(o.value);
        if (chart.pageNumber === 1) {
          label(636 - val.length * 6, y, val, o.name === "CLOSE" ? o.color : o.value > end.close ? red2 : o.value < end.close ? [0, 128, 0] : ink2, 1);
          const difference = o.name === "CLOSE" ? "" : (o.value - end.close >= 0 ? "+" : "") + fmt3(o.value - end.close);
          label(714 - difference.length * 6, y, difference, o.value > end.close ? red2 : o.value < end.close ? [0, 128, 0] : ink2, 1);
        } else label(714 - val.length * 6 * size, y, val, o.name === "CLOSE" ? o.color : o.value > end.close ? red2 : o.value < end.close ? [0, 128, 0] : ink2, size);
      });
    }
    if (compact && !hd) {
      for (const i of [0, Math.floor((rows.length - 1) / 2), rows.length - 1]) {
        const ts = rows[i].ts;
        if (Number.isFinite(ts)) label(Math.min(plotWidth - 32, Math.max(10, X(i) - 15)), top + 400, formatIstTimestamp(ts).slice(11, 16), muted2, 1);
      }
      rect(0, top + 420, 720, 120, [250, 252, 254]);
      if (chart.historicalTest && index === 0) label(10, top + 532, "629 HISTORICAL TEST - NOT A LIVE SIGNAL", muted2, 1);
      if (p.levelText) label(10, top + 424, p.levelText.slice(0, 112), ink2, 1);
      if (!p.levelText) label(10, top + 424, "LATEST MA CROSSES - COMPLETED CANDLES", ink2, 1);
      const crosses = p.crosses ?? [];
      if (!crosses.length) label(10, top + 440, "NO CROSS IN AVAILABLE HISTORY", muted2, 1);
      crosses.slice(0, 8).forEach((e, i) => {
        const x = 10 + i % 2 * 355, y = top + 438 + Math.floor(i / 2) * 23;
        const color = [126, 34, 206];
        label(x, y, (e.pair.replace("dailyVwap", "VWAP") + " " + e.direction).slice(0, 48), color, 1);
        label(x + 190, y + 10, e.fresh ? "NEW" : "OLD", e.fresh ? [20, 120, 65] : muted2, 1);
        label(x, y + 10, ist2(e.closedAt), muted2, 1);
      });
    }
    if (levels.length && !hd && !compact) label(10, top + 510, "LEVELS " + levels.slice(0, 4).map(fmt3).join(" / "), muted2, 1);
  });
  const compressed = new Uint8Array(await new Response(new ReadableStream({ start(c) {
    c.enqueue(raw);
    c.close();
  } }).pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const png = join2(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk2("IHDR", join2(u322(w), u322(h), new Uint8Array([8, 2, 0, 0, 0]))), chunk2("IDAT", compressed), chunk2("IEND", new Uint8Array()));
  if (png.length > 1e7) throw Error("TELEGRAM_PHOTO_LIMIT_EXCEEDED");
  return png;
}

// src/github/backgroundSettings.mjs
function normalizeBackgroundSettings2(input = {}) {
  const mode = input.mode ?? "STOP";
  if (!["STOP", "GITHUB_ACTIVE", "CLOUD_ACTIVE"].includes(mode)) throw Error("INVALID_MODE");
  const tf = input.tf ?? "15m";
  if (!["5m", "15m"].includes(tf)) throw Error("INVALID_TF");
  return { account: "ASSTRADES", mode, tf, researchOnly: true, autoOrders: false, liveDelivery: false };
}
function backgroundSlot2(settings, provider, nowMs = Date.now()) {
  const s = normalizeBackgroundSettings2(settings);
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw Error("INVALID_TIME");
  if (s.mode === "STOP" || s.mode !== provider + "_ACTIVE") return null;
  const interval2 = s.tf === "5m" ? 3e5 : 9e5;
  return { account: s.account, tf: s.tf, slot: Math.floor(nowMs / interval2) * interval2 };
}
function normalizeNotificationSettings2(input = {}) {
  for (const k of ["automatic", "mobile", "telegram"]) if (input[k] !== void 0 && typeof input[k] !== "boolean") throw Error("INVALID_NOTIFICATION_SETTING");
  return { account: "ASSTRADES", automatic: input.automatic === true, mobile: input.mobile === true, telegram: input.telegram === true };
}
function notificationChannels2(settings, preferences, provider = "GITHUB") {
  if (!["GITHUB", "CLOUD"].includes(provider)) return { mobile: false, telegram: false };
  const p = normalizeNotificationSettings2(preferences);
  const active3 = settings?.account === "ASSTRADES" && settings.mode === provider + "_ACTIVE" && settings.autoOrders === false && settings.researchOnly === true && settings.liveDelivery === false && p.automatic;
  return { mobile: !!(active3 && p.mobile), telegram: !!(active3 && p.telegram) };
}

// src/github/backgroundStore.mjs
function backgroundStore2(db) {
  if (!db || typeof db.prepare !== "function") throw Error("DB_REQUIRED");
  return {
    async readNotifications() {
      const r = await db.prepare("SELECT automatic,mobile,telegram FROM v12_notification_settings WHERE account='ASSTRADES'").first();
      return normalizeNotificationSettings2({ automatic: r?.automatic === 1, mobile: r?.mobile === 1, telegram: r?.telegram === 1 });
    },
    async saveNotifications(input) {
      const s = normalizeNotificationSettings2(input);
      await db.prepare("INSERT INTO v12_notification_settings(account,automatic,mobile,telegram) VALUES('ASSTRADES',?,?,?) ON CONFLICT(account) DO UPDATE SET automatic=excluded.automatic,mobile=excluded.mobile,telegram=excluded.telegram").bind(+s.automatic, +s.mobile, +s.telegram).run();
      return s;
    },
    async read() {
      const r = await db.prepare("SELECT mode,tf FROM v10_background_settings WHERE account='ASSTRADES'").first();
      return normalizeBackgroundSettings2(r ?? {});
    },
    async save(input, now = Date.now()) {
      const s = normalizeBackgroundSettings2(input);
      await db.prepare("UPDATE v10_background_settings SET mode=?,tf=?,updated_at=? WHERE account='ASSTRADES'").bind(s.mode, s.tf, now).run();
      return s;
    },
    async claim(provider, now = Date.now()) {
      const s = await this.read(), slot = backgroundSlot2(s, provider, now);
      if (!slot) return false;
      const r = await db.prepare("INSERT OR IGNORE INTO v10_background_claims(account,tf,slot,provider) SELECT account,tf,?,? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?").bind(slot.slot, provider, s.mode, s.tf).run();
      return r.success === true && r.meta?.changes === 1;
    },
    async claimEvent(id, now = Date.now()) {
      if (typeof id !== "string" || !id.length || id.length > 512) throw Error("INVALID_EVENT");
      const r = await db.prepare("INSERT OR IGNORE INTO v10_background_events(account,event_id,created_at) VALUES ('ASSTRADES',?,?)").bind(id, now).run();
      return r.success === true && r.meta?.changes === 1;
    }
  };
}

// src/github/hybridDispatch.mjs
var interval = 3e5;
var repository = "asstrades-ship-it/629";
var hybridSlot = (now) => Math.floor(now / interval) * interval;
var hybridEnabled = (env) => env.HYBRID_FREE_MODE === "true";
var configured = (env) => hybridEnabled(env) && typeof env.GITHUB_DISPATCH_TOKEN === "string" && env.GITHUB_DISPATCH_TOKEN.length >= 32 && typeof env.CONTROL_TOKEN === "string" && env.CONTROL_TOKEN.length >= 32 && !!env.CONTROL_DB;
var safe = (s) => s?.account === "ASSTRADES" && s.mode === "GITHUB_ACTIVE" && s.researchOnly === true && s.autoOrders === false && s.liveDelivery === false && ["5m", "15m"].includes(s.tf);
function classifyDispatch(status) {
  if (status >= 200 && status < 300) return "ACCEPTED";
  if (status === 401) return "AUTHENTICATION_REJECTED";
  if (status === 403) return "PERMISSION_OR_POLICY_REJECTED";
  if (status === 404) return "REPOSITORY_OR_WORKFLOW_UNAVAILABLE";
  if (status === 422) return "INVALID_DISPATCH_INPUT";
  if (status === 429) return "RATE_LIMITED";
  if (status >= 500 && status < 600) return "GITHUB_UPSTREAM_ERROR";
  return "HTTP_REJECTED";
}
function publishDiagnostic(logFn, slot, manualTest, result) {
  try {
    logFn(JSON.stringify({
      event: "629_HYBRID_DISPATCH",
      slot,
      manualTest: !!manualTest,
      dispatched: result.dispatched,
      status: result.status ?? null,
      reason: result.reason,
      diagnostic: result.diagnostic,
      autoOrders: false
    }));
  } catch {
  }
  return result;
}
async function dispatchHybrid(event, env, ctx, { fetchFn = fetch, now = Date.now(), manualTest = false, logFn = (message) => console.info(message) } = {}) {
  const task = (async () => {
    if (!configured(env)) return { dispatched: false, reason: "HYBRID_NOT_CONFIGURED" };
    const store = backgroundStore2(env.CONTROL_DB);
    if (!safe(await store.read())) return { dispatched: false, reason: "INACTIVE" };
    const slot = hybridSlot(event?.scheduledTime ?? now);
    if (slot !== hybridSlot(now)) return { dispatched: false, reason: "STALE_SLOT" };
    if (!await store.claimEvent("629:hybrid:" + (manualTest ? "test-dispatch:" : "dispatch:") + slot, now)) return { dispatched: false, reason: "DUPLICATE" };
    try {
      const r = await fetchFn("https://api.github.com/repos/" + repository + "/actions/workflows/v10-background-scheduler.yml/dispatches", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8e3),
        headers: { Authorization: "Bearer " + env.GITHUB_DISPATCH_TOKEN, Accept: "application/vnd.github+json", "Content-Type": "application/json", "User-Agent": "ASSTRADES-629", "X-GitHub-Api-Version": "2022-11-28" },
        body: JSON.stringify({ ref: "main", inputs: manualTest ? { confirm_telegram_test: "true" } : { hybrid_slot: String(slot) } })
      });
      return publishDiagnostic(logFn, slot, manualTest, { dispatched: r.ok, status: r.status, reason: r.ok ? "ACCEPTED" : "DISPATCH_REJECTED", diagnostic: classifyDispatch(r.status) });
    } catch (e) {
      return publishDiagnostic(logFn, slot, manualTest, { dispatched: false, reason: "DISPATCH_NETWORK_FAILURE", diagnostic: e?.name === "TimeoutError" || e?.name === "AbortError" ? "TIMEOUT_OR_ABORT" : "NETWORK_OR_FETCH_ERROR" });
    }
  })();
  ctx?.waitUntil?.(task);
  return task;
}
async function hybridApi(request, env, { now = Date.now() } = {}) {
  const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return reply({ ok: false }, 401);
  if (!configured(env)) return reply({ ok: true, ready: false, autoOrders: false });
  const store = backgroundStore2(env.CONTROL_DB);
  const settings = await store.read();
  if (request.method === "GET") return reply({ ok: true, ready: true, settings, autoOrders: false });
  if (request.method !== "POST") return reply({ ok: false }, 405);
  let slot, testRun;
  try {
    const raw = await request.text();
    if (raw.length > 256) return reply({ ok: false }, 413);
    ({ slot, testRun } = JSON.parse(raw));
  } catch {
    return reply({ ok: false }, 400);
  }
  if (testRun !== void 0) {
    if (typeof testRun !== "string" || !/^\d{1,20}$/.test(testRun) || !safe(settings)) return reply({ ok: true, claimed: false, autoOrders: false });
    const claimed2 = await store.claimEvent("629:hybrid:manual-test:" + testRun, now);
    return reply({ ok: true, claimed: claimed2, settings, autoOrders: false });
  }
  if (!Number.isSafeInteger(slot) || slot !== hybridSlot(now) || !safe(settings)) return reply({ ok: true, claimed: false, autoOrders: false });
  const claimed = await store.claimEvent("629:hybrid:scan:" + slot, now);
  return reply({ ok: true, claimed, settings, autoOrders: false });
}

// src/core/constants.mjs
var INFRASTRUCTURE2 = Object.freeze({
  account: "ASSTRADES",
  cloudflareAccountId: "0be91e3375cc677d3efbb96d8f97d4a5",
  workerName: "629",
  d1Database: "delta-monitor-db",
  d1Id: "229b4a83-0449-4966-acb0-151f47cd6483",
  d1Binding: "DB",
  githubRepo: "asstrades-ship-it/629",
  workerUrl: "https://629.asstrades.workers.dev",
  appUrl: "https://asstrades-ship-it.github.io/629/",
  telegramHandle: "@asstradesbot",
  deltaIndiaApiBase: "https://api.india.delta.exchange",
  forbiddenAccount: "SRI MATSYA TRADES"
});
var EXECUTION_MODES2 = Object.freeze({
  CLOUD_ACTIVE: "CLOUD_ACTIVE",
  GITHUB_ACTIVE: "GITHUB_ACTIVE",
  STOP_ALL: "STOP_ALL"
});
var DELIVERY_STATES2 = Object.freeze({
  PENDING: "PENDING",
  SENDING: "SENDING",
  SENT: "SENT",
  FAILED: "FAILED",
  UNCERTAIN: "UNCERTAIN"
});
var LEGACY_ALERT_STATUSES2 = Object.freeze([
  "pending",
  "sent",
  "failed",
  "uncertain"
]);
var MARKETS2 = Object.freeze([
  "BTCUSD",
  "ETHUSD",
  "SOLUSD",
  "XRPUSD",
  "XAUTUSD",
  "SLVONUSD",
  "OILUSD"
]);
var BACKGROUND_TIMEFRAMES2 = Object.freeze(["5m", "15m", "30m", "1h"]);
var CHART_TIMEFRAMES2 = Object.freeze([
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "3h",
  "4h",
  "6h",
  "D",
  "W",
  "M"
]);
var BACKTEST_ENTRY_TIMEFRAMES2 = Object.freeze(["5m", "15m", "30m", "1h"]);
var CALENDAR_PERIODS2 = Object.freeze(["D", "W", "M", "Y"]);
var INDICATOR_COLORS2 = Object.freeze({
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
var DEFAULT_INDICATOR_TOGGLES2 = Object.freeze({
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
var STRATEGIES_262 = Object.freeze([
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
var SAFETY_LOCKS2 = Object.freeze({
  productionScanner: false,
  liveTelegram: false,
  autoOrders: false,
  executionMode: EXECUTION_MODES2.STOP_ALL,
  liveStrategyDeliveryEnabled: false,
  backtestAllStrategiesEnabled: true,
  initialCapitalInr: 1e4,
  riskPercent: 5,
  initialRiskBudgetInr: 500,
  defaultUsdInr: 85,
  allowedNetRr: Object.freeze([3, 5])
});
var DEFAULT_VOLUME_FILTER2 = Object.freeze({ enabled: false, maType: "SMA20", multiplier: 1 });
var VOLUME_MA_TYPES2 = Object.freeze(["SMA20", "EMA20"]);
var VOLUME_MULTIPLIERS2 = Object.freeze([1, 1.5, 2]);

// src/github/telegramText629.mjs
function cleanTelegramText629(message) {
  if (typeof message !== "string") return message;
  if (/^\s*(?:RESEARCH TEST|TEST\b)/i.test(message))
    return message;
  return message.replace(/^\s*Type:\s*Research only\s*$/gim, "").replace(/\s*\|\s*CLOSE (?:BUY|SELL)(?=\s*\|)/gi, "").replace(/\n{3,}/g, "\n\n").trim();
}
function splitTelegramReport629(heading, market, body, limit = 3900) {
  const prefix = heading + "\n629 " + market;
  const text = String(body ?? "");
  const capacity = limit - prefix.length - 64;
  if (capacity < 100) throw Error("INVALID_REPORT_LIMIT");
  const chunks = [];
  let rest = text;
  while (rest.length > capacity) {
    let cut = rest.lastIndexOf("\n", capacity);
    if (cut < capacity / 2) cut = capacity;
    const last = rest.charCodeAt(cut - 1);
    if (last >= 55296 && last <= 56319) cut--;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length || !chunks.length) chunks.push(rest);
  return chunks.map((chunk3, i) => {
    const label = chunks.length > 1 ? " | PART " + (i + 1) + "/" + chunks.length : "";
    return prefix + label + "\n" + chunk3;
  });
}
function singleTelegramReport629(heading, market, body, limit = 3900) {
  const prefix = heading + "\n629 " + market + "\n";
  const suffix = "\nAdditional chart detail omitted.";
  if (!Number.isSafeInteger(limit) || limit - prefix.length - suffix.length < 100) throw Error("INVALID_REPORT_LIMIT");
  const text = String(body ?? "");
  if (prefix.length + text.length <= limit) return [prefix + text];
  const capacity = limit - prefix.length - suffix.length;
  let cut = text.lastIndexOf("\n", capacity);
  if (cut < capacity / 2) cut = capacity;
  const last = text.charCodeAt(cut - 1);
  if (last >= 55296 && last <= 56319) cut--;
  return [prefix + text.slice(0, cut).trimEnd() + suffix];
}
function alertDisplayText629(value) {
  if (typeof value !== "string") return value;
  return value.replace(/\bRESEARCH TEST\b/gi, "TEST ALERT").replace(/\bAUTOMATIC RESEARCH\b/gi, "629 MARKET ALERT").replace(/\bRESEARCH ONLY\b/gi, "MARKET UPDATE \u2014 NOT AN ENTRY SIGNAL").replace(/\bRESEARCH RETEST\b/gi, "RETEST ALERT").replace(/\bRESEARCH(?=\b|_)/gi, "MARKET");
}
function targetLine629(plan) {
  const levels = targetLevels629(plan);
  return [1, 2, 3].map((n) => {
    const level = levels.find((t) => t.n === n);
    const points = level && Number.isFinite(plan?.entry) ? Math.abs(level.price - plan.entry) : null;
    return "T" + n + ": " + (level ? level.price.toFixed(2) + (points !== null ? " (+" + points.toFixed(2) + " pts)" : "") : "N/A");
  }).join(" | ");
}

// src/github/telegramClient.mjs
function telegramClient2({ botToken, chatId, fetchFn = fetch, renderChart, entryRetry = false, compactRetry = false, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  const api = "https://api.telegram.org/bot" + encodeURIComponent(String(botToken).trim()) + "/";
  async function once(method, body) {
    const multipart = body instanceof FormData;
    let response, data;
    try {
      response = await fetchFn(api + method, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout((entryRetry || compactRetry) && method === "sendPhoto" ? 25e3 : 15e3),
        ...multipart ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      });
      data = await response.json();
    } catch {
      throw Object.assign(Error("TELEGRAM_HTTP_FAILURE"), { uncertain: method !== "getMe", retry: method === "getMe", ...entryRetry || compactRetry ? { telegramDiagnostic: { method, reason: "NETWORK_OR_RESPONSE_FAILURE" } } : {} });
    }
    if (!response.ok || data?.ok !== true) {
      const code = Number(data?.error_code ?? response.status);
      const rateLimited = code === 429, serverFailure = code >= 500;
      const photoProcessing = compactRetry && method === "sendPhoto" && response.status === 400 && data?.ok === false && Number(data.error_code) === 400 && /IMAGE_PROCESS_FAILED|failed to process (?:the )?image/i.test(String(data.description ?? ""));
      throw Object.assign(Error(response.ok ? "TELEGRAM_REJECTED" : "TELEGRAM_HTTP_FAILURE"), {
        // Only an explicit 429 rejection is safe to retry. Network loss and 5xx
        // responses may follow acceptance, so quarantine the current part.
        uncertain: method !== "getMe" && (!data || data?.ok !== false || serverFailure),
        retry: rateLimited || photoProcessing || method === "getMe" && serverFailure,
        photoProcessing,
        explicitRateLimit: rateLimited && response.status === 429 && data?.ok === false && Number(data?.error_code) === 429,
        ...entryRetry || compactRetry ? { telegramDiagnostic: { method, httpStatus: response.status, apiCode: Number.isInteger(code) ? code : void 0, reason: rateLimited ? "RATE_LIMIT" : photoProcessing ? "IMAGE_PROCESSING" : serverFailure ? "SERVER_FAILURE" : "REJECTED" } } : {},
        delay: Math.max(0, Number(data?.parameters?.retry_after) || 0) * 1e3
      });
    }
    if (method !== "getMe" && data.result?.chat?.id != null) {
      const chat = data.result.chat;
      const matches = String(chatId).startsWith("@") ? ("@" + chat.username).toLowerCase() === String(chatId).toLowerCase() : String(chat.id) === String(chatId);
      if (!matches) throw Object.assign(Error("TELEGRAM_DESTINATION_MISMATCH"), { uncertain: true });
    }
    return data.result;
  }
  async function call(method, body) {
    let attempt = 0;
    for (; ; ) {
      try {
        return await once(method, body);
      } catch (error) {
        if (!(entryRetry || compactRetry) || attempt >= 1 || !error.retry || error.uncertain || method !== "getMe" && !error.explicitRateLimit && !error.photoProcessing) throw error;
        const delay = Math.max(1e3, error.delay ?? 0);
        if (!Number.isFinite(delay) || delay > 15e3) throw error;
        attempt++;
        await sleep(delay);
      }
    }
  }
  return {
    async verify() {
      if (!botToken?.trim() || !chatId) throw Object.assign(Error("NOT_CONFIGURED"), { retry: true });
      const bot = await call("getMe", {});
      if (bot?.username?.toLowerCase() !== "asstradesbot") throw Error("BOT_ISOLATION");
    },
    text: (message) => call("sendMessage", { chat_id: chatId, text: alertDisplayText629(message) }),
    async photo(frame) {
      let png;
      try {
        png = await renderChart(frame);
      } catch (error) {
        if (!compactRetry) throw error;
        try {
          png = await renderChart(frame);
        } catch {
          throw Object.assign(Error("PHOTO_RENDER_FAILED"), { telegramDiagnostic: { method: "sendPhoto", reason: "RENDER_FAILURE" } });
        }
      }
      const form = new FormData();
      form.set("chat_id", String(chatId));
      form.set("caption", alertDisplayText629(frame.caption ?? "ASSTRADES " + (frame.market ?? "BTCUSD") + " | Market candle chart").slice(0, 1024));
      form.set("photo", new Blob([png], { type: "image/png" }), "btc-chart.png");
      return call("sendPhoto", form);
    }
  };
}
function confirmed2(msg, photo = false) {
  return Number.isSafeInteger(msg?.message_id) && msg.message_id > 0 && (!photo || msg.photo?.some((p) => p.file_id && p.width > 0 && p.height > 0));
}

// src/engine/studies.mjs
var extraLines2 = {
  AVWAP15M: ["avwap15m", "#FFD700"],
  AVWAP1H: ["avwap1h", "#FFA500"],
  AVWAP4H: ["avwap4h", "#800080"]
};
function studyLines2(bundle) {
  return Object.fromEntries(Object.entries(extraLines2).map(([k, [field, color]]) => [k, { values: bundle[field], color, style: "solid" }]));
}
function advanceRetests2(states, bar, b, i) {
  for (const line of ["wma12", "ema21"]) {
    const level = b[line][i];
    if (Number.isFinite(level)) states[line] = stepRetestState2(states[line], bar, level, states[line]?.direction || (bar.close > level ? "LONG" : "SHORT"));
  }
}
function confirmedRetest2(id, states) {
  const lines = id === "S05" ? ["wma12"] : id === "S06" ? ["ema21"] : id === "S24" ? ["wma12", "ema21"] : [];
  return lines.map((k) => states[k]).find((r) => r?.confirmed);
}
function consensus2(signals) {
  const active3 = signals.filter((s) => s.action === "BUY" || s.action === "SELL");
  const sides = new Set(active3.map((s) => s.action));
  return { action: sides.size === 1 ? active3[0].action : "WAIT", reason: sides.size > 1 ? "CONFLICT" : active3.map((s) => s.reason).join(" / ") || "NO_SIGNAL" };
}
function quietTime2(settings, ms) {
  if (!settings?.night) return false;
  const time = formatIstTimestamp(ms).slice(11, 16);
  const { nightStart: a, nightEnd: b } = settings;
  return a < b ? time >= a && time < b : time >= a || time < b;
}
var day2 = 864e5;
function complete2(rows, from, to, span) {
  const bars = (rows ?? []).filter((c) => c.ts >= from && c.ts < to);
  if (!bars.length || bars.length * span !== to - from || bars.some((bar, i) => bar.ts !== from + i * span)) return null;
  const high = Math.max(...bars.map((c) => c.high)), low = Math.min(...bars.map((c) => c.low));
  return { open: bars[0].open, high, low, close: bars.at(-1).close, mid: (high + low) / 2 };
}
function sessionStudies2(histories, now) {
  const cpr = {};
  let previous;
  for (const period of ["D", "W", "M", "Y"]) {
    const { startMs, endMs } = getCalendarPeriodRange(period, now, -1);
    const bar = complete2(histories["1d"], startMs, endMs, day2);
    if (period === "D") previous = bar;
    if (!bar) {
      cpr[period] = null;
      continue;
    }
    const pivot = (bar.high + bar.low + bar.close) / 3, other = 2 * pivot - bar.mid;
    cpr[period] = { bottom: Math.min(bar.mid, other), pivot, top: Math.max(bar.mid, other) };
  }
  const boundary = Math.floor(now / 144e5) * 144e5;
  const four = complete2(histories["4h"], boundary - 144e5, boundary, 144e5);
  const start = getCalendarPeriodRange("D", now).startMs;
  const orb = now >= start + 36e5 ? complete2(histories["1h"], start, start + 36e5, 36e5) : null;
  const fib = previous ? Object.fromEntries([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((r) => [r, previous.high - r * (previous.high - previous.low)])) : null;
  return { previous, four, orb, cpr, fib };
}
var levelImages2 = ["CPR D", "CPR W", "CPR M", "CPR Y", "FIBONACCI", "ORB", "PRIOR DAY", "4H OHLC", "SUPPORT RANGE"];

// src/github/maRetest629.mjs
function maRetests629(rows, overlays, indicators, i, span, nowMs) {
  const prior = rows[i - 1], candle = rows[i];
  if (!prior || !candle || candle.ts - prior.ts !== span || candle.ts + span > nowMs) return [];
  const result = [];
  for (const name of new Set(indicators)) {
    const values = overlays[name]?.values;
    const previous = values?.[i - 1], value = values?.[i];
    if (![previous, value, prior.close, candle.low, candle.high, candle.close].every(Number.isFinite)) continue;
    const epsilon = Number.EPSILON * 64 * Math.max(1, Math.abs(previous), Math.abs(value), Math.abs(prior.close), Math.abs(candle.close));
    const unchanged = ["open", "high", "low", "close"].every((k) => Number.isFinite(prior[k]) && Number.isFinite(candle[k]) && Math.abs(prior[k] - candle[k]) <= epsilon);
    if (unchanged) continue;
    const long = prior.close - previous > epsilon && candle.low <= value + epsilon && candle.close - value > epsilon;
    const short = previous - prior.close > epsilon && candle.high >= value - epsilon && value - candle.close > epsilon;
    if (long || short) result.push({ indicator: name, value, side: long ? "BUY" : "SELL", close: candle.ts + span, price: candle.close });
  }
  return result;
}
function freshMaRetests629(rows, overlays, indicators, i, span, nowMs) {
  return maRetests629(rows, overlays, indicators, i, span, nowMs).filter((r) => {
    const values = overlays[r.indicator].values;
    for (let j = i - 1; j >= 1; j--) {
      const c = rows[j], v = values[j];
      if (rows[j + 1].ts - c.ts !== span || ![c.low, c.high, c.close, v].every(Number.isFinite)) break;
      const eps = Number.EPSILON * 64 * Math.max(1, Math.abs(v), Math.abs(c.close));
      if (r.side === "BUY" ? c.low > v + eps || c.close <= v + eps : c.high < v - eps || c.close >= v - eps) break;
      if (maRetests629(rows, overlays, [r.indicator], j, span, nowMs).some((x) => x.side === r.side)) return false;
    }
    return true;
  });
}

// src/github/volumeStrength.mjs
function volumeStrength2(candles, { tf, nowMs = Date.now(), volumeMA = "SMA20" } = {}) {
  const duration = { "1m": 6e4, "3m": 18e4, "6h": 216e5, "1d": 864e5, "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5, "2h": 72e5, "4h": 144e5 }[tf];
  if (!duration || !Array.isArray(candles)) return { status: "WAIT_DATA" };
  const closed = candles.filter((c) => Number.isFinite(c.ts) && c.ts + duration <= nowMs).slice(-21);
  if (closed.length !== 21 || closed.some((c, i) => !Number.isFinite(c.volume) || c.volume < 0 || i > 0 && c.ts - closed[i - 1].ts !== duration)) return { status: "WAIT_DATA" };
  const avg = closed.slice(0, 20).reduce((s, c) => s + c.volume, 0) / 20;
  if (volumeMA !== "SMA20" && volumeMA !== "EMA20") return { status: "WAIT_DATA" };
  let baseline = avg;
  if (volumeMA === "EMA20") {
    const history = candles.filter((c) => Number.isFinite(c.ts) && c.ts + duration <= nowMs).slice(0, -1);
    if (history.length < 20 || history.some((c, i) => !Number.isFinite(c.volume) || c.volume < 0 || i > 0 && c.ts - history[i - 1].ts !== duration)) return { status: "WAIT_DATA" };
    baseline = history.slice(0, 20).reduce((s, c) => s + c.volume, 0) / 20;
    for (const c of history.slice(20)) baseline += (c.volume - baseline) * 2 / 21;
  }
  if (baseline <= 0) return { status: "WAIT_DATA" };
  const ratio = closed[20].volume / baseline;
  return { status: "OK", tf, candleTs: closed[20].ts, ratio, averageVolume: baseline, volumeMA, strength: ratio < 0.8 ? "WEAK" : ratio < 1.2 ? "NORMAL" : ratio < 1.5 ? "STRONG" : "VERY_STRONG", informationalOnly: true };
}

// src/github/eventReports629.mjs
function primaryCandle629(decision, frame) {
  const action = decision?.action;
  if (!["BUY", "SELL", "SL", "TARGET", "EXIT"].includes(action)) return null;
  const plan = decision.completedPlan ?? decision.plan;
  const close = decision.closed ?? plan?.closed;
  const tf = plan?.frame ?? frame;
  return RESOLUTION_MS[tf] && Number.isSafeInteger(close) ? { frame: tf, close } : null;
}
function eventReports629({
  market,
  events,
  charts = [],
  settings,
  nowMs,
  primary = null
}) {
  const groups2 = /* @__PURE__ */ new Map();
  for (const event of approved629Events(events, nowMs)) {
    const span = RESOLUTION_MS[event.frame];
    const fastAlignment = ["1m", "3m"].includes(event.frame) && /^EMA200 ALIGNMENT (LONG|SHORT)\b/i.test(event.message);
    if (event.close !== Math.floor(nowMs / span) * span && !(fastAlignment && nowMs - event.close <= 3e5)) continue;
    if (primary?.frame === event.frame && primary.close === event.close) continue;
    const key = [event.frame, event.close - RESOLUTION_MS[event.frame], "EVENTS"].join(":");
    if (!groups2.has(key)) groups2.set(key, []);
    groups2.get(key).push(event);
  }
  const reports = [];
  for (const [eventKey, items] of groups2) {
    const e = items[0];
    const actions = [...new Set(items.map((x) => x.action))];
    const heading = "629 " + market + " | " + e.frame.toUpperCase() + " | " + actions.map((a) => a.replaceAll("_", " ")).join(" + ");
    const tradeFrame = settings.signalTf;
    const higher = RESOLUTION_MS[e.frame] > RESOLUTION_MS[tradeFrame];
    const directions = new Set(items.map((x) => {
      if (x.action === "MA_CROSSOVER") return "LONG";
      if (x.action === "MA_CROSSUNDER") return "SHORT";
      const entry = x.message.match(/^RETEST_(BUY|SELL)\b/i)?.[1]?.toUpperCase();
      if (entry) return entry === "BUY" ? "LONG" : "SHORT";
      return x.message.match(/RETEST CONFIRMED (LONG|SHORT)\b/i)?.[1]?.toUpperCase();
    }).filter(Boolean));
    const guidance = higher && directions.size ? [
      directions.size === 1 ? `HIGHER TF ${[...directions][0]} \u2014 WAIT FOR ${tradeFrame} ${directions.has("LONG") ? "BULLISH" : "BEARISH"} BREAKOUT CONFIRMATION` : `HIGHER TF MIXED \u2014 WAIT FOR ${tradeFrame} CONFIRMATION`,
      "Direction only \u2014 not a trade entry"
    ] : [];
    const detail = [
      heading,
      "Candle close: " + formatIstTimestamp(e.close),
      ...items.map((x) => x.message),
      ...guidance,
      "Auto orders OFF"
    ].join("\n");
    const photos = charts.filter(
      (c) => c.market === market && settings[{
        1: "charts",
        2: "hdChart",
        3: "darkChart"
      }[c.pageNumber]] === true
    ).map((c) => ({
      ...c,
      caption: (heading + "\n" + formatIstTimestamp(e.close) + "\n" + (settings.telegramText !== true ? items.map((x) => x.message).join("\n") + "\n" : "") + c.caption).slice(0, 1e3)
    }));
    const rawMessages = settings.telegramText === true ? ["AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL\n" + detail] : [];
    const messages = rawMessages.flatMap((message) => {
      const newline = message.indexOf("\n");
      return singleTelegramReport629(
        message.slice(0, newline),
        market,
        message.slice(newline + 1)
      );
    });
    if (!messages.length && !photos.length) continue;
    reports.push({
      action: actions.length === 1 ? actions[0] : "EVENTS",
      actions,
      frame: e.frame,
      eventClose: e.close,
      eventKey,
      messages,
      charts: photos,
      silent: false,
      fallback: ""
    });
  }
  return reports;
}

// src/github/wait09.mjs
function anchorWait092(five, end, minutes) {
  const step = 3e5, start = Math.floor((end - 1) / (minutes * 6e4)) * minutes * 6e4;
  const last = Math.floor(end / step) * step;
  if (last <= start) return "MISSING COMPLETED 5m CANDLE";
  if (!five?.length || five[0].ts > start) return "INSUFFICIENT CANDLE HISTORY";
  let next = start, volume = 0;
  for (const c of five) {
    if (c.ts < start) continue;
    if (c.ts >= last) break;
    if (c.ts !== next) return "MISSING COMPLETED 5m CANDLE";
    next += step;
    volume += c.volume;
  }
  if (next !== last) return "MISSING COMPLETED 5m CANDLE";
  return volume > 0 ? null : minutes === 1440 ? "ZERO-VOLUME VWAP" : "ZERO-VOLUME AVWAP " + minutes + "m";
}
function historyWait092(rows, span, end) {
  if (!rows?.length) return "INSUFFICIENT CANDLE HISTORY";
  if (rows.at(-1).ts < end - span) return "STALE API RESPONSE";
  if (rows.at(-1).ts !== end - span || rows.some((r, i) => r.ts % span || i && r.ts !== rows[i - 1].ts + span)) return "MISSING COMPLETED CANDLE";
  if (rows.length < 200) return "INSUFFICIENT INDICATOR WARM-UP (" + rows.length + "/200)";
  return null;
}

// src/engine/volumeFilter.mjs
function normalizeVolumeFilter2(cfg = {}) {
  const { enabled, maType, multiplier } = { ...DEFAULT_VOLUME_FILTER2, ...cfg };
  if (typeof enabled !== "boolean" || !VOLUME_MA_TYPES2.includes(maType) || !VOLUME_MULTIPLIERS2.includes(multiplier)) throw Error("INVALID_VOLUME_SETTINGS");
  return { enabled, maType, multiplier };
}
function evaluateVolumeFilter2({ volume, volSma20, volEma20, ...cfg }) {
  const { enabled, maType, multiplier } = normalizeVolumeFilter2(cfg);
  const baseline = maType === "SMA20" ? volSma20 : volEma20;
  const valid = Number.isFinite(volume) && volume >= 0 && Number.isFinite(baseline) && baseline > 0;
  const pass = !enabled || valid && volume >= baseline * multiplier;
  return { pass, passed: pass, state: !enabled ? "DISABLED" : !valid ? "WAIT_DATA" : pass ? "PASS" : "LOW_VOLUME", baseline: valid ? baseline : null };
}

// src/engine/commonVwap.mjs
var fiveMinutes2 = 3e5;
var anchors2 = { VWAP_STANDARD: getDailySessionStartMs, AVWAP15M: getAvwap15mAnchorMs, AVWAP30M: (t) => Math.floor(t / 18e5) * 18e5, AVWAP1H: getAvwap1hAnchorMs, AVWAP4H: getAvwap4hAnchorMs };
function commonVwap2(rows, nowMs) {
  const states = {}, out = /* @__PURE__ */ new Map();
  for (const c of [...rows].sort((a, b) => a.ts - b.ts)) {
    if (!Number.isFinite(c.ts) || c.ts % fiveMinutes2 || c.ts + fiveMinutes2 > nowMs) continue;
    const values = {};
    for (const [key, anchorFn] of Object.entries(anchors2)) {
      const anchor = anchorFn(c.ts);
      let s = states[key];
      if (!s || s.anchor !== anchor) s = states[key] = { anchor, next: anchor, pv: 0, vol: 0, valid: true };
      if (c.ts !== s.next || ![c.high, c.low, c.close, c.volume].every(Number.isFinite) || c.volume < 0) s.valid = false;
      s.next = c.ts + fiveMinutes2;
      s.pv += c.close * c.volume;
      s.vol += c.volume;
      values[key] = s.valid && s.vol > 0 ? s.pv / s.vol : null;
    }
    out.set(c.ts + fiveMinutes2, values);
  }
  return out;
}
function projectCommonVwap2(reference, rows, span, nowMs = Infinity) {
  return Object.fromEntries(Object.entries(anchors2).map(([key, anchor]) => [key, rows.map((c) => {
    const end = c.ts + span, closed = Math.floor(end / fiveMinutes2) * fiveMinutes2;
    if (end > nowMs || anchor(closed - fiveMinutes2) !== anchor(end - 1)) return null;
    return reference.get(closed)?.[key] ?? null;
  })]));
}
function applyCommonVwap2(bundle, reference, rows, span, nowMs) {
  const series = projectCommonVwap2(reference, rows, span, nowMs);
  for (const [key, values] of Object.entries(series)) {
    bundle[key === "VWAP_STANDARD" ? "dailyVwap" : key.toLowerCase()] = values;
  }
  return bundle;
}

// src/engine/strategies26.mjs
function evaluateStrategySignal2(strategyId, ctx) {
  const id = String(strategyId).toUpperCase();
  if (!STRATEGIES_262.some((s) => s.id === id)) throw new Error(`UNKNOWN_STRATEGY_ID:${strategyId}`);
  const { i, candles, wma12, wma144, ema21, ema50, ema200, dailyVwap, avwap15m, avwap1h, avwap4h, orb, retestState } = ctx;
  if (i < 1) return { action: "WAIT", reason: "INSUFFICIENT_HISTORY" };
  const curr = candles[i], prev = candles[i - 1];
  const close = curr.close, prevClose = prev.close;
  const w12 = wma12[i], w12Prev = wma12[i - 1];
  const e21 = ema21[i], e21Prev = ema21[i - 1];
  const w144 = wma144[i], w144Prev = wma144[i - 1];
  const e50 = ema50[i], e50Prev = ema50[i - 1];
  const e200 = ema200[i], e200Prev = ema200[i - 1];
  const dv = dailyVwap[i], dvPrev = dailyVwap[i - 1];
  const a15 = avwap15m[i], a15Prev = avwap15m[i - 1];
  const a1h = avwap1h[i], a1hPrev = avwap1h[i - 1];
  const a4h = avwap4h[i], a4hPrev = avwap4h[i - 1];
  const crossUp = (aP, bP, aC, bC) => [aP, bP, aC, bC].every(Number.isFinite) && aP <= bP && aC > bC;
  const crossDown = (aP, bP, aC, bC) => [aP, bP, aC, bC].every(Number.isFinite) && aP >= bP && aC < bC;
  const anchor = { S11: 864e5, S12: 9e5, S13: 36e5, S14: 144e5, S15: 9e5, S16: 9e5, S17: 36e5 }[id];
  if (anchor && Math.floor(prev.ts / anchor) !== Math.floor(curr.ts / anchor)) return { action: "WAIT", reason: "ANCHOR_RESET" };
  switch (id) {
    case "S01":
      return crossUp(prevClose, w12Prev, close, w12) ? { action: "BUY", reason: "CLOSE_CROSSED_ABOVE_WMA12" } : crossDown(prevClose, w12Prev, close, w12) ? { action: "SELL", reason: "CLOSE_CROSSED_BELOW_WMA12" } : { action: "WAIT", reason: "NO_WMA12_CLOSE_CROSS" };
    case "S02":
      return crossUp(prevClose, e21Prev, close, e21) ? { action: "BUY", reason: "CLOSE_CROSSED_ABOVE_EMA21" } : crossDown(prevClose, e21Prev, close, e21) ? { action: "SELL", reason: "CLOSE_CROSSED_BELOW_EMA21" } : { action: "WAIT", reason: "NO_EMA21_CLOSE_CROSS" };
    case "S03":
      return !Number.isFinite(w12) ? { action: "WAIT", reason: "UNAVAILABLE_WMA12" } : curr.low <= w12 && close > w12 ? { action: "BUY", reason: "WMA12_SUPPORT_BOUNCE" } : curr.high >= w12 && close < w12 ? { action: "SELL", reason: "WMA12_RESISTANCE_REJECTION" } : { action: "WAIT", reason: "NO_WMA12_SR_TEST" };
    case "S04":
      return !Number.isFinite(e21) ? { action: "WAIT", reason: "UNAVAILABLE_EMA21" } : curr.low <= e21 && close > e21 ? { action: "BUY", reason: "EMA21_SUPPORT_BOUNCE" } : curr.high >= e21 && close < e21 ? { action: "SELL", reason: "EMA21_RESISTANCE_REJECTION" } : { action: "WAIT", reason: "NO_EMA21_SR_TEST" };
    case "S05":
      return retestState?.confirmed && retestState.direction === "LONG" ? { action: "BUY", reason: "WMA12_RETEST_OK_LONG" } : retestState?.confirmed && retestState.direction === "SHORT" ? { action: "SELL", reason: "WMA12_RETEST_OK_SHORT" } : { action: "WAIT", reason: retestState?.phase || "WAIT_WMA12_RETEST" };
    case "S06":
      return retestState?.confirmed && retestState.direction === "LONG" ? { action: "BUY", reason: "EMA21_RETEST_OK_LONG" } : retestState?.confirmed && retestState.direction === "SHORT" ? { action: "SELL", reason: "EMA21_RETEST_OK_SHORT" } : { action: "WAIT", reason: retestState?.phase || "WAIT_EMA21_RETEST" };
    case "S07": {
      const z = evaluateMaZone2(close, w12, e21);
      return z.state === "STRONG BULLISH" ? { action: "BUY", reason: "MA_ZONE_STRONG_BULLISH" } : z.state === "STRONG BEARISH" ? { action: "SELL", reason: "MA_ZONE_STRONG_BEARISH" } : { action: "WAIT", reason: z.state };
    }
    case "S08": {
      const zp = evaluateMaZone2(prevClose, w12Prev, e21Prev), zc = evaluateMaZone2(close, w12, e21);
      return zp.state !== "STRONG BULLISH" && zc.state === "STRONG BULLISH" ? { action: "BUY", reason: "MA_ZONE_BREAKOUT" } : zp.state !== "STRONG BEARISH" && zc.state === "STRONG BEARISH" ? { action: "SELL", reason: "MA_ZONE_BREAKDOWN" } : { action: "WAIT", reason: "NO_MA_ZONE_BREAK" };
    }
    case "S09": {
      const z = evaluateMaZone2(close, w12, e21);
      return z.upper !== null && curr.low <= z.upper && close > z.upper ? { action: "BUY", reason: "MA_ZONE_UPPER_RETEST" } : z.lower !== null && curr.high >= z.lower && close < z.lower ? { action: "SELL", reason: "MA_ZONE_LOWER_RETEST" } : { action: "WAIT", reason: "NO_MA_ZONE_RETEST" };
    }
    case "S10":
      return prevClose <= prev.high && close > prev.high ? { action: "BUY", reason: "CLOSE_BROKE_PREV_HIGH" } : prevClose >= prev.low && close < prev.low ? { action: "SELL", reason: "CLOSE_BROKE_PREV_LOW" } : { action: "WAIT", reason: "NO_PREV_HL_BREAK" };
    case "S11":
      return crossUp(prevClose, dvPrev, close, dv) ? { action: "BUY", reason: "CROSSED_ABOVE_DAILY_VWAP" } : crossDown(prevClose, dvPrev, close, dv) ? { action: "SELL", reason: "CROSSED_BELOW_DAILY_VWAP" } : { action: "WAIT", reason: "NO_DAILY_VWAP_CROSS" };
    case "S12":
      return crossUp(prevClose, a15Prev, close, a15) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP15M" } : crossDown(prevClose, a15Prev, close, a15) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP15M" } : { action: "WAIT", reason: "NO_AVWAP15M_CROSS" };
    case "S13":
      return crossUp(prevClose, a1hPrev, close, a1h) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP1H" } : crossDown(prevClose, a1hPrev, close, a1h) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP1H" } : { action: "WAIT", reason: "NO_AVWAP1H_CROSS" };
    case "S14":
      return crossUp(prevClose, a4hPrev, close, a4h) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP4H" } : crossDown(prevClose, a4hPrev, close, a4h) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP4H_CROSS" };
    case "S15":
      return crossUp(a15Prev, a1hPrev, a15, a1h) ? { action: "BUY", reason: "AVWAP15M_CROSSED_ABOVE_AVWAP1H" } : crossDown(a15Prev, a1hPrev, a15, a1h) ? { action: "SELL", reason: "AVWAP15M_CROSSED_BELOW_AVWAP1H" } : { action: "WAIT", reason: "NO_AVWAP15M_1H_CROSS" };
    case "S16":
      return crossUp(a15Prev, a4hPrev, a15, a4h) ? { action: "BUY", reason: "AVWAP15M_CROSSED_ABOVE_AVWAP4H" } : crossDown(a15Prev, a4hPrev, a15, a4h) ? { action: "SELL", reason: "AVWAP15M_CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP15M_4H_CROSS" };
    case "S17":
      return crossUp(a1hPrev, a4hPrev, a1h, a4h) ? { action: "BUY", reason: "AVWAP1H_CROSSED_ABOVE_AVWAP4H" } : crossDown(a1hPrev, a4hPrev, a1h, a4h) ? { action: "SELL", reason: "AVWAP1H_CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP1H_4H_CROSS" };
    case "S18": {
      const al = evaluateVwapAlignment2(close, a15, a1h, a4h);
      return al === "BULLISH" ? { action: "BUY", reason: "AVWAP_STACK_BULLISH" } : al === "BEARISH" ? { action: "SELL", reason: "AVWAP_STACK_BEARISH" } : { action: "WAIT", reason: `AVWAP_${al}` };
    }
    case "S19":
      return crossUp(w12Prev, w144Prev, w12, w144) ? { action: "BUY", reason: "WMA12_CROSSED_ABOVE_WMA144" } : crossDown(w12Prev, w144Prev, w12, w144) ? { action: "SELL", reason: "WMA12_CROSSED_BELOW_WMA144" } : { action: "WAIT", reason: "NO_WMA12_144_CROSS" };
    case "S20":
      return crossUp(e50Prev, e200Prev, e50, e200) ? { action: "BUY", reason: "EMA50_CROSSED_ABOVE_EMA200" } : crossDown(e50Prev, e200Prev, e50, e200) ? { action: "SELL", reason: "EMA50_CROSSED_BELOW_EMA200" } : { action: "WAIT", reason: "NO_EMA50_200_CROSS" };
    case "S21":
      return !orb ? { action: "WAIT", reason: "ORB_UNAVAILABLE" } : prevClose <= orb.high && close > orb.high ? { action: "BUY", reason: "ORB_HIGH_BREAKOUT" } : prevClose >= orb.low && close < orb.low ? { action: "SELL", reason: "ORB_LOW_BREAKDOWN" } : { action: "WAIT", reason: "NO_ORB_BREAKOUT" };
    case "S22":
      return !orb ? { action: "WAIT", reason: "ORB_UNAVAILABLE" } : curr.low <= orb.high && close > orb.high ? { action: "BUY", reason: "ORB_HIGH_RETEST_HOLD" } : curr.high >= orb.low && close < orb.low ? { action: "SELL", reason: "ORB_LOW_RETEST_HOLD" } : { action: "WAIT", reason: "NO_ORB_RETEST" };
    case "S23": {
      const z = evaluateMaZone2(close, w12, e21);
      return z.state === "STRONG BULLISH" && close > prev.high ? { action: "BUY", reason: "MA_ZONE_BULL_AND_PREV_HIGH" } : z.state === "STRONG BEARISH" && close < prev.low ? { action: "SELL", reason: "MA_ZONE_BEAR_AND_PREV_LOW" } : { action: "WAIT", reason: "NO_MA_ZONE_PREV_BREAK" };
    }
    case "S24": {
      const z = evaluateMaZone2(close, w12, e21);
      return z.state === "STRONG BULLISH" && retestState?.confirmed && retestState.direction === "LONG" && close > prev.high ? { action: "BUY", reason: "MA_ZONE_RETEST_PREV_HIGH" } : z.state === "STRONG BEARISH" && retestState?.confirmed && retestState.direction === "SHORT" && close < prev.low ? { action: "SELL", reason: "MA_ZONE_RETEST_PREV_LOW" } : { action: "WAIT", reason: "NO_MA_ZONE_RETEST_PREV_BREAK" };
    }
    case "S25": {
      const z = evaluateMaZone2(close, w12, e21), al = evaluateVwapAlignment2(close, a15, a1h, a4h);
      return z.state === "STRONG BULLISH" && al === "BULLISH" ? { action: "BUY", reason: "MA_ZONE_AND_AVWAP_BULLISH" } : z.state === "STRONG BEARISH" && al === "BEARISH" ? { action: "SELL", reason: "MA_ZONE_AND_AVWAP_BEARISH" } : { action: "WAIT", reason: "MA_ZONE_VWAP_MISMATCH" };
    }
    case "S26": {
      const z = evaluateMaZone2(close, w12, e21), al = evaluateVwapAlignment2(close, a15, a1h, a4h);
      return z.state === "STRONG BULLISH" && al === "BULLISH" && Number.isFinite(e200) && close > e200 ? { action: "BUY", reason: "ALL_COMBINED_BULLISH" } : z.state === "STRONG BEARISH" && al === "BEARISH" && Number.isFinite(e200) && close < e200 ? { action: "SELL", reason: "ALL_COMBINED_BEARISH" } : { action: "WAIT", reason: "ALL_COMBINED_NOT_ALIGNED" };
    }
    default:
      return { action: "WAIT", reason: "UNHANDLED" };
  }
}

// src/engine/selection.mjs
function strategyEvents2(rows, b, s, first, emit = () => {
}) {
  const retests = {};
  let final;
  const needsRetest = s.strategies.some((id) => ["S05", "S06", "S24"].includes(id));
  for (let i = needsRetest ? 0 : Math.max(0, Math.min(first, rows.length - 1)); i < rows.length; i++) {
    if (needsRetest) advanceRetests2(retests, rows[i], b, i);
    if (i < first && i !== rows.length - 1) continue;
    const volume = evaluateVolumeFilter2({
      enabled: !!s.volumeFilter,
      maType: s.volumeMA,
      multiplier: s.multiplier,
      volume: rows[i].volume,
      volSma20: b.volSma20[i - 1],
      volEma20: b.volEma20[i - 1]
    });
    const signals = s.strategies.map((id) => ({ id, ...evaluateStrategySignal2(id, { ...b, candles: rows, i, orb: b.orbByIndex[i], retestState: confirmedRetest2(id, retests) }) }));
    final = volume.pass ? consensus2(signals) : { action: "WAIT", reason: volume.state };
    if (i >= first && final.action !== "WAIT") for (const signal of signals) {
      if (signal.action === final.action) emit(i, signal.id + " " + signal.reason);
    }
  }
  return final;
}

// src/engine/backtester.mjs
function roundToTick2(price, tickSize = 0.5) {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return price;
  return Math.round(price / tickSize) * tickSize;
}
function sizeNetTrade2({ side, entry, stop, budget, capital, spec, fx, rr, fundingHours = 24 }) {
  const d = side === "LONG" ? 1 : -1, f = spec.feeRate || 0, slip = spec.slippagePct || 0, tick = spec.tickSize, unit = spec.contractSizeUsd * fx;
  const stopFill = roundToTick2(stop * (1 - d * slip), tick);
  const funding = entry * (spec.fundingRatePer8h || 0) * fundingHours / 8;
  const loss = (d * (entry - stopFill) + f * (entry + stopFill) + funding) * unit;
  if (!(loss > 0 && unit > 0 && tick > 0 && budget > 0 && capital > 0)) return null;
  const lot = spec.lotSize || 1;
  const margin = entry * unit * ((spec.marginRate || 0.05) + f);
  const qty = Math.floor(Math.min(budget / loss, capital / margin) / lot) * lot;
  if (!(qty >= lot)) return null;
  const targetFill = (rr * loss / unit + d * entry + f * entry + funding) / (d - f);
  const raw = targetFill / (1 - d * slip);
  const target = (d === 1 ? Math.ceil(raw / tick) : Math.floor(raw / tick)) * tick;
  if (!(target > 0 && d * (target - entry) > 0)) return null;
  return { qty, target, plannedRiskInr: loss * qty };
}

// src/github/reportPlan.mjs
function sizeAlertTrade2(input) {
  const { entry, stop, side, rr, spec } = input;
  const d = side === "LONG" ? 1 : -1, tick = spec.tickSize, feeRate = spec.feeRate * 1.18;
  if (!(d * (entry - stop) > 0 && stop > 0 && entry > 0 && rr > 0)) return null;
  const result = sizeNetTrade2({ ...input, spec: { ...spec, feeRate } });
  if (!result) return null;
  const net = (trigger) => {
    const fill = Math.round(trigger * (1 - d * spec.slippagePct) / tick) * tick;
    return d * (fill - entry) - feeRate * (entry + fill) - entry * spec.fundingRatePer8h * 3;
  };
  const loss = -net(stop);
  if (!(loss > 0)) return null;
  let target = result.target;
  if (net(target) < rr * loss) target = Math.round(target / tick + d) * tick;
  if (!(target > 0 && net(target) >= rr * loss)) return null;
  const cap = Math.min(spec.positionLimit ?? Infinity, (spec.notionalLimit ?? Infinity) / (entry * spec.contractSizeUsd));
  const qty = Math.min(result.qty, Math.floor(cap / spec.lotSize) * spec.lotSize);
  if (!Number.isSafeInteger(qty) || qty < (spec.minimum ?? spec.lotSize)) return null;
  return { qty, target, plannedRiskInr: loss * qty * spec.contractSizeUsd * input.fx, estimatedNetRR: net(target) / loss };
}
var legacyBtc092 = { lotSize: 1, tickSize: 0.5, contractSizeUsd: 1e-3, marginRate: 0.05, feeRate: 5e-4, slippagePct: 2e-4, fundingRatePer8h: 1e-4 };
function alertSizing2(side, entry, stop, rr, spec = legacyBtc092) {
  const long = side === "BUY";
  return sizeAlertTrade2({ side: long ? "LONG" : "SHORT", entry, stop, budget: 500, capital: 1e4, spec, fx: 85, rr });
}
function reportPlan2({ market, product, previous, rows, frame, signal, atr, rr, signalOnly = false, nowMs = Date.now() }) {
  const bar = rows?.at(-1);
  if (!bar) return { action: "WAIT", reason: "WAIT_DATA", plan: previous ?? null };
  const span = RESOLUTION_MS[frame], closed = bar.ts + span;
  if (!Number.isFinite(nowMs) || !span || closed > nowMs || rows.some((c, i) => !Number.isSafeInteger(c.ts) || c.ts % span !== 0 || i > 0 && c.ts !== rows[i - 1].ts + span))
    return { action: "WAIT", reason: "WAIT_DATA", plan: previous ?? null };
  if (previous && previous.frame !== frame)
    return { action: "WAIT", reason: "ACTIVE_TRADE_ORIGINAL_TIMEFRAME", plan: previous };
  if (previous?.frame === frame) {
    if (closed <= previous.closed) return { action: "WAIT", reason: "HOLD", plan: previous };
    const long2 = previous.side === "BUY";
    const wma12At = (i) => {
      const window = rows.slice(i - 11, i + 1);
      if (window.length !== 12 || !window.every((c) => Number.isFinite(c.close))) return NaN;
      return window.reduce((sum, c, j) => sum + c.close * (j + 1), 0) / 78;
    };
    const terminalDecision = () => {
      for (let i = 0; i < rows.length; i++) {
        const c = rows[i];
        if (c.ts < previous.closed) continue;
        const at = c.ts + span;
        if (long2 ? c.low <= previous.stop : c.high >= previous.stop)
          return { action: "SL", price: previous.stop, closed: at, completedPlan: previous };
        if (long2 ? c.high >= previous.target : c.low <= previous.target)
          return { action: "TARGET", price: previous.target, closed: at, completedPlan: previous };
        if (i < 12) continue;
        const a = wma12At(i - 1), b = wma12At(i);
        const p = rows[i - 1];
        const crossed = long2 ? p.close >= a && c.close < b : p.close <= a && c.close > b;
        if (Number.isFinite(a) && Number.isFinite(b) && crossed)
          return { action: "EXIT", reason: "WMA12_CLOSE_EXIT", price: c.close, closed: at, completedPlan: previous };
      }
      if (signal && signal.action !== "WAIT" && signal.action !== previous.side) return { action: "EXIT", price: bar.close, closed, completedPlan: previous };
      return null;
    };
    const terminal = terminalDecision();
    const managementEvents = [];
    let state = previous.managementState ?? "NORMAL";
    let cursor = previous.managementClosed ?? previous.closed;
    const wmaAt = (i, key2) => {
      const w = rows.slice(i - 11, i + 1);
      if (w.length !== 12 || !w.every((c) => Number.isFinite(c[key2]))) return NaN;
      return w.reduce((sum, c, j) => sum + c[key2] * (j + 1), 0) / 78;
    };
    const key = long2 ? "high" : "low";
    for (let i = 12; i < rows.length; i++) {
      const c = rows[i], at = c.ts + span;
      if (terminal && at >= terminal.closed) break;
      if (at <= cursor || c.ts < previous.closed) continue;
      const a = wmaAt(i - 1, key), b = wmaAt(i, key);
      if (!Number.isFinite(a) || !Number.isFinite(b)) break;
      const wasStrong = long2 ? rows[i - 1].close > a : rows[i - 1].close < a;
      const isStrong = long2 ? c.close > b : c.close < b;
      let event = null;
      if (isStrong && state === "EXIT_WARNING") {
        state = "STRONG";
        event = "RECOVERY";
      } else if (isStrong && !wasStrong && state !== "STRONG") {
        state = "STRONG";
        event = long2 ? "STRONG_LONG" : "STRONG_SHORT";
      } else if (!isStrong && wasStrong && state === "STRONG") {
        state = "EXIT_WARNING";
        event = "WAIT_FOR_EXIT";
      } else if (isStrong && state === "NORMAL") {
        state = "STRONG";
      }
      cursor = at;
      if (event) managementEvents.push({
        type: event,
        frame,
        closed: at,
        price: c.close,
        managementState: state
      });
    }
    if (terminal) {
      return managementEvents.length ? { ...terminal, managementEvents } : terminal;
    }
    if (cursor > (previous.managementClosed ?? previous.closed)) {
      const event = managementEvents.at(-1)?.type ?? null;
      return {
        action: "WAIT",
        reason: state === "EXIT_WARNING" ? "WAIT_FOR_EXIT" : event ?? "HOLD",
        managementEvent: event,
        managementEvents,
        plan: { ...previous, managementState: state, managementClosed: cursor }
      };
    }
    return { action: "WAIT", reason: "HOLD", plan: previous };
  }
  if (closed !== Math.floor(nowMs / span) * span) return { action: "WAIT", reason: "WAIT_DATA" };
  if (!signal || signal.action === "WAIT") return { action: "WAIT", reason: signal?.reason ?? "NO_SIGNAL" };
  if (signalOnly) {
    if (!["BUY", "SELL"].includes(signal.action)) return { action: "WAIT", reason: "NO_SIGNAL" };
    const entry2 = bar.close, long2 = signal.action === "BUY", risk = 1.5 * atr, sign = long2 ? 1 : -1;
    const stop2 = entry2 - sign * risk, target = entry2 + sign * risk * rr;
    if (!Number.isFinite(risk) || risk <= 0 || !Number.isFinite(entry2) || entry2 <= 0 || stop2 <= 0 || target <= 0)
      return { action: "WAIT", reason: "INVALID_STOP" };
    const strong = long2 ? signal.reason === "WMA12_HIGH_BREAKOUT" : signal.reason === "WMA12_LOW_BREAKDOWN";
    const entryType2 = strong ? long2 ? "STRONG_LONG" : "STRONG_SHORT" : long2 ? "LONG" : "SHORT";
    return {
      action: signal.action,
      entryType: entryType2,
      plan: {
        side: signal.action,
        entry: entry2,
        stop: stop2,
        target,
        risk,
        signalOnly: true,
        rr,
        frame,
        closed,
        market,
        reason: signal.reason,
        entryType: entryType2,
        managementState: strong ? "STRONG" : "NORMAL",
        managementClosed: closed
      }
    };
  }
  const spec = market === void 0 ? legacyBtc092 : product;
  if (market !== void 0 && (!spec?.ok || spec.market !== market)) return { action: "WAIT", reason: "INVALID_PRODUCT_DATA" };
  if (!["BUY", "SELL"].includes(signal.action)) return { action: "WAIT", reason: "NO_SIGNAL" };
  const entry = bar.close, long = signal.action === "BUY", tick = spec.tickSize;
  const stop = Number((Math.round((entry + (long ? -1 : 1) * 1.5 * atr) / tick) * tick).toPrecision(14));
  const distance = long ? entry - stop : stop - entry;
  if (!Number.isFinite(atr) || atr <= 0 || !Number.isFinite(entry) || entry <= 0 || !Number.isFinite(stop) || stop <= 0 || !Number.isFinite(distance) || distance <= 0) return { action: "WAIT", reason: "INVALID_STOP" };
  const sizing = alertSizing2(signal.action, entry, stop, rr, spec);
  if (!sizing) return { action: "WAIT", reason: "RISK_LIMIT" };
  return { action: signal.action, plan: { side: signal.action, entry, stop, target: sizing.target, rr, frame, closed, ...market ? { market, spec, qty: sizing.qty, plannedRiskInr: sizing.plannedRiskInr, estimatedNetRR: sizing.estimatedNetRR } : {} } };
}
function reportParts2({ market = "BTCUSD", strategies, decision, charts, events = [], frame, nowMs, details, delivery, page, sharedDetails = "", textEnabled = true }) {
  const { action } = decision;
  const plan = decision.completedPlan ?? decision.plan;
  const actionable = ["BUY", "SELL", "EXIT", "SL", "TARGET"].includes(action);
  if (!actionable) return { messages: [], charts: [], fallback: "", silent: true };
  const stamp = formatIstTimestamp(decision.closed ?? plan?.closed ?? nowMs);
  const side = plan?.side === "BUY" ? "\u{1F535} BUY / LONG" : plan?.side === "SELL" ? "\u{1F534} SELL / SHORT" : "";
  const label = action === "BUY" || action === "SELL" ? "FRESH " + action + " \u2022 " + side : statusEmoji629(action) + " " + action;
  const ids = strategies?.join("+") || "WMA12 HIGH/LOW";
  const names = page?.strategy ?? "";
  const title = "629 " + market + " \u2022 " + frame + " \u2022 " + label + " \u2022 " + ids + (names && names !== ids && names.length <= 160 ? " / " + names : "");
  const photos = charts.map((c) => {
    const fullCaption = String(c.caption ?? "").replace(" \u2022 Research", "");
    const heading = c.pageNumber ? fullCaption.slice(0, 880) : fullCaption.split("\n")[0].slice(0, 100);
    let caption = [title, stamp, heading].filter(Boolean).join("\n");
    const reasons = page?.reasons ?? (actionable ? [decision.reason] : []);
    const unique2 = [...new Set(reasons.filter(Boolean))];
    for (const [i, reason] of unique2.entries()) {
      const line = (i ? "\n\u2022 " : "\nWAIT \u2014 ") + reason;
      if (caption.length + line.length > 970) {
        caption += "\n+" + (unique2.length - i) + " more";
        break;
      }
      caption += line;
    }
    return { ...c, caption };
  });
  const alertHeading = ["BUY", "SELL"].includes(action) ? "SIGNAL ALERT \u2014 FRESH " + action + " \u2014 AUTO ORDERS OFF" : "TRADE MANAGEMENT ALERT \u2014 " + action + " \u2014 NOT A NEW ENTRY \u2014 AUTO ORDERS OFF";
  const lines = [alertHeading, title, "Candle close: " + stamp].filter(Boolean);
  if (decision.completedPlan) {
    lines.push(side + " \u2022 " + action + " level: " + decision.price.toFixed(2));
    lines.push("Entry candle close: " + formatIstTimestamp(plan.closed));
    lines.push("Exit candle close: " + formatIstTimestamp(decision.closed ?? nowMs));
    lines.push("Trade status: " + ({ SL: "STOP LOSS HIT", TARGET: "TARGET ACHIEVED", EXIT: "EXIT CONFIRMED" }[action] ?? action));
    if (decision.reason) lines.push("Exit reason: " + decision.reason);
    if (plan.reason) lines.push("Entry reason: " + plan.reason);
  } else lines.push("ENTRY CONFIRMED");
  if (plan) lines.push(
    "Entry: " + plan.entry.toFixed(2),
    "SL: " + plan.stop.toFixed(2),
    targetLine629(plan),
    "Target: " + plan.target.toFixed(2)
  );
  lines.push("Auto orders OFF");
  const updates = [];
  const sameCandle = [...new Map(events.filter((e) => e.frame === (plan?.frame ?? frame) && e.close === (decision.closed ?? plan?.closed)).map((e) => [e.message, e])).values()];
  const eventNotes = sameCandle.filter((e) => classify629Event(e.message)).map((e) => e.message);
  for (const event of sameCandle.sort((a, b) => a.close - b.close)) {
    const target = classify629Event(event.message) || /BREAK|BROKE|RETEST|TARGET|EXIT|\bSL\b/.test(event.message) ? lines : updates;
    target.push(event.frame + " " + formatIstTimestamp(event.close) + " " + event.message);
  }
  const context = updates.join("\n");
  const fullBody = [
    ...lines.slice(1),
    ...!decision.completedPlan && (plan?.reason || decision.reason) ? ["Signal reason: " + (plan?.reason ?? decision.reason)] : [],
    context
  ].filter(Boolean).join("\n");
  const eventClose = decision.closed ?? plan?.closed;
  const eventKey = Number.isSafeInteger(eventClose) ? [frame, eventClose - RESOLUTION_MS[frame], ...decision.completedPlan ? [action] : []].join(":") : void 0;
  return { eventKey, messages: textEnabled ? singleTelegramReport629(alertHeading, market, fullBody) : [], charts: charts.map((c, i) => ({
    ...c,
    caption: [title, "Event close: " + stamp, "Chart: scan context (not event-time snapshot)", ...!textEnabled ? eventNotes : [], c.caption].filter(Boolean).join("\n").slice(0, 1e3)
  })), fallback: "", silent: !textEnabled && !charts.length };
}

// src/engine/mtfCrossovers.mjs
var MA_PAIRS2 = [["wma12", "wma144"], ["wma12", "ema21"], ["wma12", "ema50"], ["wma12", "ema200"], ["wma12", "dailyVwap"], ["ema21", "ema50"], ["ema21", "ema200"], ["ema50", "ema200"]];
function crossoversAt2(market, tf, rows, b, i) {
  if (i < 200) return [];
  const c = rows[i], p = rows[i - 1];
  return MA_PAIRS2.flatMap(([a, z]) => {
    if (z === "dailyVwap" && Math.floor(c.ts / 864e5) !== Math.floor(p.ts / 864e5)) return [];
    const x = b[a][i - 1], y = b[z][i - 1], u = b[a][i], w = b[z][i];
    if (![x, y, u, w].every(Number.isFinite)) return [];
    const direction = x <= y && u > w ? "ABOVE" : x >= y && u < w ? "BELOW" : null;
    return direction ? [{ id: [market, tf, c.ts, a, z, direction].join(":"), market, tf, ts: c.ts, price: c.close, pair: [a, z], values: [u, w], direction, entryAuthorized: false }] : [];
  });
}
function latestMaCrosses2(rows, b, span) {
  const latest = [];
  for (const [a, z] of MA_PAIRS2) {
    const left = b[a], right = b[z];
    for (let i = rows.length - 1; i >= 200; i--) {
      const x = left[i - 1], y = right[i - 1], u = left[i], w = right[i];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(u) || !Number.isFinite(w)) continue;
      const direction = x <= y && u > w ? "ABOVE" : x >= y && u < w ? "BELOW" : null;
      if (!direction) continue;
      if (z === "dailyVwap" && Math.floor(rows[i].ts / 864e5) !== Math.floor(rows[i - 1].ts / 864e5)) continue;
      latest.push({ pair: a + "/" + z, direction, closedAt: rows[i].ts + span, fresh: i === rows.length - 1 });
      break;
    }
  }
  return latest.sort((a, b2) => b2.closedAt - a.closedAt);
}

// src/engine/hlc.mjs
function historyBarsForVwap(span, end, minimum = 500) {
  if (!span || DAY_MS % span !== 0) return minimum;
  const firstVisible = end - 60 * span;
  return Math.max(minimum, (end - getDailySessionStartMs(firstVisible)) / span);
}
function completedCloseVwap(candles, rows, span) {
  const byOpen = /* @__PURE__ */ new Map();
  let day3 = null, next = 0, pv = 0, volume = 0, complete3 = false;
  for (const c of rows) {
    const session = getDailySessionStartMs(c.ts);
    if (session !== day3) {
      day3 = session;
      next = session;
      pv = 0;
      volume = 0;
      complete3 = true;
    }
    complete3 &&= c.ts === next && Number.isFinite(c.close) && Number.isFinite(c.volume) && c.volume >= 0;
    next = c.ts + span;
    if (!complete3) continue;
    pv += c.close * c.volume;
    volume += c.volume;
    if (volume > 0) byOpen.set(c.ts, pv / volume);
  }
  return candles.map((c) => byOpen.get(c.ts) ?? null);
}
function hlcOverlays2(candles, b = computeIndicatorBundle2(candles), { span, sessionRows = candles } = {}) {
  const out = {};
  for (const [name, fn, n, key, color] of [["WMA12", calcWma2, 12, "wma12", "#000000"], ["WMA144", calcWma2, 144, "wma144", "#00FFFF"], ["EMA21", calcEma2, 21, "ema21", "#00FF00"], ["EMA50", calcEma2, 50, "ema50", "#008000"], ["EMA200", calcEma2, 200, "ema200", "#FF00FF"]]) {
    for (const [suffix, source, style] of [["H", "high", "solid"], ["C", "close", "solid"], ["L", "low", "solid"]]) out[name + suffix] = { values: suffix === "C" && b[key] ? b[key] : fn(candles.map((c) => c[source]), n), color, style };
  }
  for (const [suffix, source, style] of [["H", "high", "solid"], ["C", "close", "solid"], ["L", "low", "solid"]]) {
    let day3 = null, pv = 0, v = 0;
    const values = candles.map((c) => {
      const d = getDailySessionStartMs(c.ts);
      if (d !== day3) {
        day3 = d;
        pv = 0;
        v = 0;
      }
      pv += c[source] * c.volume;
      v += c.volume;
      return v > 0 ? pv / v : null;
    });
    out["VWAP" + suffix] = { values, color: "#6A6AFF", style };
  }
  out.VWAP_STANDARD = { values: b.dailyVwap, color: "#6A6AFF", style: "solid" };
  if (span > 0 && DAY_MS % span === 0) out.VWAPC.values = completedCloseVwap(candles, sessionRows, span);
  return out;
}
function overlayPreferences2(overlays, saved = {}) {
  return Object.fromEntries(Object.entries(overlays).map(([key, v]) => {
    const p = saved[key] ?? {};
    return [key, { ...v, enabled: typeof p.enabled === "boolean" ? p.enabled : /^(WMA12[HCL]|EMA21C|EMA50[HCL]|WMA144[HCL]|EMA200[HCL]|VWAPC)$/.test(key), width: Number.isInteger(p.width) && p.width >= 1 && p.width <= 5 ? p.width : 2, style: ["solid", "dashed", "dotted"].includes(p.style) ? p.style : v.style }];
  }));
}

// src/engine/waitRange.mjs
function waitRange2({ status, candles, ma, tf }) {
  if (!["CHOPPY", "MIXED"].includes(status) || !candles?.length) return null;
  const c = candles.at(-1), values = Object.values(ma ?? {}).filter((x) => Number.isFinite(x) && x > 0);
  const recent = candles.slice(-12);
  if (status === "MIXED" && values.length < 2 || status === "CHOPPY" && recent.length < 12) return null;
  const high = status === "MIXED" ? Math.max(...values) : Math.max(...recent.map((x) => x.high));
  const low = status === "MIXED" ? Math.min(...values) : Math.min(...recent.map((x) => x.low));
  if (![high, low, c.close].every(Number.isFinite) || high <= low || low <= 0 || c.close <= 0) return null;
  return { tf, ts: c.ts, lastTs: c.ts, status, phase: "WAIT", high, low, price: c.close, width: high - low, widthPct: 100 * (high - low) / c.close, reason: status === "MIXED" ? "MA cluster disagreement" : "ADX choppy; last 12 completed candles", ma: { ...ma } };
}
function stepWaitRange2(saved, c) {
  if (!saved || !c || c.ts <= saved.lastTs || !["WAIT", "BREAKOUT", "BREAKDOWN"].includes(saved.phase)) return { state: saved, event: null };
  const s = { ...saved, lastTs: c.ts, price: c.close };
  let phase = s.phase;
  if (phase === "WAIT") phase = c.close > s.high ? "BREAKOUT" : c.close < s.low ? "BREAKDOWN" : "WAIT";
  else if (phase === "BREAKOUT") phase = c.close <= s.high ? "FAILED_BREAKOUT" : c.low <= s.high ? "RETEST_BUY" : phase;
  else if (phase === "BREAKDOWN") phase = c.close >= s.low ? "FAILED_BREAKDOWN" : c.high >= s.low ? "RETEST_SELL" : phase;
  s.phase = phase;
  return { state: s, event: phase === saved.phase ? null : { id: [s.tf, s.ts, c.ts, phase].join(":"), phase, price: c.close, high: s.high, low: s.low, entryAuthorized: false } };
}
function formatWaitRange2(r) {
  if (!r) return "WAIT RANGE: unavailable";
  const f = (x) => x.toFixed(2);
  return [r.tf + " " + r.status + " | " + r.reason, "Range H " + f(r.high) + " / L " + f(r.low) + " | Width " + f(r.width) + " (" + f(r.widthPct) + "%)", "Close above " + f(r.high) + " \u2192 BUY watch + retest", "Close below " + f(r.low) + " \u2192 SELL watch + retest", "Inside range \u2192 WAIT"].join("\n");
}

// src/engine/smartMaTargets.mjs
function collectMaLevels2(histories, nowMs = Date.now(), cached) {
  const levels = [], missing = [];
  for (const tf of STATUS_TFS2) {
    const span = RESOLUTION_MS[tf], v = validateCandles(histories[tf], { timeframe: tf, nowMs });
    if (!v.ok || v.candles.length < 200 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) {
      missing.push(tf);
      continue;
    }
    for (const [indicator, o] of Object.entries(cached ? cached(tf) : hlcOverlays2(v.candles))) {
      const price = o.values.at(-1);
      if (Number.isFinite(price) && price > 0) levels.push({ tf, indicator, price, ts: v.candles.at(-1).ts });
    }
  }
  return { levels, missing };
}
function independentEntries2(candles, tf, nowMs = Date.now(), cached) {
  const span = RESOLUTION_MS[tf], v = validateCandles(candles, { timeframe: tf, nowMs });
  if (!span || !v.ok || v.candles.length < 201 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) return [];
  const o = cached ?? hlcOverlays2(v.candles), c = v.candles.at(-1), p = v.candles.at(-2);
  return ["WMA12C", "EMA21C"].flatMap((strategy) => {
    const a = o[strategy].values.at(-2), b = o[strategy].values.at(-1);
    if (![a, b].every(Number.isFinite)) return [];
    const side = p.close <= a && c.close > b ? "BUY" : p.close >= a && c.close < b ? "SELL" : null;
    return side ? [{ strategy, side, tf, ts: c.ts, entry: c.close, indicatorPrice: b }] : [];
  });
}
function masterTrend2(histories, nowMs = Date.now(), frames = STATUS_TFS2, aggregate = true, bundles) {
  const out = {};
  const aggregate3m = () => {
    const base = (histories?.["1m"] ?? []).filter((c) => c.ts + 6e4 <= nowMs).sort((a, b) => a.ts - b.ts);
    const out2 = [], span = 18e4, group = [];
    for (const c of base) {
      if (!group.length && c.ts % span !== 0) continue;
      if (group.length && c.ts !== group.at(-1).ts + 6e4) group.length = 0;
      if (!group.length && c.ts % span === 0) {
      } else if (!group.length) continue;
      group.push(c);
      if (group.length === 3) {
        out2.push({ ts: group[0].ts, open: group[0].open, high: Math.max(...group.map((x) => x.high)), low: Math.min(...group.map((x) => x.low)), close: c.close, volume: group.reduce((s, x) => s + x.volume, 0) });
        group.length = 0;
      }
    }
    return out2;
  };
  for (const tf of frames) {
    const span = RESOLUTION_MS[tf];
    let source = histories?.[tf]?.filter((c) => c.ts + span <= nowMs);
    if (aggregate && tf === "3m") {
      const direct = validateCandles(source, { timeframe: tf, nowMs });
      if (!direct.ok || direct.candles.length < 201) source = aggregate3m();
    }
    const v = validateCandles(source, { timeframe: tf, nowMs });
    if (!v.ok || v.candles.length < 201 || v.candles.at(-1).ts !== Math.floor(nowMs / span) * span - span) {
      out[tf] = { status: "PENDING", reason: "WAIT_DATA", missing: true };
      continue;
    }
    const full = histories[tf];
    const cached = full?.length === v.candles.length && full.at(-1).ts === v.candles.at(-1).ts ? bundles?.get(tf) : null;
    const closes = cached ? null : v.candles.map((c) => c.close);
    const w = calcWma2(v.candles.slice(-12).map((c) => c.close), 12).at(-1);
    const e = cached ? cached.ema21.at(-1) : calcEma2(closes, 21).at(-1);
    const a = cached ? cached.ema200.at(-1) : calcEma2(closes, 200).at(-1);
    if (![w, e, a].every(Number.isFinite)) {
      out[tf] = { status: "PENDING", reason: "WAIT_DATA", missing: true };
      continue;
    }
    const positive = w > a && e > a, negative = w < a && e < a;
    out[tf] = { status: positive ? "CONFIRMED POSITIVE" : negative ? "CONFIRMED NEGATIVE" : "MIXED", reason: positive ? "CONFIRMED_POSITIVE" : negative ? "CONFIRMED_NEGATIVE" : "MIXED", wma12: w, ema21: e, ema200: a, missing: false };
  }
  return out;
}
function strongMovement2({ candles, atr, side, ts }) {
  if (!Array.isArray(candles) || candles.length < 2 || !Number.isFinite(atr) || atr <= 0 || !["BUY", "SELL"].includes(side)) return { classification: "NORMAL", reason: "INSUFFICIENT_DATA" };
  const c = candles.at(-1), p = candles.at(-2);
  if (![c.open, c.close, c.high, c.low, p.close].every(Number.isFinite)) return { classification: "NORMAL", reason: "INSUFFICIENT_DATA" };
  const direction = side === "BUY" ? c.close - p.close : p.close - c.close;
  const body = Math.abs(c.close - c.open);
  const range = c.high - c.low;
  const strong = direction > 0 && body >= atr * 0.5 && range >= atr * 0.75;
  return { classification: strong ? "STRONG MOVEMENT" : "NORMAL", reason: strong ? "BODY_AND_RANGE_ABOVE_ATR" : "BELOW_MOVEMENT_THRESHOLD", direction, body, range, atr, ts };
}
var entryDefaults2 = Object.freeze({
  breakoutEntry: true,
  retestEntry: true,
  trend1m: false,
  trend3m: false,
  trend15m: false,
  trend1h: false,
  rsiFilter: false,
  adxFilter: false,
  volumeFilter: false,
  vwapFilter: false,
  avwapFilter: false,
  cprFilter: false,
  orbFilter: false,
  obstacleFilter: false
});
function masterTrend15m2(histories, nowMs = Date.now(), bundles) {
  const tf = "15m", span = RESOLUTION_MS[tf], end = Math.floor(nowMs / span) * span;
  const v = validateCandles((histories?.[tf] ?? []).filter((c) => c.ts + span <= end), { timeframe: tf, nowMs: end });
  if (!v.ok || v.candles.length < 201 || v.candles.at(-1).ts !== end - span) return { status: "WAIT DATA", reason: "WAIT_DATA" };
  const rows = v.candles, b = bundles?.get(tf) ?? computeIndicatorBundle2(rows), i = rows.length - 1;
  const current = statusAt2(rows, tf, b, i), previous = statusAt2(rows, tf, b, i - 1);
  if (!current || !previous) return { status: "WAIT DATA", reason: "WAIT_DATA" };
  const closedAt = rows[i].ts + span;
  if (current.status === "CHOPPY") return { status: "SIDEWAYS", reason: "LOW_ADX", closedAt, price: rows[i].close };
  if (current.status === "BULLISH" && previous.status === "BULLISH") return { status: "BULLISH", reason: "CONFIRMED_TWO_CLOSED_CANDLES", closedAt, price: rows[i].close };
  if (current.status === "BEARISH" && previous.status === "BEARISH") return { status: "BEARISH", reason: "CONFIRMED_TWO_CLOSED_CANDLES", closedAt, price: rows[i].close };
  if (current.status === "BULLISH" || current.status === "BEARISH" || previous.status === "BULLISH" || previous.status === "BEARISH")
    return { status: "CHANGING", reason: "15M_TREND_NOT_STABLE", closedAt, price: rows[i].close };
  return { status: "MIXED", reason: "15M_MA_ZONE_MIXED", closedAt, price: rows[i].close };
}
function entryChecks2({ settings, histories, closed, bar, b, side, rr, bundles }) {
  const s = { ...entryDefaults2, ...settings }, sign = side === "BUY" ? 1 : side === "SELL" ? -1 : 0;
  const checks = {}, trend = {}, obstacles = [], price = bar.close;
  function check(key, read) {
    if (!s[key]) return checks[key] = "OFF";
    const value = sign ? read() : null;
    checks[key] = value == null ? "WAIT DATA" : value ? "PASS" : "FAIL";
  }
  const frames = ["1m", "3m", "15m", "1h"];
  const trends = masterTrend2(histories, closed, frames, false, bundles);
  for (const tf of frames) {
    const t = trends[tf];
    trend[tf] = t?.status ?? "OFF";
    check("trend" + tf, () => t?.missing ? null : t.status === (sign > 0 ? "CONFIRMED POSITIVE" : "CONFIRMED NEGATIVE"));
  }
  const last = (k) => b[k]?.at(-1);
  const above = (x) => Number.isFinite(x) ? sign * (price - x) > 0 : null;
  check("rsiFilter", () => Number.isFinite(last("rsi14")) ? sign * (last("rsi14") - 50) > 0 : null);
  check("adxFilter", () => Number.isFinite(last("adx14")) ? last("adx14") >= 20 : null);
  check("volumeFilter", () => {
    const v = evaluateVolumeFilter2({
      enabled: true,
      maType: s.volumeMA ?? "SMA20",
      multiplier: s.multiplier ?? 1,
      volume: bar.volume,
      volSma20: b.volSma20?.at(-2),
      volEma20: b.volEma20?.at(-2)
    });
    return v.state === "WAIT_DATA" ? null : v.pass;
  });
  check("vwapFilter", () => above(last("dailyVwap")));
  check("avwapFilter", () => {
    const a = evaluateVwapAlignment2(price, last("avwap15m"), last("avwap1h"), last("avwap4h"));
    return a === "UNAVAILABLE" ? null : a === (sign > 0 ? "BULLISH" : "BEARISH");
  });
  check("cprFilter", () => above(sessionStudies2(histories, closed - 1).cpr.D?.[sign > 0 ? "top" : "bottom"]));
  check("orbFilter", () => above(last("orbByIndex")?.[sign > 0 ? "high" : "low"]));
  check("obstacleFilter", () => {
    const inputs = Object.fromEntries(STATUS_TFS2.map((tf) => [tf, histories[tf]?.filter((c) => c.ts + RESOLUTION_MS[tf] <= closed)]));
    const { levels, missing } = collectMaLevels2(inputs, closed);
    const distance = last("atr14") * 1.5 * rr;
    if (!Number.isFinite(distance) || !levels.length) return null;
    for (const l of levels) if (sign * (l.price - price) > 0 && sign * (l.price - price) < distance)
      obstacles.push(l.tf + " " + l.indicator + " " + (sign > 0 ? "Resistance" : "Support") + " " + l.price.toFixed(2));
    if (obstacles.length) return false;
    return missing.length ? null : true;
  });
  const failed = Object.keys(checks).filter((k) => checks[k] !== "OFF" && (checks[k] === "FAIL" || checks[k] === "WAIT DATA"));
  return { checks, trend, obstacles, blocked: failed.length ? failed.some((k) => checks[k] === "WAIT DATA") ? "WAIT_DATA" : failed[0].startsWith("trend") ? "WAIT_MASTER_TREND_CONFIRMATION" : failed[0] === "volumeFilter" ? "LOW_VOLUME" : "WAIT_" + failed[0].replace("Filter", "").toUpperCase() : null };
}
function primaryEntry2({ histories, tf = "5m", nowMs = Date.now(), rr = 3, settings = {}, bundle, overlays, bundles, selected }) {
  const s = { ...entryDefaults2, ...settings }, span = RESOLUTION_MS[tf], closed = Math.floor(nowMs / span) * span;
  if (!STATUS_TFS2.includes(tf)) return { action: "WAIT", reason: "INVALID_ENTRY_TIMEFRAME", checks: {}, trend: {}, rr };
  const rows = (histories?.[tf] ?? []).filter((c2) => c2.ts + span <= closed);
  const v = validateCandles(rows, { timeframe: tf, nowMs: closed });
  if (!v.ok || v.candles.length < 201 || v.candles.at(-1)?.ts !== closed - span)
    return { action: "WAIT", reason: "WAIT_DATA", trend: {}, checks: Object.fromEntries(Object.keys(entryDefaults2).map((k) => [k, s[k] ? "WAIT DATA" : "OFF"])), rr };
  const c = rows.at(-1), p = rows.at(-2), o = overlays ?? hlcOverlays2(rows, bundle);
  const high = o.WMA12H.values, low = o.WMA12L.values, w = o.WMA12C.values;
  const closeCrossover = p.close <= w.at(-2) && c.close > w.at(-1) ? "ABOVE" : p.close >= w.at(-2) && c.close < w.at(-1) ? "BELOW" : null;
  let action = "WAIT", reason = "NO_PRIMARY_ENTRY";
  let breakout = null, retest = null, armed = null;
  for (let i = 12; i < rows.length; i++) {
    const bar = rows[i], prev = rows[i - 1];
    breakout = prev.close <= high[i - 1] && bar.close > high[i] ? "BUY" : prev.close >= low[i - 1] && bar.close < low[i] ? "SELL" : null;
    retest = null;
    if (breakout) {
      armed = breakout;
      continue;
    }
    if (!s.retestEntry || !armed) continue;
    const long = armed === "BUY", level = long ? high[i] : low[i];
    if (long ? bar.close <= level : bar.close >= level) {
      armed = null;
      continue;
    }
    if (long ? bar.low <= level : bar.high >= level) {
      retest = armed;
      armed = null;
    }
  }
  if (s.breakoutEntry && breakout) {
    action = breakout;
    reason = action === "BUY" ? "WMA12_HIGH_BREAKOUT" : "WMA12_LOW_BREAKDOWN";
  } else if (retest) {
    action = retest;
    reason = "CONFIRMED_RETEST_NO_FRESH_CROSSOVER";
  } else if (s.breakoutEntry && closeCrossover) {
    action = closeCrossover === "ABOVE" ? "BUY" : "SELL";
    reason = action === "BUY" ? "WMA12_CLOSE_LONG" : "WMA12_CLOSE_SHORT";
  }
  const b = bundle ?? computeIndicatorBundle2(rows);
  const { checks, trend, obstacles, blocked } = entryChecks2({ settings: s, histories, closed, bar: c, b, side: action, rr, bundles });
  checks.breakoutEntry = s.breakoutEntry ? breakout || closeCrossover ? "PASS" : "FAIL" : "OFF";
  checks.retestEntry = s.retestEntry ? retest ? "PASS" : "FAIL" : "OFF";
  const master = masterTrend15m2(histories, closed, bundles);
  const info = { checks, trend, rr, obstacles, masterTrend: master, closeCrossover, informationalFilters: blocked ? { blocked, checks } : null };
  if (action === "WAIT") return { ...info, action, reason };
  if (s.trend15m) {
    if (master.status === "WAIT DATA" || master.status === "CHANGING" || master.status === "MIXED" || master.status === "SIDEWAYS")
      return { ...info, action: "WAIT", reason: "WAIT_MASTER_TREND_CONFIRMATION", rawCandidate: { direction: action, type: reason } };
    if (master.status === "BULLISH" && action === "SELL") return { ...info, action: "WAIT", reason: "MASTER_TREND_LONG_ONLY", rawCandidate: { direction: action, type: reason } };
    if (master.status === "BEARISH" && action === "BUY") return { ...info, action: "WAIT", reason: "MASTER_TREND_SHORT_ONLY", rawCandidate: { direction: action, type: reason } };
  }
  const enabledTrendFailure = Object.entries(checks).some(([key, value]) => key.startsWith("trend") && value !== "OFF" && value !== "PASS");
  if (enabledTrendFailure) return { ...info, action: "WAIT", reason: "WAIT_ENABLED_TIMEFRAME_CONFIRMATION", rawCandidate: { direction: action, type: reason } };
  if (blocked) return { ...info, action: "WAIT", reason: blocked, rawCandidate: { direction: action, type: reason } };
  const atr = b.atr14.at(-1), sign = action === "BUY" ? 1 : -1, risk = atr * 1.5, stop = c.close - sign * risk;
  if (!Number.isFinite(risk) || risk <= 0 || stop <= 0) return { ...info, action: "WAIT", reason: "WAIT_DATA" };
  const plan = { side: action, entry: c.close, stop, target: c.close + sign * risk * rr, rr, frame: tf, closed, reason };
  const warning = ["MIXED", "SIDEWAYS", "CHANGING"].includes(master.status) ? "15m master trend is " + master.status + " (" + master.reason + "); both trend-permitted WMA directions remain eligible. All other timeframe and MA readings are informational." : null;
  return { ...info, action, reason, plan, warning, movement: strongMovement2({ candles: rows, atr, side: action, ts: closed }) };
}
function smartMaPlan2({ entry, side, atr, levels = [], missing = [], minRR = 3, atrMultiplier = 1.5 }) {
  if (![entry, atr, minRR, atrMultiplier].every(Number.isFinite) || entry <= 0 || atr <= 0 || minRR <= 0 || atrMultiplier <= 0 || !["BUY", "SELL"].includes(side)) throw Error("INVALID_PLAN");
  const sign = side === "BUY" ? 1 : -1, risk = atr * atrMultiplier, sl = entry - sign * risk;
  if (sl <= 0) throw Error("INVALID_STOP");
  const valid = levels.filter((x) => Number.isFinite(x.price) && x.price > 0);
  const ahead = valid.filter((x) => sign * (x.price - entry) > 0).sort((a, b) => sign * (a.price - b.price));
  const behind = valid.filter((x) => sign * (x.price - entry) < 0).sort((a, b) => sign * (b.price - a.price));
  const targets = ahead.map((x) => ({ ...x, rr: sign * (x.price - entry) / risk }));
  const fixed = [1, 2, 3, 5].map((rr) => ({ rr, price: entry + sign * risk * rr })).filter((x) => x.price > 0);
  const first = targets[0] ?? null;
  return { entry, side, sl, risk, fixed, targets, nearestObstacle: first, nearestSupport: behind[0] ?? null, missing: [...missing], status: missing.length ? "WAIT_DATA" : "RESEARCH_CANDIDATE", researchOnly: true, autoOrders: false, advisoryObstacles: [...targets], tradeEligibility: "SIGNAL_NOTIFICATION_ONLY", strongMovement: null };
}

// src/github/strategyDecision.mjs
function strategyDecision2(plans, market) {
  const p = plans?.find((x) => x.strategy === "WMA12C");
  const candidate = ["BUY", "SELL"].includes(p?.side) ? p.side : "WAIT";
  const allowed = p && candidate !== "WAIT" && p.status !== "WAIT_DATA" && (candidate === "BUY" && market === "BULLISH" || candidate === "SELL" && market === "BEARISH");
  return { candidate, decision: allowed ? candidate : "WAIT", market, reason: allowed ? "RESEARCH_CANDIDATE" : p?.status === "WAIT_DATA" ? "WAIT_DATA" : !p ? "NO_FRESH_CROSSOVER" : "WAIT_TREND_CONFIRMATION", obstacle: p?.nearestObstacle ?? null, tradeEligibility: allowed ? "SIGNAL_NOTIFICATION_ONLY" : "NONE", advisoryOnly: true };
}
function decisionText2(s) {
  if (Object.hasOwn(s, "researchPlan")) {
    const decision2 = s.finalDecision?.decision ?? "WAIT", p = s.researchPlan;
    return { decision: decision2, text: ["Research \u2022 " + decision2, s.finalDecision?.reason, p && "Entry " + p.entry + " \xB7 SL " + p.stop + " \xB7 Target " + p.target + " \xB7 net 1:" + p.rr, "Auto orders OFF"].filter(Boolean).join("\n") };
  }
  const d = s.finalDecision ?? {}, decision = ["BUY", "SELL", "WAIT"].includes(d.decision) ? d.decision : "WAIT";
  const candleTime = new Date(s.candleTs).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }) + " IST (candle open)";
  const span = { "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5 }[s.tf];
  const closeTime = span ? new Date(s.candleTs + span).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }) + " IST" : "N/A";
  const plan = s.plans?.find((p) => p.strategy === "WMA12C");
  const fmt6 = (v) => Number.isFinite(v) ? v.toFixed(2) : "N/A";
  const planLines = plan ? ["Candidate plan only: " + plan.status, "Entry: " + fmt6(plan.entry) + " | SL: " + fmt6(plan.sl), ...(plan.fixed ?? []).map((t) => t.rr + "R: " + fmt6(t.price))] : ["Entry / SL / Targets: N/A"];
  const o = d.obstacle;
  const distance = Number.isFinite(o?.price) && Number.isFinite(s.price) ? Math.abs(s.price - o.price).toFixed(2) : "N/A";
  return { decision, text: ["WMA12C FINAL: " + decision, "Candidate: " + (d.candidate ?? "WAIT"), "Market: " + (d.market ?? "WAIT DATA"), "Reason: " + (d.reason ?? "WAIT_DATA"), "Candle: " + candleTime, "Candle close: " + closeTime, "Price: " + Number(s.price).toFixed(2), "Obstacle: " + (o ? o.tf + " " + o.indicator + " " + o.price : "N/A"), "Distance: " + distance, ...planLines, "Research only \u2014 Auto orders OFF"].join("\n") };
}

// src/github/telegramMonitor.mjs
var keys2 = ["WMA12C", "WMA144C", "EMA21C", "EMA50C", "EMA200C", "VWAPC"];
var allLines2 = ["AVWAP30M", "VWAP_STANDARD", ...Object.keys(extraLines2), ...keys2, ...["WMA12", "WMA144", "EMA21", "EMA50", "EMA200", "VWAP"].flatMap((k) => [k + "H", k + "L"]), "VWAPC"];
var HD_INDICATORS = Object.freeze(["WMA12H", "WMA12C", "WMA12L", "EMA21C", "EMA50H", "EMA50C", "EMA50L", "WMA144H", "WMA144C", "WMA144L", "EMA200H", "EMA200C", "EMA200L", "VWAPC"]);
var selectedIndicators2 = HD_INDICATORS;
var mainFrames = STATUS_TFS2;
var marketPrice = (market, x) => Number.isFinite(x) ? x.toFixed(["XRPUSD", "SOLUSD"].includes(market) ? 4 : 2) : "WAIT DATA";
var fmt4 = (x) => Number.isFinite(x) ? x.toFixed(2) : "\u2014";
function monitorSettings2(raw) {
  const defaults = { ...entryDefaults2, markets: ["BTCUSD"], every5mStatus: false, buyEntry: true, sellEntry: true, retestEntry: true, directionAlerts: true, candleRecovery: true, directionInterval: 15, imageMode: "change", rangeMode: "AUTO_ATR", rangeAtr: 3, rangePercent: 1, rangePoints: 1e3, masterTheme: "dark", layout: "grid", signalTf: "5m", night: false, nightStart: "22:00", nightEnd: "06:00", rr: 3, volumeFilter: false, volumeMA: "SMA20", multiplier: 1, images: [], strategies: [], details: true, alertFrames: STATUS_TFS2, frames: STATUS_TFS2, summary: false, widths: {}, colors: {}, styles: {}, indicators: selectedIndicators2, alerts: ["status", "cross", "break", "retest"], charts: true, hdChart: false, darkChart: false, telegramText: true, master: true, volume: false, atr: false, levels: false };
  const input = raw === void 0 ? {} : JSON.parse(raw);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("INVALID_SETTINGS");
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(defaults, key)) throw Error("INVALID_SETTINGS");
    const enums = { directionInterval: [15, 30, 60], imageMode: ["change", "periodic", "entry"], rangeMode: ["AUTO_ATR", "PERCENTAGE", "MANUAL_POINTS"], rangeAtr: [1, 2, 3], masterTheme: ["light", "dark"], layout: ["grid", "vertical"], signalTf: STATUS_TFS2, rr: [3, 5], volumeMA: ["SMA20", "EMA20"], multiplier: [1, 1.5, 2] };
    if (Object.hasOwn(enums, key)) {
      if (!enums[key].includes(value)) throw Error("INVALID_SETTINGS");
      continue;
    }
    if (key === "nightStart" || key === "nightEnd") {
      if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error("INVALID_SETTINGS");
      continue;
    }
    if (key === "rangePercent" || key === "rangePoints") {
      if (!Number.isFinite(value) || value <= 0 || key === "rangePercent" && value > 100) throw Error("INVALID_SETTINGS");
      continue;
    }
    if (key === "colors" || key === "styles") {
      const valid = (x) => typeof x === "string" && (key === "colors" ? /^#[0-9a-f]{6}$/i.test(x) : ["solid", "dashed", "dotted"].includes(x));
      if (!value || typeof value !== "object" || Array.isArray(value) || Object.entries(value).some(([name, x]) => !allLines2.includes(name) || !valid(x)))
        throw Error("INVALID_SETTINGS");
      continue;
    }
    if (key === "widths") {
      if (!value || typeof value !== "object" || Array.isArray(value) || Object.entries(value).some(([name, n]) => !allLines2.includes(name) || !Number.isInteger(n) || n < 1 || n > 6)) throw Error("INVALID_SETTINGS");
      continue;
    }
    const choices = key === "markets" ? MARKETS2 : key === "images" ? [...allLines2, ...levelImages2, "RSI14", "ADX14", "ATR14", "VOLUME"] : key === "indicators" ? allLines2 : key === "strategies" ? STRATEGIES_262.map((s) => s.id) : key === "frames" ? STATUS_TFS2 : defaults[key];
    if (Array.isArray(choices)) {
      if (!Array.isArray(value) || new Set(value).size !== value.length || value.some((v) => !choices.includes(v)) || key === "frames" && (!value.length || value.length > 10)) throw Error("INVALID_SETTINGS");
    } else if (typeof value !== "boolean") throw Error("INVALID_SETTINGS");
  }
  const config = { ...defaults, ...input };
  config.darkChart = input.darkChart ?? defaults.darkChart;
  if (config.night && config.nightStart === config.nightEnd) throw Error("INVALID_SETTINGS");
  return config;
}
function replayRange2(candles, tf, b, overlays, onEvent) {
  let state, event;
  for (let i = 199; i < candles.length; i++) {
    const c = candles[i];
    event = null;
    if (state && ["WAIT", "BREAKOUT", "BREAKDOWN"].includes(state.phase)) {
      ({ state, event } = stepWaitRange2(state, c));
      if (event) onEvent?.(i, event);
      continue;
    }
    const zone = evaluateMaZone2(c.close, b.wma12[i], b.ema21[i]);
    const status = b.adx14[i] < 20 ? "CHOPPY" : zone.allowedSide === "WAIT" ? "MIXED" : null;
    if (!status) {
      state = null;
      continue;
    }
    const ma = Object.fromEntries(keys2.map((k) => [k, overlays[k].values[i]]));
    state = waitRange2({ status, candles: candles.slice(i - 11, i + 1), ma, tf });
  }
  return { state, event };
}
function channelDirection(close, low, mid, high, ema, trend, position) {
  if (![close, low, mid, high, ema].every(Number.isFinite) || low > mid || mid > high) return "WAIT DATA";
  if (position === "BUY" && close < mid) return "EXIT WATCH";
  if (position === "SELL" && close > mid) return "EXIT WATCH";
  if (position === "BUY" && close < high) return "READY FOR EXIT";
  if (position === "SELL" && close > low) return "READY FOR EXIT";
  if (trend === "BUY") {
    if (close <= low) return "WAIT";
    if (close <= mid) return "WAIT FOR BUY";
    if (close <= ema) return "MIXED";
    return close > high ? "LONG BREAKOUT ZONE" : "STRONG LONG";
  }
  if (trend === "SELL") {
    if (close >= high) return "WAIT";
    if (close >= mid) return "WAIT FOR SELL";
    if (close >= ema) return "MIXED";
    return close < low ? "SHORT BREAKDOWN ZONE" : "STRONG SHORT";
  }
  return "MIXED";
}
function retestCandidate(rows, b, trend) {
  if (!rows || rows.length < 202 || !["BUY", "SELL"].includes(trend)) return null;
  const i = rows.length - 1, prev = rows[i - 1], bar = rows[i], before = rows[i - 2];
  const levels = [b.wma12[i - 2], b.ema21[i - 2], b.dailyVwap[i - 2]];
  if (!levels.every(Number.isFinite)) return null;
  const lo = Math.min(...levels), hi = Math.max(...levels);
  const long = trend === "BUY";
  const approached = long ? before.close > hi : before.close < lo;
  const touched = prev.low <= hi && prev.high >= lo;
  const held = long ? prev.close >= lo : prev.close <= hi;
  const confirmed3 = long ? bar.close > hi && bar.close > prev.high : bar.close < lo && bar.close < prev.low;
  if (!approached || !touched || !held || !confirmed3) return null;
  return { action: trend, reason: "RETEST_" + trend, zoneLow: lo, zoneHigh: hi, ts: bar.ts };
}
function directionDelivery({ rows, nowMs, settings, previous, vwapReference }) {
  const span = RESOLUTION_MS["15m"];
  const closed = (rows ?? []).filter((c) => Number.isFinite(c.ts) && c.ts + span <= nowMs);
  const direction = entryDirection(closed, vwapReference, nowMs);
  const stamp = closed.at(-1)?.ts + span;
  if (!Number.isFinite(stamp) || direction === "WAIT") return { directionChanged: false, periodicDue: false, nextState: previous ?? null };
  const bucket = Math.floor(stamp / (settings.directionInterval * 6e4));
  if (previous && stamp <= previous.stamp) return { directionChanged: false, periodicDue: false, nextState: previous };
  const changed = !!previous && previous.direction !== direction;
  return { directionChanged: settings.imageMode !== "entry" && changed, periodicDue: settings.imageMode === "periodic" && (!previous || bucket > previous.bucket), nextState: { direction, stamp, bucket } };
}
function pendingEntryCandles(rows, frame, checkpoint) {
  const span = RESOLUTION_MS[frame];
  if (!span || !rows?.length) return { pending: [], gap: true };
  const last = rows.at(-1).ts + span;
  const after = Number.isFinite(checkpoint) ? checkpoint : last - span;
  const pending = rows.filter((c) => c.ts + span > after);
  const gap = pending.some((c, i) => c.ts !== (i ? pending[i - 1].ts + span : after));
  return { pending, gap, last, missed: pending.length > 1 };
}
function replayMissedEntries(histories, frame, pending) {
  const span = RESOLUTION_MS[frame], events = [];
  for (const candle of pending.slice(0, -1)) {
    const at = candle.ts + span;
    const historical = Object.fromEntries(STATUS_TFS2.map((t) => [t, (histories[t] ?? []).filter((c) => c.ts + RESOLUTION_MS[t] <= at)]));
    const rows = historical[frame];
    if (rows.length < 201) continue;
    const direction = entryDirection(historical["15m"], commonVwap2(historical["5m"], at), at);
    const { levels, missing } = collectMaLevels2(historical, at);
    const atr = computeIndicatorBundle2(rows).atr14.at(-1);
    if (!(atr > 0)) continue;
    const plans = independentEntries2(rows, frame, at).map((e) => ({ ...e, ...smartMaPlan2({ ...e, atr, levels, missing }) }));
    const d = strategyDecision2(plans, timeframeStatus2(rows, frame, at)?.status);
    if (d.decision !== "WAIT" && d.decision === direction) events.push({ side: d.decision, closedAt: at, price: candle.close, status: "MISSED_ENTRY" });
  }
  return events;
}
var fastFrames2 = ["1m", "3m"];
function entryDirection(rows, reference, nowMs) {
  if (!rows || rows.length < 21) return "WAIT";
  const b = computeIndicatorBundle2(rows), p = rows.at(-1).close;
  if (reference) applyCommonVwap2(b, reference, rows, 9e5, nowMs);
  const v = [b.wma12.at(-1), b.ema21.at(-1), b.dailyVwap.at(-1)];
  if (!Number.isFinite(p) || !v.every(Number.isFinite)) return "WAIT";
  return v.every((x) => p > x) ? "BUY" : v.every((x) => p < x) ? "SELL" : "MIXED";
}
function telegramMonitor2({ dataReasons = {}, market = "BTCUSD", bundles, overlaysByFrame, vwapReference, histories, changes, nowMs, tf, settings: s, lastCloses = {}, previousPlan, baseDecision, previousDirection, previousMissed, manualStatus = false, chartOnly = false, chartDecision = null }) {
  if (previousPlan && STATUS_TFS2.includes(previousPlan.frame)) {
    s = { ...s, signalTf: previousPlan.frame };
  }
  vwapReference ??= commonVwap2(histories["5m"] ?? [], nowMs);
  const panels = [], summaryPanels = [], charts = [], lines = ["ASSTRADES " + market + " \u2022 completed candles"], events = [];
  let decision = { action: "WAIT", reason: "WAIT_DATA", plan: previousPlan ?? null };
  const fastCloses = { ...lastCloses };
  let missedEntry = previousMissed ?? null;
  let latest5mClose;
  const fresh = (frame, ts) => ts + RESOLUTION_MS[frame] > Math.floor(nowMs / RESOLUTION_MS[tf]) * RESOLUTION_MS[tf] - RESOLUTION_MS[tf];
  function change(e) {
    if (!e || !s.alertFrames.includes(e.tf) || !s.alerts.includes(e.pair ? "cross" : "status") || e.ts + RESOLUTION_MS[e.tf] <= (lastCloses[e.tf] ?? 0)) return;
    const message = e.pair ? e.pair.join(" / ") + " crossed " + e.direction + " | close " + fmt4(e.price) + " | " + e.pair[0] + " " + fmt4(e.values?.[0]) + " | " + e.pair[1] + " " + fmt4(e.values?.[1]) : e.previousStatus + " \u2192 " + e.status + " | close " + fmt4(e.price) + " | WMA12 " + fmt4(e.wma12) + " | EMA21 " + fmt4(e.ema21);
    events.push({ frame: e.tf, close: e.ts + RESOLUTION_MS[e.tf], message });
  }
  for (const e of changes) if (!fastFrames2.includes(e.tf) && fresh(e.tf, e.ts)) change(e);
  const summarize = s.darkChart || manualStatus;
  for (const frame of /* @__PURE__ */ new Set([...s.frames, ...fastFrames2, s.signalTf, ...s.alertFrames, ...summarize || s.hdChart || s.charts ? STATUS_TFS2 : []])) {
    const visible = s.frames.includes(frame) || s.hdChart || s.charts, span = RESOLUTION_MS[frame];
    const source = histories[frame];
    const rows = source?.at(-1)?.ts + span <= nowMs ? source : source?.filter((c2) => c2.ts + span <= nowMs);
    const issue = dataReasons[frame] ?? historyWait092(rows, span, Math.floor(nowMs / span) * span);
    if (issue) {
      dataReasons[frame] = issue;
      if (frame === s.signalTf) decision.reason = "WAIT DATA \u2014 " + issue;
      if (summarize) summaryPanels.push({ tf: frame, missing: true, reason: issue });
      if (visible) {
        lines.push(frame + " WAIT DATA \u2014 " + issue);
        panels.push({ tf: frame, missing: true, reason: issue });
      }
      continue;
    }
    const c = rows.at(-1), b = bundles?.get(frame) ?? applyCommonVwap2(computeIndicatorBundle2(rows), vwapReference, rows, span, nowMs);
    if (frame === "5m") latest5mClose = c.ts + span;
    let first = fresh(frame, c.ts) && c.ts + span > (lastCloses[frame] ?? 0) ? rows.length - 1 : rows.length;
    if (fastFrames2.includes(frame)) {
      const after = lastCloses[frame] ?? c.ts;
      const start = rows.findIndex((row) => row.ts + span > after);
      first = start < 0 ? rows.length : Math.max(200, start);
      if (start >= 0 && start < 200) {
        console.warn("ASSTRADES_REPLAY_HISTORY_LIMIT", frame);
        lines.push(frame + " \u2022 Incomplete history before indicator warmup");
      }
      for (let i = first; i < rows.length; i++) {
        change(statusTransition2(market, statusAt2(rows, frame, b, i - 1), statusAt2(rows, frame, b, i)));
        for (const e of crossoversAt2(market, frame, rows, b, i)) change(e);
      }
      fastCloses[frame] = Math.max(after, c.ts + span);
    }
    if (!visible && frame !== s.signalTf && !s.alertFrames.includes(frame) && !summarize) continue;
    const o = { ...overlaysByFrame?.get(frame) ?? hlcOverlays2(rows, b, { span }), ...studyLines2(b) };
    o.AVWAP30M = { color: "#2563EB", style: "solid", values: b.avwap30m };
    const emit = (i, message) => {
      const close2 = rows[i].ts + span;
      if (close2 > (lastCloses[frame] ?? 0)) events.push({ frame, close: close2, message });
    };
    const enabled = s.alertFrames.includes(frame);
    if (enabled && s.alerts.includes("cross") && ["1m", "3m"].includes(frame)) {
      for (let i = first; i < rows.length; i++) {
        const alignment = fastAlignmentEvent629({ frame, rows, overlays: o, indicators: s.indicators, index: i, span, nowMs });
        if (alignment && alignment.close > (lastCloses[frame] ?? 0)) events.push(alignment);
      }
    }
    if (enabled && s.alerts.includes("retest") && s.retestEntry) {
      for (let i = first; i < rows.length; i++) {
        if (nowMs - (rows[i].ts + span) > 6e5) continue;
        for (const r of freshMaRetests629(rows, o, s.indicators.filter((k) => HD_INDICATORS.includes(k)), i, span, nowMs))
          emit(i, r.indicator + " RETEST CONFIRMED " + (r.side === "BUY" ? "LONG" : "SHORT") + " | CLOSE " + r.side + " | MA " + fmt4(r.value) + " | PRICE " + fmt4(r.price));
      }
    }
    const { state } = replayRange2(rows, frame, b, o, (i, event) => {
      if (enabled && i >= first && s.alerts.includes(event.phase.startsWith("RETEST") ? "retest" : "break"))
        emit(i, event.phase + " " + fmt4(event.low) + " \u2013 " + fmt4(event.high));
    });
    const selected = enabled && s.strategies.length ? strategyEvents2(rows, b, s, first, emit) : null;
    const price = (k) => o[k].values.at(-1);
    const values = s.indicators.map(price).filter(Number.isFinite);
    const above = values.filter((v) => c.close > v).length, below = values.filter((v) => c.close < v).length;
    const support = state?.low ?? Math.max(...values.filter((v) => v < c.close));
    const resistance = state?.high ?? Math.min(...values.filter((v) => v > c.close));
    let framePrimary;
    if (frame === s.signalTf) {
      const volumeGate = evaluateVolumeFilter2({
        enabled: s.volumeFilter,
        maType: s.volumeMA,
        multiplier: s.multiplier,
        volume: c.volume,
        volSma20: b.volSma20.at(-2),
        volEma20: b.volEma20.at(-2)
      });
      const primary = primaryEntry2({
        histories,
        tf: frame,
        nowMs,
        rr: s.rr,
        settings: s,
        bundle: b,
        overlays: o,
        bundles,
        selected: s.strategies.length ? selected ?? { action: "WAIT", reason: "NO_SIGNAL" } : null
      });
      framePrimary = primary;
      const signal2 = enabled ? primary : null;
      const direction2 = entryDirection(histories["15m"]?.filter((c2) => c2.ts + 9e5 <= nowMs), vwapReference, nowMs);
      if (missedEntry && missedEntry.side !== direction2) missedEntry = null;
      const recovery = pendingEntryCandles(rows, frame, lastCloses[frame]);
      const candidate = first < rows.length && !recovery.gap && recovery.pending.length ? signal2 : null;
      const prior = rows.at(-2), wHigh = o.WMA12H.values, wLow = o.WMA12L.values, wClose = o.WMA12C.values, vwap = b.dailyVwap;
      const closedNow = c.ts + span;
      if (enabled && closedNow > (lastCloses[frame] ?? 0) && prior) {
        const strongLong = prior.close <= wHigh.at(-2) && c.close > wHigh.at(-1);
        const strongShort = prior.close >= wLow.at(-2) && c.close < wLow.at(-1);
        const vwapUp = prior.close <= vwap.at(-2) && c.close > vwap.at(-1);
        const vwapDown = prior.close >= vwap.at(-2) && c.close < vwap.at(-1);
        if (s.alerts.includes("break") && strongLong) events.push({ frame, close: closedNow, message: "STRONG LONG \u2022 close above WMA12 HIGH " + fmt4(wHigh.at(-1)) });
        if (s.alerts.includes("break") && strongShort) events.push({ frame, close: closedNow, message: "STRONG SHORT \u2022 close below WMA12 LOW " + fmt4(wLow.at(-1)) });
        if (s.alerts.includes("cross") && vwapUp) events.push({ frame, close: closedNow, message: "VWAP CROSSOVER ABOVE \u2022 close " + fmt4(c.close) + " \u2022 VWAP " + fmt4(vwap.at(-1)) });
        if (s.alerts.includes("cross") && vwapDown) events.push({ frame, close: closedNow, message: "VWAP CROSSOVER BELOW \u2022 close " + fmt4(c.close) + " \u2022 VWAP " + fmt4(vwap.at(-1)) });
        if (previousPlan && s.alerts.includes("status")) {
          const long = previousPlan.side === "BUY", highCross = prior.close >= wHigh.at(-2) && c.close < wHigh.at(-1), lowCross = prior.close <= wLow.at(-2) && c.close > wLow.at(-1), closeCross = long ? prior.close >= wClose.at(-2) && c.close < wClose.at(-1) : prior.close <= wClose.at(-2) && c.close > wClose.at(-1);
          if (long && highCross || !long && lowCross) events.push({ frame, close: closedNow, message: "WAIT FOR EXIT \u2022 " + previousPlan.side + " WMA12 channel warning" });
          if (long && prior.close <= wHigh.at(-2) && c.close > wHigh.at(-1) || !long && prior.close >= wLow.at(-2) && c.close < wLow.at(-1)) events.push({ frame, close: closedNow, message: "RECOVERY / HOLD \u2022 " + previousPlan.side });
          if (closeCross) events.push({ frame, close: closedNow, message: previousPlan.side + " EXIT \u2022 WMA12 CLOSE crossed" });
        }
      }
      if (candidate && primary.warning) events.push({ frame, close: c.ts + span, message: primary.warning });
      if (candidate && primary.closeCrossover && s.alertFrames.includes(frame) && s.alerts.includes("cross"))
        events.push({ frame, close: c.ts + span, message: "WMA12 CLOSE CROSSOVER " + primary.closeCrossover + " \u2022 information only \u2022 close " + fmt4(c.close) + " \u2022 WMA12C " + fmt4(o.WMA12C.values.at(-1)) });
      if (recovery.gap || recovery.missed) lines.push(frame + " RECOVERY: " + (recovery.gap ? "HISTORY GAP" : "MISSED CANDLES - HISTORICAL ENTRY NOT AUTHORIZED"));
      if (!recovery.gap) {
        if (s.candleRecovery && recovery.missed && !previousPlan && !s.strategies.length && !s.volumeFilter) {
          for (const missed of replayMissedEntries(histories, frame, recovery.pending)) {
            if (missed.side === direction2) missedEntry = { ...missed, frame };
            lines.push(frame + " MISSED " + missed.side + " " + formatIstTimestamp(missed.closedAt) + " " + fmt4(missed.price) + " WAIT FOR RETEST");
          }
        }
        fastCloses[frame] = recovery.last;
      }
      const allowed = (side) => side === "BUY" ? s.buyEntry : side === "SELL" ? s.sellEntry : false;
      const filterBlocked = primary.action === "WAIT" && candidate?.action !== "WAIT";
      const gated = previousPlan ? candidate : !fastFrames2.includes(frame) && candidate && (candidate.action === "WAIT" || allowed(candidate.action) && !filterBlocked) ? candidate : null;
      const retest2 = !previousPlan && !recovery.gap && recovery.pending.length && first < rows.length ? retestCandidate(rows, b, direction2) : null;
      if (retest2) lines.push(frame + " RESEARCH RETEST " + retest2.action + " " + fmt4(retest2.zoneLow) + " / " + fmt4(retest2.zoneHigh));
      decision = reportPlan2({ market, rows, frame, nowMs, signal: gated, previous: previousPlan, atr: b.atr14.at(-1), rr: s.rr, signalOnly: true });
      decision.checks = primary.checks;
      decision.rawCandidate = primary.rawCandidate;
      if (decision.plan || ["EXIT", "SL", "TARGET"].includes(decision.action)) missedEntry = null;
      if (missedEntry) lines.push("PENDING MISSED " + missedEntry.side + " WAIT FOR RETEST");
    }
    if (chartOnly && chartDecision && frame === s.signalTf) decision = chartDecision;
    framePrimary ??= primaryEntry2({ histories, tf: frame, nowMs: c.ts + span, rr: s.rr, settings: s, bundle: b, overlays: o });
    const eligible = enabled && (framePrimary.action === "BUY" ? s.buyEntry : framePrimary.action === "SELL" ? s.sellEntry : true);
    const display = chartStatus629({ frame, selected: frame === s.signalTf && (!fastFrames2.includes(frame) || !!previousPlan), decision, primary: framePrimary, settings: s, bar: c, rows, span, lastClose: lastCloses[frame] ?? 0, eligible });
    const maTrend = chartMaTrend629(o, s.indicators);
    const channel = channelDirection(c.close, o.WMA12L?.values.at(-1), o.WMA12C?.values.at(-1), o.WMA12H?.values.at(-1), b.ema21.at(-1), entryDirection(histories["15m"]?.filter((c2) => c2.ts + 9e5 <= nowMs), vwapReference, nowMs), previousPlan?.side);
    const displayValues = [...keys2, "AVWAP1H", "AVWAP4H"].map((k) => o[k]?.values.at(-1)).filter(Number.isFinite);
    const displayAbove = displayValues.filter((v) => c.close > v).length, displayBelow = displayValues.filter((v) => c.close < v).length;
    const displayDirection = displayValues.length !== 8 ? "WAIT DATA" : displayAbove === 8 ? "LONG" : displayBelow === 8 ? "SHORT" : "MIXED";
    if (displayDirection === "WAIT DATA") {
      const missing = [["dailyVwap", 1440], ["avwap1h", 60], ["avwap4h", 240]].find(([k]) => !Number.isFinite(b[k]?.at(-1)));
      dataReasons[frame] = missing ? anchorWait092(histories["5m"], c.ts + span, missing[1]) ?? "INSUFFICIENT ANCHOR HISTORY" : "INSUFFICIENT INDICATOR WARM-UP";
      lines.push(frame + " WAIT DATA \u2014 " + dataReasons[frame]);
    }
    const maLevels = [...keys2, "AVWAP1H", "AVWAP4H"].map((name) => ({ name, value: o[name]?.values.at(-1) })).filter((x) => Number.isFinite(x.value));
    const maSupport = maLevels.filter((x) => x.value < c.close).sort((a, b2) => b2.value - a.value)[0] ?? null;
    const maResistance = maLevels.filter((x) => x.value > c.close).sort((a, b2) => a.value - b2.value)[0] ?? null;
    if (summarize) summaryPanels.push({
      tf: frame,
      candle: {
        ts: c.ts,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume
      },
      volumeInfo: volumeStrength2(rows, {
        tf: frame,
        nowMs: c.ts + span,
        volumeMA: s.volumeMA
      }),
      rsi: b.rsi14?.at(-1),
      adx: b.adx14?.at(-1),
      crosses: chartCrosses629(
        rows,
        o,
        span,
        latestMaCrosses2(rows, b, span)
      ),
      candleColor: c.close > c.open ? "BLUE" : c.close < c.open ? "RED" : "DOJI",
      channel,
      maSupport,
      maResistance,
      closedAt: c.ts + span,
      close: c.close,
      above: displayAbove,
      below: displayBelow,
      total: displayValues.length,
      direction: maTrend,
      maStates: [...keys2, "AVWAP1H", "AVWAP4H"].map((k) => {
        const v = o[k]?.values.at(-1);
        return !Number.isFinite(v) ? "MISSING" : c.close > v ? "ABOVE" : c.close < v ? "BELOW" : "EQUAL";
      }),
      maValues: HD_INDICATORS.map((name) => ({ name, source: name.endsWith("H") ? "high" : name.endsWith("L") ? "low" : "close", price: o[name]?.values.at(-1) })),
      ...display,
      maTrend,
      atr: s.atr ? b.atr14.at(-1) : null,
      phase: state?.phase ?? null
    });
    if (!visible) continue;
    const latestCross = chartCrosses629(rows, o, span, latestMaCrosses2(rows, b, span));
    const priceCrossText = latestCross.filter((e) => Number.isFinite(e.price) && Number.isFinite(e.value)).map((e) => (e.fresh ? "NEW " : "OLD ") + e.pair + " " + e.direction + " " + formatIstTimestamp(e.closedAt) + " PRICE " + fmt4(e.price) + " LINE " + fmt4(e.value) + " DIFF " + fmt4(e.difference)).join(" | ");
    const visibleIndicators = s.indicators.filter((k) => o[k]?.enabled !== false);
    const indicatorDetails = visibleIndicators.map((name) => {
      const source2 = name.endsWith("H") ? "high" : name.endsWith("L") ? "low" : name === "VWAPC" ? "close" : "close";
      const value = price(name);
      return name + " source " + source2 + " " + fmt4(value) + " \u0394 " + fmt4(value - c.close);
    }).join(" \xB7 ");
    const levelDetails = visibleIndicators.map((name) => ({ name, value: price(name) })).filter((x) => Number.isFinite(x.value));
    const nearestSupports = levelDetails.filter((x) => x.value < c.close).sort((a, b2) => b2.value - a.value).slice(0, 3);
    const nearestResistances = levelDetails.filter((x) => x.value > c.close).sort((a, b2) => a.value - b2.value).slice(0, 3);
    const indicatorAbove = levelDetails.filter((x) => x.value < c.close).length;
    const indicatorBelow = levelDetails.filter((x) => x.value > c.close).length;
    const indicatorAlignment = !visibleIndicators.length ? "WAIT DATA" : indicatorAbove === visibleIndicators.length ? "LONG" : indicatorBelow === visibleIndicators.length ? "SHORT" : "MIXED";
    const frameEvents = events.filter((e) => e.frame === frame);
    const eventText = (pattern) => frameEvents.filter((e) => pattern.test(e.message)).map((e) => e.message).join(" | ");
    const breakout = eventText(/\bBREAKOUT\b/);
    const breakdown = eventText(/\bBREAKDOWN\b/);
    const retest = (frame === s.signalTf ? decision.completedPlan ?? decision.plan : framePrimary.plan)?.reason === "CONFIRMED_RETEST_NO_FRESH_CROSSOVER" ? "CONFIRMED" : eventText(/\bRETEST\b|RETEST_/);
    const activePhase = state?.phase ?? "NONE";
    const details = [
      "WMA12 CHANNEL: " + channel,
      "MA TREND: " + maTrend,
      "SIGNAL: " + display.signal + " / " + display.statusText,
      display.levelText,
      priceCrossText,
      frame + " \u2022 " + formatIstTimestamp(c.ts + RESOLUTION_MS[frame]) + " \u2022 " + marketPrice(market, c.close) + " \u2022 OHLC " + fmt4(c.open) + " / " + fmt4(c.high) + " / " + fmt4(c.low) + " / " + fmt4(c.close),
      "MA ALIGNMENT " + indicatorAlignment + " \u2022 price above " + indicatorAbove + " / below " + indicatorBelow + " of " + visibleIndicators.length,
      "INDICATORS: " + indicatorDetails,
      "NEAREST SUPPORTS " + nearestSupports.map((x) => x.name + " " + fmt4(x.value) + " \u0394 " + fmt4(x.value - c.close)).join(" / "),
      "NEAREST RESISTANCES " + nearestResistances.map((x) => x.name + " " + fmt4(x.value) + " \u0394 +" + fmt4(x.value - c.close)).join(" / "),
      "CROSSOVERS " + (latestCross.slice(0, 3).map((x) => (x.fresh ? "FRESH " : "HISTORICAL ") + x.pair + " " + x.direction + " " + formatIstTimestamp(x.closedAt)).join(" | ") || "NONE"),
      "BREAKOUT " + (breakout || (activePhase === "BREAKOUT" ? "ACTIVE" : "NONE")) + " \u2022 BREAKDOWN " + (breakdown || (activePhase === "BREAKDOWN" ? "ACTIVE" : "NONE")) + " \u2022 RETEST " + (retest || (/^RETEST_/.test(activePhase) ? activePhase : "NONE"))
    ].filter(Boolean).join("\n");
    lines.push(details);
    const reportOverlays = Object.fromEntries(visibleIndicators.map((k) => [k, { enabled: true, color: s.colors?.[k] ?? o[k].color, style: s.styles?.[k] ?? o[k].style ?? "solid", width: Math.min(5, s.widths[k] ?? 2), values: o[k].values.slice(-60) }]));
    panels.push({
      channel,
      crosses: latestCross,
      retestMarkers: frameEvents.filter((e) => classify629Event(e.message) === "RETEST").map((e) => e.close),
      detail: details,
      direction: maTrend,
      ...display,
      tf: frame,
      closedAt: c.ts + RESOLUTION_MS[frame],
      close: c.close,
      above: indicatorAbove,
      below: indicatorBelow,
      total: visibleIndicators.length,
      atr: s.atr ? b.atr14.at(-1) : null,
      phase: activePhase,
      candles: rows.slice(-60),
      volume: false,
      levels: [support, resistance].filter(Number.isFinite),
      nearestSupports,
      nearestResistances,
      overlays: reportOverlays,
      breakout,
      breakdown,
      retest,
      alignment: indicatorAlignment
    });
  }
  if (s.charts) {
    const selected = mainFrames.map((frame) => panels.find((p) => p.tf === frame) ?? { tf: frame, missing: true, reason: dataReasons[frame] });
    if (selected.some((p) => !p.missing)) {
      charts.push({
        pageNumber: 1,
        panels: selected,
        compact: s.layout === "grid",
        caption: "Image 1 \u2022 Main Chart"
      });
    }
  }
  if (s.hdChart) {
    const selected = STATUS_TFS2.map((t) => panels.find((p) => p.tf === t) ?? { tf: t, missing: true });
    charts.push({
      pageNumber: 2,
      panels: selected,
      compact: true,
      hd: true,
      caption: "Image 2 \u2022 629 HD MTF \u2022 " + market + " \u2022 " + STATUS_TFS2.join(" / ")
    });
  }
  const reference = summaryPanels.find((p) => p.tf === s.signalTf);
  const hourly = summaryPanels.find((p) => p.tf === "1h");
  const range = s.rangeMode === "AUTO_ATR" ? Number.isFinite(hourly?.atr) && hourly.atr > 0 ? hourly.atr * s.rangeAtr : null : s.rangeMode === "PERCENTAGE" ? Number.isFinite(reference?.close) ? reference.close * s.rangePercent / 100 : null : s.rangePoints;
  for (const grid3 of charts.filter((x) => x.panels)) {
    const notes = grid3.panels.filter((x) => dataReasons[x.tf] && (grid3.pageNumber !== 1 || !x.missing)).map((x) => x.tf + " WAIT DATA \u2014 " + dataReasons[x.tf]);
    if (decision.reason === "INVALID_PRODUCT_DATA") notes.unshift("WAIT \u2014 INVALID PRODUCT DATA");
    if (notes.length) grid3.caption = (grid3.caption + "\n" + notes.join("\n")).slice(0, 1024);
  }
  const scanner = { mode: s.rangeMode, range: Number.isFinite(range) && range > 0 ? range : null, reference: Number.isFinite(reference?.close) ? reference.close : null, closedAt: reference?.closedAt ?? null };
  const signalPanel = panels.find((p) => p.tf === s.signalTf);
  const signalRows = histories[s.signalTf]?.filter((c) => c.ts + RESOLUTION_MS[s.signalTf] <= nowMs) ?? [];
  const current = signalRows.at(-1);
  const plan = decision.completedPlan ?? decision.plan;
  const signal = ["BUY", "SELL"].includes(decision.action) ? decision.action : "WAIT";
  const direction = plan?.side === "BUY" ? 1 : plan?.side === "SELL" ? -1 : 0;
  const risk = plan ? Math.abs(plan.entry - plan.stop) : null;
  const activeRows = plan ? signalRows.filter((c) => c.ts + RESOLUTION_MS[s.signalTf] > plan.closed) : [];
  const targetStatus = [1, 2, 3, 5].map((r) => {
    const target = plan && risk > 0 ? plan.entry + direction * risk * r : null;
    const hit = Number.isFinite(target) && activeRows.some((c) => direction > 0 ? c.high >= target : c.low <= target);
    return "T" + r + " " + (Number.isFinite(target) ? fmt4(target) + " " + (hit ? "HIT" : "PENDING") : "N/A");
  }).join(" | ");
  const slHit = !!plan && activeRows.some((c) => direction > 0 ? c.low <= plan.stop : c.high >= plan.stop);
  const crossDetails = (signalPanel?.crosses ?? []).slice(0, 3).map((x) => (x.fresh ? "FRESH " : "HISTORICAL ") + x.pair + " " + x.direction + " " + formatIstTimestamp(x.closedAt)).join(" | ") || "NONE";
  const breakoutDetails = signalPanel?.breakout || (signalPanel?.phase === "BREAKOUT" ? "ACTIVE" : "NONE");
  const breakdownDetails = signalPanel?.breakdown || (signalPanel?.phase === "BREAKDOWN" ? "ACTIVE" : "NONE");
  const retestDetails = signalPanel?.retest || (/^RETEST_/.test(signalPanel?.phase ?? "") ? signalPanel.phase : "NONE");
  const sharedDetails = [
    "MARKET " + market + " \u2022 " + s.signalTf + " \u2022 " + (current ? formatIstTimestamp(current.ts + RESOLUTION_MS[s.signalTf]) : "WAIT DATA"),
    "SIGNAL " + signal + " \u2022 STATUS " + decision.action + " \u2022 ENTRY " + (plan ? fmt4(plan.entry) : "WAIT") + " \u2022 CURRENT " + fmt4(current?.close),
    "ORIGINAL SL " + (plan ? fmt4(plan.stop) : "N/A") + " \u2022 SL HIT " + (slHit || decision.action === "SL" ? "YES" : "NO"),
    targetStatus,
    "TARGET HIT " + ([1, 2, 3, 5].some((r) => {
      const target = plan && risk > 0 ? plan.entry + direction * risk * r : null;
      return Number.isFinite(target) && activeRows.some((c) => direction > 0 ? c.high >= target : c.low <= target);
    }) || decision.action === "TARGET" ? "YES" : "NO"),
    "CROSSOVER " + crossDetails,
    "BREAKOUT " + breakoutDetails,
    "BREAKDOWN " + breakdownDetails,
    "RETEST " + retestDetails
  ].join("\n");
  if (s.darkChart && summaryPanels.some((p) => !p.missing)) {
    charts.push({
      pageNumber: 3,
      summary: STATUS_TFS2.map((tf2) => summaryPanels.find((p) => p.tf === tf2) ?? { tf: tf2, missing: true }),
      masterDetails: {
        scanner,
        theme: s.masterTheme,
        frame: s.signalTf,
        action: decision.action,
        reason: decision.reason,
        sharedDetails,
        studies: summaryPanels.filter((p) => p.maValues).map((p) => p.tf + " " + p.maValues.map((v) => v.name + "(" + v.source + ") " + fmt4(v.price)).join(" | ")).join("\n"),
        events: events.slice(-5).map((e) => e.frame + " " + formatIstTimestamp(e.close) + " " + e.message)
      },
      caption: "Image 3 \u2022 Master Summary \u2022 Research"
    });
  }
  for (const chart of charts) {
    chart.market = market;
    const prefix = "629 " + market;
    if (!(chart.caption ?? "").startsWith(prefix)) {
      chart.caption = prefix + "\n" + (chart.caption ?? "");
    }
  }
  if (chartOnly) return { charts };
  const close = histories[s.signalTf]?.findLast((c) => c.ts + RESOLUTION_MS[s.signalTf] <= nowMs)?.ts + RESOLUTION_MS[s.signalTf];
  const delivery = directionDelivery({ vwapReference, rows: histories["15m"], nowMs, settings: s, previous: previousDirection ?? null }) ?? {};
  delivery.directionChanged = false;
  delivery.periodicDue = false;
  events.push(...activeTargetEvents629({ decision, previous: previousPlan, rows: signalRows, settings: s, nowMs }));
  const report = reportParts2({ market, strategies: s.strategies, delivery, decision, charts, events, frame: s.signalTf, nowMs: Number.isFinite(close) ? close : nowMs, details: lines.join("\n"), sharedDetails, textEnabled: s.telegramText });
  const triggers = events.sort((a, b) => a.close - b.close).map((e) => e.frame + " " + formatIstTimestamp(e.close) + " \u2022 " + e.message);
  const fastEvents = events.filter((e) => fastFrames2.includes(e.frame));
  const latest = fastEvents.at(-1);
  const fastSummary = latest ? fastEvents.length + " fast candle event(s) \u2022 " + latest.frame + " " + formatIstTimestamp(latest.close) + " \u2022 " + latest.message : null;
  const eventReports = eventReports629({
    market,
    events,
    charts,
    settings: s,
    nowMs,
    primary: report.silent === false ? primaryCandle629(decision, s.signalTf) : null
  });
  return { eventReports, approvedEvents: approved629Events(events, nowMs), dataReasons, report, decision, missedEntry, nextDirection: delivery?.nextState, muted: quietTime2(s, nowMs), charts, fastCloses, fastSummary, details: s.details, triggered: triggers.length > 0, text: [...s.strategies.length ? [s.strategies.join(" + ")] : [], s.signalTf + " \u2022 " + decision.action, ...triggers, ...lines].join("\n\n") };
}

// src/github/monitorStore.mjs
async function readMonitor2(env) {
  let row;
  try {
    row = await env.CONTROL_DB.prepare("SELECT payload FROM v15_monitor_settings WHERE account='ASSTRADES'").first();
  } catch (e) {
    if (!String(e.message).includes("no such table: v15_monitor_settings")) throw e;
  }
  const raw = row?.payload ?? env.ASSTRADES_ALERT_SETTINGS;
  const input = raw === void 0 ? {} : JSON.parse(raw);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("INVALID_SETTINGS");
  const { alertControlsVersion, ...preferences } = input;
  if (alertControlsVersion !== void 0 && alertControlsVersion !== 1) throw Error("INVALID_SETTINGS");
  const settings = monitorSettings2(JSON.stringify(preferences));
  if (raw !== void 0 && alertControlsVersion !== 1) {
    Object.assign(settings, { markets: ["BTCUSD"], charts: true, hdChart: false, darkChart: false, telegramText: true, summary: false, images: [] });
  }
  settings.every5mStatus = false;
  return settings;
}
async function monitorApi2(request, env) {
  const reply = (data, status = 200) => Response.json(data, { status });
  const db = env.CONTROL_DB;
  if (!db) return reply({ ok: false }, 503);
  if (request.method === "POST") {
    const raw = await request.text();
    if (raw.length > 8192) return reply({ ok: false }, 413);
    let settings, telegram2, mobile2, interval2;
    try {
      const input = JSON.parse(raw);
      interval2 = input.interval;
      if (interval2 !== void 0 && !["5m", "15m"].includes(interval2)) throw Error();
      telegram2 = input.telegram;
      mobile2 = input.mobile;
      if (mobile2 !== void 0 && typeof mobile2 !== "boolean") throw Error();
      if (typeof telegram2 !== "boolean" || !input.settings) throw Error();
      if (!input.settings || typeof input.settings !== "object" || Array.isArray(input.settings)) throw Error();
      const { alertControlsVersion, ...preferences } = input.settings;
      if (alertControlsVersion !== void 0 && alertControlsVersion !== 1) throw Error();
      settings = monitorSettings2(JSON.stringify(preferences));
      const prior = await readMonitor2(env);
      for (const key of Object.keys(prior)) if (!Object.hasOwn(input.settings, key)) settings[key] = prior[key];
      settings.alertControlsVersion = 1;
      settings.every5mStatus = false;
    } catch {
      return reply({ ok: false }, 400);
    }
    await db.batch([
      db.prepare("INSERT INTO v15_monitor_settings(account,payload) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET payload=excluded.payload").bind(JSON.stringify(settings)),
      db.prepare("INSERT INTO v12_notification_settings(account,telegram) VALUES('ASSTRADES',?) ON CONFLICT(account) DO UPDATE SET telegram=excluded.telegram").bind(+telegram2),
      ...interval2 === void 0 ? [] : [db.prepare("UPDATE v10_background_settings SET tf=?,updated_at=? WHERE account='ASSTRADES' AND tf<>?").bind(interval2, Date.now(), interval2)],
      ...mobile2 === void 0 ? [] : [db.prepare("UPDATE v12_notification_settings SET mobile=? WHERE account='ASSTRADES'").bind(+mobile2)]
    ]);
  } else if (request.method !== "GET") return reply({ ok: false }, 405);
  const { telegram, mobile } = await backgroundStore2(db).readNotifications();
  return reply({ ok: true, interval: (await backgroundStore2(db).read()).tf, settings: await readMonitor2(env), telegram, mobile });
}

// src/github/alertOutputPolicy.mjs
var actionableAlert = (action) => ["BUY", "SELL", "EXIT", "SL", "TARGET"].includes(action);
function queuedAlertAction(job) {
  if (actionableAlert(job?.action)) return job.action;
  if (job?.action !== void 0) return null;
  const first = job?.messages?.[0] ?? "";
  const entry = /^SIGNAL ALERT — FRESH (BUY|SELL) — AUTO ORDERS OFF(?:\n|$)/.exec(first);
  if (entry) return entry[1];
  const close = /^TRADE MANAGEMENT ALERT — (EXIT|SL|TARGET) — NOT A NEW ENTRY — AUTO ORDERS OFF(?:\n|$)/.exec(first);
  if (close) return close[1];
  const match = /^\w+:\d+:(EXIT|SL|TARGET)$/.exec(job?.eventKey ?? "");
  return match ? match[1] : null;
}
function enabledAlertPhoto(chart, settings) {
  const field = { 1: "charts", 2: "hdChart", 3: "darkChart" }[chart.pageNumber];
  return field ? settings[field] === true : true;
}

// src/github/telegramOutbox.mjs
var ttl2 = 30 * 6e4;
var active2 = "EXISTS(SELECT 1 FROM v10_background_settings b JOIN v12_notification_settings n ON n.account=b.account WHERE b.account='ASSTRADES' AND b.mode='CLOUD_ACTIVE' AND b.tf=v16_telegram_outbox.tf AND n.automatic=1 AND n.telegram=1)";
async function hasOutbox2(db) {
  return !!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='v16_telegram_outbox'").first();
}
function enqueue2(db, s, report) {
  const key = report.eventKey ?? s.tf + ":" + s.candleTs;
  const id = "ASSTRADES-V10:" + s.market + ":" + key + ":report";
  return db.prepare(`INSERT INTO v16_telegram_outbox(account,id,tf,created,due,state,payload)
 SELECT 'ASSTRADES',?,?,?,?,'READY',? FROM v10_latest_snapshot
 WHERE account='ASSTRADES' AND market=? AND tf=? AND generated_at=?
 ON CONFLICT(id) DO NOTHING`).bind(id, s.tf, s.generatedAt, s.generatedAt, JSON.stringify(report), s.market, s.tf, s.generatedAt);
}
async function drain2(db, transport, now = Date.now(), env = {}) {
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const result = (status) => ({ channel: "telegram", status });
  await run("DELETE FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('DONE','FAILED') AND created<?", now - 864e5);
  await run("UPDATE v16_telegram_outbox SET state='UNCERTAIN',payload='' WHERE account='ASSTRADES' AND state='SENDING' AND due<?", now - 12e4);
  await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND state='READY' AND created<?", now - ttl2);
  const settings = await readMonitor2({ ...env, CONTROL_DB: db });
  if (quietTime2(settings, now)) return result("MUTED");
  if (!settings.markets.length) return result("MUTED");
  const allowed = settings.markets.map(() => "id LIKE ?").join(" OR ");
  const row = await db.prepare(`SELECT * FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state='READY'
  AND due<=? AND (${allowed}) AND ${active2} ORDER BY created LIMIT 1`).bind(now, ...settings.markets.map((m) => "ASSTRADES-V10:" + m + ":%")).first();
  if (!row) return result("EMPTY");
  const { id } = row;
  const job = JSON.parse(row.payload);
  if (!queuedAlertAction(job)) {
    await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=?", id, row.part);
    return result("FAILED");
  }
  const client = telegramClient2(transport);
  if (job.charts?.some((c) => c.market && c.market !== id.split(":")[1])) return result("MARKET_MISMATCH");
  const parts = [...job.messages, ...job.charts];
  if (row.fallback || row.part >= parts.length) {
    await run("UPDATE v16_telegram_outbox SET state='FAILED',payload='' WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=?", id, row.part);
    return result("FAILED");
  }
  let verified = false;
  for (let i = row.part; i < parts.length; i++) {
    const photo = typeof parts[i] !== "string";
    const current = await readMonitor2({ ...env, CONTROL_DB: db });
    if (!current.markets.includes(id.split(":")[1]) || quietTime2(current, now)) return result("MUTED");
    if (photo && !enabledAlertPhoto(parts[i], current) || !photo && current.telegramText === false) {
      const next2 = i + 1, state2 = next2 === parts.length ? "DONE" : "READY";
      const saved2 = await run(`UPDATE v16_telegram_outbox SET state=?,part=?,attempts=0,payload=CASE WHEN ?='READY' THEN payload ELSE '' END
    WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=? AND ${active2}`, state2, next2, state2, id, i);
      if (!saved2.meta.changes) return result("SKIPPED");
      if (state2 === "DONE") return result("DONE");
      continue;
    }
    const claim = await run(`UPDATE v16_telegram_outbox SET state='SENDING',due=? WHERE account='ASSTRADES' AND id=? AND state='READY' AND part=? AND due<=? AND ${active2}`, now, id, i, now);
    if (!claim.meta.changes) return result("SKIPPED");
    let state = "READY", next = i + 1, attempts = 0, due = now;
    try {
      if (!verified) {
        await client.verify();
        verified = true;
      }
      const msg = photo ? await client.photo(parts[i]) : await client.text(cleanTelegramText629(parts[i]));
      if (!confirmed2(msg, photo)) throw Object.assign(Error("NO_RECEIPT"), { uncertain: true });
    } catch (e) {
      if (e.uncertain) state = "UNCERTAIN";
      else if (e.retry && (i !== row.part || row.attempts < 2)) {
        attempts = i === row.part ? row.attempts + 1 : 1;
        next = i;
        due = now + Math.max(3e4 * 2 ** attempts, e.delay || 0);
      } else state = "FAILED";
    }
    if (state === "FAILED" || state === "UNCERTAIN") next = i;
    if (state === "READY" && next >= parts.length) state = "DONE";
    const saved = await run(`UPDATE v16_telegram_outbox SET state=?,part=?,attempts=?,due=?,fallback=0,payload=CASE WHEN ?='READY' THEN payload ELSE '' END
   WHERE account='ASSTRADES' AND id=? AND state='SENDING' AND part=?`, state, next, attempts, due, state, id, i);
    if (!saved.meta.changes) return result("UNCERTAIN");
    if (state !== "READY") return result(state === "DONE" ? "SENT" : state);
    if (next === i) return result("RETRY");
  }
  return result("EMPTY");
}

// src/github/snapshotApi.mjs
async function snapshotApi2(request, env, provider = "GITHUB", expectedGeneration, report) {
  if (!["GITHUB", "CLOUD"].includes(provider)) return Response.json({ ok: false }, { status: 400 });
  const url = new URL(request.url), origin3 = request.headers.get("Origin"), allowed = "https://asstrades-ship-it.github.io";
  const headers = { "Cache-Control": "no-store", "Vary": "Origin" };
  if (origin3 === allowed) headers["Access-Control-Allow-Origin"] = allowed;
  const json = (body, status = 200) => Response.json(body, { status, headers });
  if (origin3 && origin3 !== allowed) return json({ ok: false }, 403);
  if (!env.CONTROL_DB) return json({ ok: false }, 503);
  const db = env.CONTROL_DB;
  try {
    if (request.method === "GET") {
      const tf = url.searchParams.get("tf"), market = url.searchParams.get("market") ?? "BTCUSD";
      if (!MARKETS2.includes(market)) return json({ ok: false }, 400);
      if (!["5m", "15m"].includes(tf)) return json({ ok: false }, 400);
      const checkpoint = url.searchParams.get("checkpoint") === "1";
      if (checkpoint && (env.HYBRID_FREE_MODE !== "true" || typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN)) return json({ ok: false }, 401);
      const row = await db.prepare("SELECT payload FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?" + (checkpoint ? "" : " AND generated_at>=?")).bind(market, tf, ...checkpoint ? [] : [Date.now() - 9e5]).first();
      const stored = row ? JSON.parse(row.payload) : null;
      if (stored?.account !== "ASSTRADES" || stored.market !== market || stored.tf !== tf || stored.autoOrders !== false || stored.researchOnly !== true || stored.liveDelivery !== false)
        return json({ ok: false, error: "WAIT_DATA" }, 404);
      return json(stored);
    }
    if (request.method !== "POST") return json({ ok: false }, 405);
    if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return json({ ok: false }, 401);
    if (env.HYBRID_FREE_MODE === "true" && provider === "GITHUB") {
      const header = request.headers.get("X-Expected-Generation");
      if (header === "null") expectedGeneration = null;
      else if (header && /^\d+$/.test(header) && Number.isSafeInteger(Number(header))) expectedGeneration = Number(header);
      else return json({ ok: false, error: "CHECKPOINT_REQUIRED" }, 400);
    }
    const raw = await request.text();
    if (raw.length > 2e5) return json({ ok: false }, 413);
    const s = JSON.parse(raw), now = Date.now(), span = { "5m": 3e5, "15m": 9e5 }[s.tf];
    if (s.version !== 1 || s.account !== "ASSTRADES" || !MARKETS2.includes(s.market) || !span || s.researchOnly !== true || s.autoOrders !== false || s.liveDelivery !== false || !Number.isFinite(s.price) || !Number.isInteger(s.candleTs) || s.candleTs % span !== 0 || s.candleTs + span > now || now - s.candleTs > span * 3 || !Number.isInteger(s.generatedAt) || s.generatedAt > now || now - s.generatedAt > 9e5) return json({ ok: false, error: "INVALID_SNAPSHOT" }, 400);
    const fields = ["version", "account", "market", "tf", "candleTs", "generatedAt", "price", "marketZone", "signal", "plans", "ranges", "changes", "summary", "mtfSummary", "chart", "researchOnly", "autoOrders", "liveDelivery"];
    if (s.fastCloses) fields.push("fastCloses", "alertState", "entryFrame", "entryChecks", "entryStrategies", "researchPlan", "finalDecision", "directionCheckpoint", "missedEntry");
    const guard = expectedGeneration === void 0 ? "" : ` AND (SELECT generated_at FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?) IS ?`;
    const args = expectedGeneration === void 0 ? [] : [s.market, s.tf, expectedGeneration];
    const payload = JSON.stringify(Object.fromEntries(fields.filter((k) => Object.hasOwn(s, k)).map((k) => [k, s[k]])));
    const publish = db.prepare("INSERT INTO v10_latest_snapshot(account,market,tf,candle_ts,generated_at,payload) SELECT 'ASSTRADES',?,?,?,?,? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?" + guard + " ON CONFLICT(account,market,tf) DO UPDATE SET candle_ts=excluded.candle_ts,generated_at=excluded.generated_at,payload=excluded.payload WHERE excluded.candle_ts>v10_latest_snapshot.candle_ts OR (excluded.candle_ts=v10_latest_snapshot.candle_ts AND excluded.generated_at>v10_latest_snapshot.generated_at)").bind(s.market, s.tf, s.candleTs, s.generatedAt, payload, provider + "_ACTIVE", s.tf, ...args);
    const r = report && provider === "CLOUD" ? (await db.batch([publish, enqueue2(db, s, report)]))[0] : await publish.run();
    return r.meta?.changes === 1 ? json({ ok: true }) : json({ ok: false, error: "STOPPED_OR_STALE" }, 409);
  } catch {
    return json({ ok: false, error: "SNAPSHOT_FAILED" }, 400);
  }
}

// src/github/deliveryLedger.mjs
function deliveryLedger2(db, provider = "GITHUB") {
  if (!["GITHUB", "CLOUD"].includes(provider)) throw Error("INVALID_PROVIDER");
  return {
    async claim(event, tf, now = Date.now()) {
      if (!["telegram", "push"].includes(event.channel) || typeof event.id !== "string" || !MARKETS2.some((m) => event.id.startsWith("ASSTRADES-V10:" + m + ":")) || event.id.length > 512 || !["5m", "15m"].includes(tf)) throw Error("INVALID_EVENT");
      const r = await db.prepare("INSERT OR IGNORE INTO v10_delivery_ledger(account,event_id,channel,state,updated_at) SELECT 'ASSTRADES',?,?,'CLAIMED',? FROM v10_background_settings WHERE account='ASSTRADES' AND mode=? AND tf=?").bind(event.id, event.channel, now, provider + "_ACTIVE", tf).run();
      return r.meta?.changes === 1;
    },
    async finish(event, success, now = Date.now()) {
      const r = await db.prepare("UPDATE v10_delivery_ledger SET state=?,updated_at=? WHERE account='ASSTRADES' AND event_id=? AND channel=? AND state='CLAIMED'").bind(success ? "SENT" : "FAILED", now, event.id, event.channel).run();
      return r.meta?.changes === 1;
    }
  };
}
async function deliverResearchEvents2({ events, tf, ledger, senders, approved: approved2 = false }) {
  if (approved2 !== true) throw Error("DELIVERY_NOT_APPROVED");
  const results = [];
  for (const event of events) {
    const send = senders[event.channel];
    if (typeof send !== "function") continue;
    if (!await ledger.claim(event, tf)) {
      results.push({ channel: event.channel, status: "SKIPPED" });
      continue;
    }
    let success = false, errorCode, telegramDiagnostic;
    try {
      await send(event);
      success = true;
    } catch (e) {
      const status = Number(e?.statusCode);
      errorCode = Number.isInteger(status) && status >= 400 && status <= 599 ? "HTTP_" + status : ["PUSH_REDIRECT", "PUSH_EXPIRED", "PUSH_ENCRYPTION", "VAPID_PAIR_INVALID", "PUSH_NETWORK", "PUSH_TIMEOUT", "INVALID_PUSH_KEYS", "PUSH_TOO_LARGE", "INVALID_PUSH_ENDPOINT", "TELEGRAM_DESTINATION_MISMATCH", "INVALID_PUSH_EVENT", "INVALID_EVENT", "BOT_ISOLATION", "INVALID_MESSAGE", "TELEGRAM_HTTP_FAILURE", "TELEGRAM_REJECTED"].includes(e?.message) ? e.message : "TRANSPORT_ERROR";
      const d = e?.telegramDiagnostic;
      if (event.channel === "telegram" && ["getMe", "sendMessage", "sendPhoto"].includes(d?.method)) {
        telegramDiagnostic = { method: d.method, reason: ["NETWORK_OR_RESPONSE_FAILURE", "RATE_LIMIT", "SERVER_FAILURE", "REJECTED", "PHOTO_UNCONFIRMED_OR_RENDER_FAILURE", "IMAGE_PROCESSING", "RENDER_FAILURE"].includes(d.reason) ? d.reason : "UNCONFIRMED", ...Number.isInteger(d.httpStatus) ? { httpStatus: d.httpStatus } : {}, ...Number.isInteger(d.apiCode) ? { apiCode: d.apiCode } : {} };
      }
    }
    await ledger.finish(event, success);
    results.push({ channel: event.channel, status: success ? "SENT" : "FAILED", ...event.telegramParts ? { telegramParts: event.telegramParts } : {}, ...!success ? { errorCode, ...telegramDiagnostic ? { telegramDiagnostic } : {} } : {} });
  }
  return results;
}

// src/github/deliveryApi.mjs
async function deliveryApi2(request, env) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "POST") return reply({ ok: false }, 405);
  if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return reply({ ok: false }, 401);
  if (!env.CONTROL_DB) return reply({ ok: false }, 503);
  try {
    const raw = await request.text();
    if (raw.length > 2048) return reply({ ok: false }, 413);
    const b = JSON.parse(raw);
    if (env.HYBRID_FREE_MODE === "true") {
      const entry = typeof b.id === "string" && b.id.match(/^ASSTRADES-V10:([A-Z0-9]+USD):ENTRY:(5m|15m):(\d+):(BUY|SELL|EXIT|SL|TARGET):(telegram|push)$/);
      const research = typeof b.id === "string" && b.id.match(/^ASSTRADES-V10:([A-Z0-9]+USD):(1m|3m|5m|15m|30m|1h|2h|4h|6h|1d):(\d+):EVENTS:(telegram)$/);
      const market = entry?.[1] ?? research?.[1], frame = entry?.[2] ?? research?.[2];
      const stamp = Number(entry?.[3] ?? research?.[3]), channel = entry?.[5] ?? research?.[4];
      const span = RESOLUTION_MS[frame];
      if (!market || !MARKETS2.includes(market) || channel !== b.channel || !span || !Number.isSafeInteger(stamp) || stamp <= 0 || stamp % span) return reply({ ok: false }, 400);
      const ledger2 = deliveryLedger2(env.CONTROL_DB), event2 = { id: b.id, channel: b.channel }, path2 = new URL(request.url).pathname;
      if (path2.endsWith("/claim")) {
        const close = research ? stamp + span : stamp, now = Date.now();
        if (!Number.isSafeInteger(close) || close % span || close > now || now - close > 6e5 || !["5m", "15m"].includes(b.tf)) return reply({ ok: false }, 400);
        const store = backgroundStore2(env.CONTROL_DB), settings = await store.read();
        const channels = notificationChannels2(settings, await store.readNotifications(), "GITHUB");
        const selected = await readMonitor2(env);
        if (settings.tf !== b.tf || !selected.markets.includes(market) || !(b.channel === "telegram" ? channels.telegram : channels.mobile)) return reply({ ok: true, claimed: false });
        return reply({ ok: true, claimed: await ledger2.claim(event2, b.tf) });
      }
      if (path2.endsWith("/finish") && typeof b.success === "boolean") return reply({ ok: true, finished: await ledger2.finish(event2, b.success) });
      return reply({ ok: false }, 400);
    }
    const match = typeof b.id === "string" && b.id.match(/^ASSTRADES-V10:BTCUSD:(5m|15m):(\d+):(BUY|SELL|WAIT|MIXED|CHOPPY|EXIT|TARGET|SL):(telegram|push)$/);
    if (!match || match[4] !== b.channel) return reply({ ok: false }, 400);
    const event = { id: b.id, channel: b.channel }, ledger = deliveryLedger2(env.CONTROL_DB), path = new URL(request.url).pathname;
    if (path.endsWith("/claim")) {
      if (b.tf !== match[1] || Math.abs(Date.now() - Number(match[2])) > 36e5) return reply({ ok: false }, 400);
      return reply({ ok: true, claimed: await ledger.claim(event, b.tf) });
    }
    if (path.endsWith("/finish") && typeof b.success === "boolean") return reply({ ok: true, finished: await ledger.finish(event, b.success) });
    return reply({ ok: false }, 400);
  } catch {
    return reply({ ok: false }, 400);
  }
}

// src/github/mtfAlertScanner.mjs
function formatMtfEvent2(e) {
  const f = (n) => Number.isFinite(n) ? n.toFixed(2) : "Unavailable";
  const names = { wma12: "WMA12", wma144: "WMA144", ema21: "EMA21", ema50: "EMA50", ema200: "EMA200", dailyVwap: "VWAP" };
  return ["ASSTRADES PRO | " + e.market + " | " + e.tf, new Date(e.ts + RESOLUTION_MS[e.tf]).toLocaleString("en-GB", { timeZone: "Asia/Kolkata" }) + " IST (closed)", e.pair ? names[e.pair[0]] + " crossed " + e.direction + " " + names[e.pair[1]] : e.previousStatus + " \u2192 " + e.status, "Price: USD " + f(e.price), ...e.pair ? e.pair.map((p, i) => names[p] + ": " + f(e.values[i])) : ["WMA12: " + f(e.wma12), "EMA21: " + f(e.ema21)], "Entry: WAIT \u2014 independent indicator event"].join("\n");
}

// src/engine/dashboardSnapshot.mjs
function dashboardSnapshot2(candles, { tf = "15m", market = "BTCUSD", mtf = {} } = {}) {
  if (candles.length < 200) throw Error("INSUFFICIENT_WARMUP");
  const b = computeIndicatorBundle2(candles), i = candles.length - 1, c = candles[i], p = candles[i - 1];
  const high = calcWma2(candles.map((x) => x.high), 12), low = calcWma2(candles.map((x) => x.low), 12);
  const ma = { WMA12H: high[i], WMA12: b.wma12[i], WMA12L: low[i], WMA144: b.wma144[i], EMA21: b.ema21[i], EMA50: b.ema50[i], EMA200: b.ema200[i], VWAP: b.dailyVwap[i] };
  const orb = b.orbByIndex[i], signal = evaluateStrategySignal2("S01", { i, candles, ...b, orb });
  const zone = evaluateMaZone2(c.close, b.wma12[i], b.ema21[i]), atr = b.atr14[i], risk = atr * 1.5;
  const side = signal.action === "BUY" && zone.allowedSide === "LONG" ? 1 : signal.action === "SELL" && zone.allowedSide === "SHORT" ? -1 : 0;
  return { account: "ASSTRADES", researchOnly: true, autoOrders: false, telegramLive: false, market, tf, candle: c, previousHigh: p.high, previousLow: p.low, ma, direction: Object.fromEntries(Object.entries(ma).map(([k, v]) => [k, !Number.isFinite(v) ? "UNAVAILABLE" : c.close > v ? "ABOVE" : c.close < v ? "BELOW" : "AT"])), zone, signal, orb: orb ? { ...orb, mid: (orb.high + orb.low) / 2 } : null, rsi: b.rsi14[i], adx: b.adx14[i], atr, volume: c.volume, volumeSma20: b.volSma20[i], volumeRatio: b.volSma20[i] > 0 ? c.volume / b.volSma20[i] : null, mtf, plan: side && risk > 0 ? { status: "RESEARCH_CANDIDATE", entry: c.close, sl: c.close - side * risk, targets: [1, 2, 3, 5].map((r) => c.close + side * risk * r), exit: "Opposite completed WMA12 crossover" } : { status: "WAIT", entry: null, sl: null, targets: [] }, series: { ...b, wma12High: high, wma12Low: low } };
}
function heikinAshi2(candles) {
  let prev;
  return candles.map((c) => {
    const close = (c.open + c.high + c.low + c.close) / 4, open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    return prev = { ...c, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close) };
  });
}

// src/github/dashboardText.mjs
function dashboardText2(d) {
  if (d.account !== "ASSTRADES" || d.researchOnly !== true || d.autoOrders !== false || d.telegramLive !== false) throw Error("SAFETY_LOCK");
  const f = (v) => Number.isFinite(v) ? v.toFixed(2) : "Unavailable";
  const c = d.candle, p = d.plan, o = d.orb;
  const status = p.status !== "WAIT" ? d.signal.action : Number.isFinite(d.adx) && d.adx < 20 ? "CHOPPY" : String(d.zone.state).includes("MIXED") ? "MIXED" : "WAIT";
  const icons = { BUY: "\u{1F7E2}", SELL: "\u{1F534}", CHOPPY: "\u{1F7E1}", MIXED: "\u{1F7E0}", WAIT: "\u26AA" };
  const lines = ["ASSTRADES | DELTA MONITOR PRO V10", d.market + " | " + d.tf + " | " + new Date(c.ts).toLocaleString("en-GB", { timeZone: "Asia/Kolkata" }) + " IST (candle open)", "FINAL STATUS: " + icons[status] + " " + status + " | " + d.zone.state, "ENTRY DECISION: " + (p.status === "WAIT" ? "WAIT" : d.signal.action), "WMA12 candidate: " + d.signal.action + " | " + d.signal.reason, "\u{1F4B0} PRICE (completed candle close): USD " + f(c.close), "OHLC: " + [c.open, c.high, c.low, c.close].map(f).join(" / "), "Previous H/L: " + f(d.previousHigh) + " / " + f(d.previousLow), "MA DIRECTION", ...Object.entries(d.ma).map(([k, v]) => k + " " + f(v) + " | " + d.direction[k]), "RSI " + f(d.rsi) + " | ADX " + f(d.adx) + " | ATR " + f(d.atr), "Volume " + f(d.volume) + " | SMA20 " + f(d.volumeSma20) + " | Ratio " + f(d.volumeRatio) + "x", "ORB 1H H/M/L: " + (o ? [o.high, o.mid, o.low].map(f).join(" / ") : "Unavailable"), "MTF ATR / approximate range", ...["5m", "15m", "30m", "1h", "4h", "1d"].map((tf) => {
    const m = d.mtf[tf];
    return tf + ": " + (m ? f(m.atr) + " | " + f(m.low) + " - " + f(m.high) : "Unavailable");
  }), "TRADE PLAN: " + p.status, ...p.status === "WAIT" ? ["Entry / SL / Targets: Not authorized"] : ["Entry " + f(p.entry) + " | SL " + f(p.sl), ...p.targets.map((v, i) => "Target " + [1, 2, 3, 5][i] + "R: " + f(v))], p.exit || "No confirmed entry", "Research only | No orders | Live delivery OFF"];
  return lines.join("\n");
}

// src/github/combinedPreview.mjs
async function combinedPreview2({ market = "BTCUSD", tf = "15m", chartType = "candle", preferences = {}, monitorOptions, lastCloses, previousPlan, previousDirection, previousMissed, manualStatus = false, eventTimeCharts = false, fetchFn = fetch, nowMs = Date.now() } = {}) {
  if (!["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "XAUTUSD", "SLVONUSD", "OILUSD"].includes(market) || !["5m", "15m", "30m", "1h"].includes(tf) || !["candle", "ha"].includes(chartType)) throw Error("INVALID_SETTINGS");
  const referenceRows = [], dataReasons = {}, vwapHistory = /* @__PURE__ */ new Map();
  const load = (t) => loadCompletedCandles2(t, { market, fetchFn, nowMs, referenceRows, vwapHistory });
  const candles = await load(tf), mtf = {}, histories = { [tf]: candles };
  for (const t of STATUS_TFS2) {
    try {
      histories[t] = t === tf ? candles : await load(t);
    } catch (e) {
      dataReasons[t] = e.waitReason ?? "CANDLE SOURCE UNAVAILABLE";
      mtf[t] = null;
    }
  }
  const vwapReference = commonVwap2(referenceRows, nowMs);
  const bundles = /* @__PURE__ */ new Map(), overlaysByFrame = /* @__PURE__ */ new Map();
  function frameOverlays(t) {
    if (!overlaysByFrame.has(t)) overlaysByFrame.set(t, hlcOverlays2(histories[t], projected(t), { span: RESOLUTION_MS[t], sessionRows: vwapHistory.get(t) }));
    return overlaysByFrame.get(t);
  }
  function projected(t) {
    if (!bundles.has(t)) bundles.set(t, applyCommonVwap2(computeIndicatorBundle2(histories[t], { projectAnchors: true }), vwapReference, histories[t], RESOLUTION_MS[t], nowMs));
    return bundles.get(t);
  }
  for (const t of STATUS_TFS2) {
    const c = histories[t];
    if (!c) continue;
    const atr = (t === tf ? calcAtr2(c) : projected(t).atr14).at(-1), price = c.at(-1).close;
    mtf[t] = { atr, low: price - atr, high: price + atr };
  }
  const snapshot = dashboardSnapshot2(candles, { market, tf, mtf });
  applyCommonVwap2(snapshot.series, vwapReference, candles, RESOLUTION_MS[tf], nowMs);
  bundles.set(tf, snapshot.series);
  snapshot.ma.VWAP = snapshot.series.dailyVwap.at(-1);
  const level = snapshot.ma.VWAP;
  snapshot.direction.VWAP = !Number.isFinite(level) ? "UNAVAILABLE" : snapshot.candle.close > level ? "ABOVE" : snapshot.candle.close < level ? "BELOW" : "AT";
  const { levels: rawLevels, missing } = collectMaLevels2(histories, nowMs, frameOverlays);
  const levels = rawLevels.flatMap((level2) => {
    if (level2.indicator !== "VWAP_STANDARD") return [level2];
    const price = projected(level2.tf).dailyVwap.at(-1);
    return Number.isFinite(price) ? [{ ...level2, price }] : [];
  });
  const plans = independentEntries2(candles, tf, nowMs, frameOverlays(tf)).map((e) => ({ ...e, ...smartMaPlan2({ ...e, atr: snapshot.atr, levels, missing }) }));
  const statusLines = STATUS_TFS2.map((t) => {
    const s = timeframeStatus2(histories[t], t, nowMs);
    return t + ": " + (s ? s.status + " | " + s.price.toFixed(2) : "WAIT DATA");
  });
  const changes = STATUS_TFS2.flatMap((t) => {
    const h = histories[t];
    if (!h) return [];
    const s = timeframeStatus2(h, t, nowMs), p = timeframeStatus2(h.slice(0, -1), t, nowMs - RESOLUTION_MS[t]);
    return [statusTransition2(market, p, s), ...crossoversAt2(market, t, h, projected(t), h.length - 1)].filter(Boolean);
  });
  const entryMarket = timeframeStatus2(candles, tf, nowMs)?.status ?? "WAIT DATA";
  const ranges = STATUS_TFS2.flatMap((t) => {
    const h = histories[t], s = timeframeStatus2(h, t, nowMs);
    if (!s || !h) return [];
    const ma = Object.fromEntries(Object.entries(frameOverlays(t)).filter(([k]) => ["WMA12C", "WMA144C", "EMA21C", "EMA50C", "EMA200C", "VWAP_STANDARD"].includes(k)).map(([k, v]) => [k, v.values.at(-1)]));
    const r = waitRange2({ status: s.status, candles: h, ma, tf: t });
    return r ? [r] : [];
  });
  const planLines = ["WMA12C", "EMA21C"].map((k) => {
    const p = plans.find((x) => x.strategy === k);
    return p ? k + " " + p.side + " | Market " + entryMarket + " | Decision " + (["CHOPPY", "MIXED", "WAIT DATA"].includes(entryMarket) || p.status !== "RESEARCH_CANDIDATE" ? "WAIT" : "RESEARCH CANDIDATE") + " | Candidate plan " + p.status + " | Entry " + p.entry.toFixed(2) + " | SL " + p.sl.toFixed(2) + " | " + p.fixed.map((x) => x.rr + "R " + x.price.toFixed(2)).join(" | ") + " | Next MA " + (p.nearestObstacle ? p.nearestObstacle.tf + " " + p.nearestObstacle.indicator + " " + p.nearestObstacle.price.toFixed(2) : "Unavailable") : k + ": WAIT \u2014 no fresh crossover | Market " + entryMarket;
  });
  const overlays = overlayPreferences2(frameOverlays(tf), preferences);
  const hlcText = Object.entries(overlays).filter(([, v]) => v.enabled).map(([k, v]) => {
    const n = v.values.at(-1);
    return k + " " + (Number.isFinite(n) ? n.toFixed(2) + " | " + (snapshot.candle.close > n ? "ABOVE" : snapshot.candle.close < n ? "BELOW" : "AT") : "Unavailable");
  }).join("\n");
  const baseDecision = strategyDecision2(plans, entryMarket);
  let monitorDecision = baseDecision;
  const frame = monitorOptions?.signalTf;
  if (frame && frame !== tf && !monitorOptions.strategies?.length && histories[frame]) {
    const rows = histories[frame], atr = mtf[frame]?.atr;
    const entries = independentEntries2(rows, frame, nowMs, frameOverlays(frame)).map((e) => ({ ...e, ...smartMaPlan2({ ...e, atr, levels, missing }) }));
    monitorDecision = { ...strategyDecision2(entries, timeframeStatus2(rows, frame, nowMs)?.status ?? "WAIT DATA"), frame };
  }
  const monitor = monitorOptions ? telegramMonitor2({ dataReasons, market, bundles, overlaysByFrame, vwapReference, histories, changes, nowMs, tf, lastCloses, previousPlan, previousDirection, previousMissed, manualStatus, baseDecision: monitorDecision, settings: monitorOptions }) : null;
  if (eventTimeCharts && monitor) {
    const cache = /* @__PURE__ */ new Map();
    const chartAt = (close, decision = null) => {
      if (!Number.isSafeInteger(close) || close > nowMs) return [];
      const key = close + ":" + (decision?.action ?? "research");
      if (cache.has(key)) return cache.get(key);
      const sliced = Object.fromEntries(Object.entries(histories).filter(([frame2, rows]) => Array.isArray(rows)).map(([frame2, rows]) => [frame2, rows.filter((r) => r.ts + RESOLUTION_MS[frame2] <= close)]));
      const ref = commonVwap2(referenceRows, close), eventBundles = /* @__PURE__ */ new Map(), eventOverlays = /* @__PURE__ */ new Map();
      for (const [frame2, rows] of Object.entries(sliced)) {
        if (rows.length < 200) continue;
        const span = RESOLUTION_MS[frame2], bundle = applyCommonVwap2(computeIndicatorBundle2(rows, { projectAnchors: true }), ref, rows, span, close);
        eventBundles.set(frame2, bundle);
        eventOverlays.set(frame2, hlcOverlays2(rows, bundle, { span, sessionRows: vwapHistory.get(frame2)?.filter((r) => r.ts + span <= close) }));
      }
      const prior = previousPlan?.closed <= close ? previousPlan : null;
      const checkpoints = Object.fromEntries(Object.entries(lastCloses ?? {}).map(([f, t]) => [f, Math.min(t, close - (RESOLUTION_MS[f] ?? 0))]));
      const result = telegramMonitor2({ market, nowMs: close, tf, settings: monitorOptions, histories: sliced, changes: [], lastCloses: checkpoints, previousPlan: prior, bundles: eventBundles, overlaysByFrame: eventOverlays, vwapReference: ref, chartOnly: true, chartDecision: decision });
      const pages = result.charts.filter((p) => [...p.panels ?? [], ...p.summary ?? []].every((panel) => panel.missing === true || Number.isSafeInteger(panel.closedAt) && panel.closedAt <= close && (panel.candles ?? []).every((c) => c.ts + RESOLUTION_MS[panel.tf] <= close)));
      cache.set(key, pages);
      return pages;
    };
    const reframe = (report, close, decision = null) => {
      if (!report?.charts?.length) return;
      let pages;
      try {
        pages = chartAt(close, decision);
      } catch {
        console.warn("629_EVENT_TIME_CHART_UNAVAILABLE");
        pages = [];
      }
      report.charts = report.charts.flatMap((old) => {
        const page = pages.find((p) => p.pageNumber === old.pageNumber);
        if (!page) return [];
        const lines = String(old.caption ?? "").split("\n");
        const heading = lines.slice(0, 2);
        const eventNotes = lines.slice(2).filter((x) => !x.startsWith("Chart:") && !x.startsWith("629 " + market) && !x.startsWith("Image ") && !x.includes("WAIT DATA"));
        return [{ ...page, eventSnapshotClose: close, caption: [...heading, "Chart snapshot: " + formatIstTimestamp(close) + " (event-time)", ...eventNotes, page.caption].filter(Boolean).join("\n").slice(0, 1e3) }];
      });
      if (!report.charts.length && !report.messages?.length) report.silent = true;
    };
    const d = monitor.decision;
    reframe(monitor.report, d.closed ?? d.completedPlan?.closed ?? d.plan?.closed, d);
    for (const report of monitor.eventReports ?? []) reframe(report, report.eventClose);
  }
  return { ...monitor ? { monitor } : {}, snapshot, plans, changes, ranges, finalDecision: baseDecision, mtfText: ["MTF STATUS", ...statusLines, "WAIT RANGE DETAILS", ...ranges.map(formatWaitRange2), "INDEPENDENT ENTRY PLANS", ...planLines, "LATEST CANDLE CHANGES", ...changes.map(formatMtfEvent2)].join("\n"), text: dashboardText2(snapshot) + "\nENABLED HLC OVERLAYS\n" + hlcText, chart: { overlays: Object.fromEntries(Object.entries(overlays).map(([k, v]) => [k, { ...v, values: v.values.slice(-60) }])), type: chartType, candles: (chartType === "ha" ? heikinAshi2(candles) : candles).slice(-60), series: Object.fromEntries(Object.entries(snapshot.series).map(([k, v]) => [k, v.slice(-60)])) }, liveDelivery: false };
}
function addCompletedBar2(history, candle, end, span) {
  const numeric = (v) => (typeof v === "number" || typeof v === "string" && v.trim()) && Number.isFinite(Number(v));
  const ts = Number(candle?.time) * 1e3;
  if (!numeric(candle?.time) || !Number.isSafeInteger(ts) || ts <= 0 || ts % span || ts > end)
    throw Error("INVALID_OR_STALE_HISTORY");
  if (ts === end) return;
  const fields = ["open", "high", "low", "close", "volume"];
  const prior = history.get(ts);
  if (candle.synthetic || candle.mock || candle.random || ["mock", "synthetic"].includes(candle.source) || fields.some((k) => !numeric(candle[k]) || prior && prior[k] !== Number(candle[k])))
    throw Error("INVALID_OR_STALE_HISTORY");
  const row = { ts };
  for (const key of fields) row[key] = Number(candle[key]);
  if (row.low <= 0 || row.low > Math.min(row.open, row.close) || row.high < Math.max(row.open, row.close) || row.volume < 0)
    throw Error("INVALID_OR_STALE_HISTORY");
  history.set(ts, row);
}
async function loadCompletedCandles2(t, { market = "BTCUSD", fetchFn = fetch, nowMs = Date.now(), referenceRows, vwapHistory } = {}) {
  const span = RESOLUTION_MS[t];
  if (!span) throw Error("UNSUPPORTED_TF");
  const end = Math.floor(nowMs / span) * span;
  const minimum = t === "5m" && referenceRows ? 576 : 500;
  const count = vwapHistory ? historyBarsForVwap(span, end, minimum) : minimum;
  const u = new URL("https://api.india.delta.exchange/v2/history/candles");
  for (const [k, v] of Object.entries({ symbol: market, resolution: t, start: (end - count * span) / 1e3, end: end / 1e3 })) u.searchParams.set(k, v);
  const r = await fetchFn(u.toString(), { headers: { Accept: "application/json", "User-Agent": "ASSTRADES-Delta-Monitor/14.0" }, signal: AbortSignal.timeout(12e3) });
  if (!r.ok) throw Error("UPSTREAM_HTTP_" + r.status);
  let body;
  try {
    body = await r.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("INVALID_OR_STALE_HISTORY", { cause: error });
  }
  if (body?.success !== true || !Array.isArray(body.result)) throw Error("INVALID_OR_STALE_HISTORY");
  const history = /* @__PURE__ */ new Map();
  if (body.symbol != null && body.symbol !== market) throw Error("MARKET_MISMATCH");
  for (const candle of body.result) {
    if (candle?.symbol != null && candle.symbol !== market) throw Error("MARKET_MISMATCH");
    addCompletedBar2(history, candle, end, span);
  }
  const rows = [...history.values()].sort((a, b) => a.ts - b.ts);
  const d = validateCandles(rows.slice(-minimum), { timeframe: t, nowMs });
  if (!d.ok || d.candles.length < 200 || d.candles.at(-1).ts !== end - span)
    throw Object.assign(Error("INVALID_OR_STALE_HISTORY"), { waitReason: historyWait092(rows, span, end) ?? "INVALID OHLCV" });
  if (t === "5m" && referenceRows) referenceRows.push(...d.candles);
  if (vwapHistory && count > minimum) vwapHistory.set(t, rows);
  return d.candles.slice(-500);
}

// src/github/workerWebPush.mjs
var enc4 = new TextEncoder();
var bytes2 = (s) => enc4.encode(s);
var concat2 = (...parts) => {
  const a = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    a.set(p, i);
    i += p.length;
  }
  return a;
};
var decode2 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
var encode2 = (a) => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
async function derive2(secret, salt, info, length) {
  const k = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, length * 8));
}
function workerWebPush2(env, { fetchFn = fetch } = {}) {
  return async (subscription, payload, { TTL = 120 } = {}) => {
    let stage = "INVALID_PUSH_ENDPOINT";
    try {
      const endpoint = new URL(subscription.endpoint);
      if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.port || endpoint.hash || endpoint.pathname === "/" || !["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(endpoint.hostname)) throw Error("INVALID_PUSH_ENDPOINT");
      if (subscription.expirationTime != null && !(Number(subscription.expirationTime) > Date.now())) throw Error("PUSH_EXPIRED");
      stage = "INVALID_PUSH_KEYS";
      const ua = decode2(subscription.keys.p256dh), auth = decode2(subscription.keys.auth), pub = decode2(env.VAPID_PUBLIC_KEY.trim()), priv = decode2(env.VAPID_PRIVATE_KEY.trim());
      if (ua.length !== 65 || auth.length !== 16 || pub.length !== 65 || priv.length !== 32) throw Error("INVALID_PUSH_KEYS");
      const data = bytes2(payload);
      if (data.length > 3993) throw Error("PUSH_TOO_LARGE");
      const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const server = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
      const receiver = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
      stage = "PUSH_ENCRYPTION";
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: receiver }, pair.privateKey, 256));
      const ikm = await derive2(shared, auth, concat2(bytes2("WebPush: info\0"), ua, server), 32);
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await derive2(ikm, salt, bytes2("Content-Encoding: aes128gcm\0"), 16);
      const nonce = await derive2(ikm, salt, bytes2("Content-Encoding: nonce\0"), 12);
      const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
      const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat2(data, new Uint8Array([2]))));
      const header = concat2(salt, new Uint8Array([0, 0, 16, 0, 65]), server);
      stage = "VAPID_PAIR_INVALID";
      const signing = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: encode2(pub.slice(1, 33)), y: encode2(pub.slice(33)), d: encode2(priv), ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
      const jwt = encode2(bytes2(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." + encode2(bytes2(JSON.stringify({ aud: endpoint.origin, exp: Math.floor(Date.now() / 1e3) + 3600, sub: "https://asstrades-ship-it.github.io/629/" })));
      const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signing, bytes2(jwt));
      const verifier = await crypto.subtle.importKey("raw", pub, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, sig, bytes2(jwt))) throw Error(stage);
      stage = "PUSH_NETWORK";
      const r = await fetchFn(endpoint.href, { method: "POST", redirect: "manual", headers: { Authorization: "vapid t=" + jwt + "." + encode2(sig) + ", k=" + encode2(pub), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(Math.max(0, Math.min(3600, Number(TTL) || 120))) }, body: concat2(header, ciphertext), signal: AbortSignal.timeout(15e3) });
      if (r.status >= 300 && r.status < 400) throw Error("PUSH_REDIRECT");
      if (!r.ok) throw Object.assign(Error("PUSH_HTTP_" + r.status), { statusCode: r.status });
    } catch (e) {
      if (stage === "PUSH_NETWORK" && Number.isInteger(e.statusCode) && e.statusCode >= 400 && e.statusCode <= 599)
        throw Object.assign(Error("PUSH_HTTP_" + e.statusCode), { statusCode: e.statusCode });
      if (stage === "PUSH_NETWORK" && ["AbortError", "TimeoutError"].includes(e.name)) throw Error("PUSH_TIMEOUT");
      throw Error(["PUSH_EXPIRED", "PUSH_TOO_LARGE", "PUSH_REDIRECT"].includes(e.message) ? e.message : stage);
    }
  };
}

// src/github/remotePushSubscription.mjs
async function loadResearchPushSubscription2({ baseUrl, token, fetchFn = fetch } = {}) {
  const u = new URL(baseUrl);
  if (u.origin !== "https://629.asstrades.workers.dev" || u.pathname !== "/" || u.search || u.hash || u.username || u.password || typeof token !== "string" || token.length < 32) throw Error("INVALID_CONTROL_CONFIG");
  const r = await fetchFn(u.origin + "/background/push-subscription/transport", { headers: { Authorization: "Bearer " + token }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(1e4) });
  if (!r.ok) throw Error("PUSH_CONFIG_HTTP_" + r.status);
  const b = await r.json();
  if (b.ok !== true || b.account !== "ASSTRADES") throw Error("PUSH_ACCOUNT_MISMATCH");
  if (b.enabled !== true) return { subscription: null, reason: "PUSH_DISABLED" };
  const s = b.subscription;
  if (!s?.endpoint || !s.keys?.p256dh || !s.keys?.auth) throw Error("PUSH_CONFIG_INVALID");
  const endpoint = new URL(s.endpoint);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.port || endpoint.hash || !["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(endpoint.hostname)) throw Error("PUSH_ENDPOINT_INVALID");
  return { subscription: s, reason: "PUSH_READY" };
}

// src/github/cloudTransport.mjs
async function cloudTransport2(env, channels, { sendNotification, fetchFn = fetch, loadSubscription = loadResearchPushSubscription2 } = {}) {
  const transport = { fetchFn, unavailable: {} };
  if (!sendNotification && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) sendNotification = workerWebPush2(env, { fetchFn });
  if (channels.telegram) {
    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
      transport.botToken = env.TELEGRAM_BOT_TOKEN;
      transport.chatId = env.TELEGRAM_CHAT_ID;
      transport.renderChart = workerChartPng2;
    } else transport.unavailable.telegram = "TELEGRAM_NOT_CONFIGURED";
  }
  if (channels.mobile) {
    if (typeof sendNotification !== "function") transport.unavailable.push = "PUSH_TRANSPORT_NOT_READY";
    else try {
      const result = await loadSubscription({ baseUrl: "https://629.asstrades.workers.dev/", token: env.CONTROL_TOKEN, fetchFn });
      if (!result.subscription) throw Error("PUSH_SUBSCRIPTION_NOT_READY");
      transport.subscription = result.subscription;
      transport.sendNotification = sendNotification;
    } catch {
      transport.unavailable.push = "PUSH_SUBSCRIPTION_NOT_READY";
    }
  }
  return transport;
}

// src/github/deliverySenders.mjs
function createDeliverySenders2({ botToken, chatId, subscription, sendNotification, renderChart, chart, charts, testMode = false, entryDelivery = false, compactDelivery = false, fetchFn = fetch, sleep } = {}) {
  const senders = {};
  if (botToken && chatId) {
    const client = telegramClient2({ botToken, chatId, fetchFn, renderChart, entryRetry: entryDelivery, compactRetry: compactDelivery, sleep });
    senders.telegram = async (event) => {
      if (event.channel !== "telegram" || !MARKETS2.some((m) => event.id.startsWith("ASSTRADES-V10:" + m + ":")) || !Array.isArray(event.messages) || !event.messages.length && !charts?.length) throw Error("INVALID_EVENT");
      const testing = testMode || event.messages.some((m) => typeof m === "string" && m.startsWith("RESEARCH TEST"));
      if (charts?.length && typeof renderChart !== "function") throw Error("INVALID_EVENT");
      const frames = typeof renderChart === "function" ? charts ?? (chart ? [chart] : []) : [];
      const parts = compactDelivery ? { text: event.messages.map((_, i) => ({ part: i + 1, status: "PENDING" })), images: frames.map((frame, i) => ({ part: i + 1, page: frame.pageNumber ?? 1, status: "PENDING" })) } : null;
      if (parts) event.telegramParts = parts;
      const record = async (part, request, photo = false) => {
        try {
          const receipt = await request();
          if (!confirmed2(receipt, photo)) throw Object.assign(Error(photo ? "PHOTO_UNCONFIRMED" : "TEXT_UNCONFIRMED"), { uncertain: true, telegramDiagnostic: { method: photo ? "sendPhoto" : "sendMessage", reason: "UNCONFIRMED" } });
          if (part) part.status = "SENT";
          return receipt;
        } catch (error) {
          if (part) part.status = error.uncertain ? "UNCERTAIN" : "FAILED";
          throw error;
        }
      };
      await client.verify();
      for (const [i, message] of event.messages.entries()) {
        const allowed = /^(?:RESEARCH TEST — NOT A LIVE SIGNAL|AUTOMATIC RESEARCH — NOT A LIVE SIGNAL|SIGNAL ALERT — FRESH (?:BUY|SELL) — AUTO ORDERS OFF|TRADE MANAGEMENT ALERT — (?:EXIT|SL|TARGET) — NOT A NEW ENTRY — AUTO ORDERS OFF)/;
        const compactHeading = /^(?:TRADE MANAGEMENT ALERT|MARKET UPDATE) — NOT A NEW ENTRY — AUTO ORDERS OFF(?:\n|$)/;
        if (typeof message !== "string" || !allowed.test(message) && !(compactDelivery && compactHeading.test(message)) || message.length > 4096) throw Error("INVALID_MESSAGE");
        await record(parts?.text[i], () => client.text(testing ? message.replace(/^AUTOMATIC RESEARCH/, "RESEARCH TEST") : cleanTelegramText629(message)));
      }
      let failed = false;
      for (const [i, frame] of frames.entries()) {
        try {
          const msg = await record(parts?.images[i], () => client.photo(testing ? { ...frame, historicalTest: true, caption: ("TEST \u2022 " + (frame.caption ?? "")).slice(0, 1e3) } : frame), true);
          event.receipts?.push(msg.message_id);
        } catch (error) {
          if (entryDelivery || compactDelivery) {
            if (!error.telegramDiagnostic) error.telegramDiagnostic = { method: "sendPhoto", reason: "PHOTO_UNCONFIRMED_OR_RENDER_FAILURE" };
            throw error;
          }
          if (event.receipts) throw Error("PHOTO_FAILED");
          failed = true;
        }
      }
      if (failed) throw Error("PHOTO_FAILED");
    };
  }
  if (subscription && typeof sendNotification === "function") {
    senders.push = async (event) => {
      if (event.channel !== "push" || !event.id.startsWith("ASSTRADES-V10:BTCUSD:") || !/^ASSTRADES (?:V(?:10|11) TEST|V12 AUTO RESEARCH) \|/.test(event.payload?.title ?? "") || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) throw Error("INVALID_PUSH_EVENT");
      await sendNotification(subscription, JSON.stringify(event.payload), { TTL: 120 });
    };
  }
  return senders;
}

// src/github/manualReports.mjs
function reportLevels2(rows) {
  const current = rows.at(-1), previous = rows.at(-2);
  const range = (window) => ({
    support: Math.min(...window.map((c) => c.low)),
    resistance: Math.max(...window.map((c) => c.high))
  });
  const prior = range(rows.slice(-22, -2));
  const { support, resistance } = range(rows.slice(-21, -1));
  if (previous.close > prior.resistance && current.low <= prior.resistance && current.close > prior.resistance)
    return { ...prior, event: "Resistance retested and held" };
  if (previous.close < prior.support && current.high >= prior.support && current.close < prior.support)
    return { ...prior, event: "Support retested from below" };
  return { support, resistance, event: current.close > resistance ? "Breakout above resistance" : current.close < support ? "Breakdown below support" : "Inside range" };
}
function makeReport2(rows, tf, mode, now, market) {
  const state = timeframeStatus2(rows, tf, now);
  if (!state || rows.slice(-22).some((c, i, a) => i && c.ts - a[i - 1].ts !== RESOLUTION_MS[tf]))
    throw Error("INVALID_OR_STALE_HISTORY");
  const b = computeIndicatorBundle2(rows);
  const { support, resistance, event } = reportLevels2(rows);
  const end = rows.at(-1);
  const fmt6 = (n) => Number.isFinite(n) ? n.toFixed(["SOLUSD", "XRPUSD"].includes(market) ? 4 : 2) : "N/A";
  const overlays = Object.fromEntries(Object.entries(hlcOverlays2(rows, b)).filter(([key]) => mode === "master" ? key === "VWAP_STANDARD" || key.endsWith("C") && key !== "VWAPC" : key === mode));
  const caption = [
    "ASSTRADES " + market + " \xB7 " + tf + " \xB7 " + mode + " \xB7 research only",
    "Closed " + formatIstTimestamp(end.ts + RESOLUTION_MS[tf]),
    state.status + " \xB7 Close " + fmt6(end.close),
    "S " + fmt6(support) + " \xB7 R " + fmt6(resistance) + " \xB7 " + event,
    Object.entries(overlays).filter(([k]) => mode !== "master" || k === "VWAP_STANDARD" || k.endsWith("C") && k !== "VWAPC").map(([k, v]) => k + " " + fmt6(v.values.at(-1))).join(" \xB7 ")
  ].join("\n");
  return { market, tf, closedAt: end.ts + RESOLUTION_MS[tf], atr: b.atr14.at(-1), volume: false, candles: rows.slice(-60), overlays, caption, levels: [support, resistance] };
}
async function sendReports2(request, env, headers) {
  const reply = (body, status = 200) => Response.json({ account: "ASSTRADES", autoOrders: false, ...body }, { headers, status });
  const q = new URL(request.url).searchParams;
  const market = q.get("market") ?? "BTCUSD";
  if (!MARKETS2.includes(market)) return reply({ ok: false, reason: "INVALID_SETTINGS" }, 400);
  const frames = q.getAll("tf"), mode = q.get("mode");
  if (!frames.length || frames.length > STATUS_TFS2.length || new Set(frames).size !== frames.length || frames.some((t) => !STATUS_TFS2.includes(t)) || !["master", "WMA12C", "WMA144C", "EMA21C", "EMA50C", "EMA200C", "VWAP_STANDARD"].includes(mode))
    return reply({ ok: false, reason: "INVALID_SETTINGS" }, 400);
  const receipts = [];
  try {
    const now = Date.now();
    const charts = await Promise.all(frames.map(async (tf) => makeReport2(await loadCompletedCandles2(tf, { market, nowMs: now }), tf, mode, now, market)));
    const transport = await cloudTransport2(env, { telegram: true, mobile: false });
    const sender = createDeliverySenders2({ ...transport, charts }).telegram;
    if (!sender) throw Error("NOT_CONFIGURED");
    await sender({
      channel: "telegram",
      id: "ASSTRADES-V10:" + market + ":report",
      receipts,
      messages: ["RESEARCH TEST \u2014 NOT A LIVE SIGNAL\nASSTRADES " + market + " \xB7 " + mode + "\n" + charts.map((c, i) => frames[i] + " \xB7 " + c.caption.split("\n")[2]).join("\n")]
    });
    if (receipts.length !== frames.length) throw Error("PHOTO_FAILED");
    return reply({ ok: true, receipts });
  } catch (e) {
    return reply({ ok: false, receipts, reason: e.message === "INVALID_OR_STALE_HISTORY" ? "INVALID_OR_STALE_HISTORY" : "REPORT_FAILED" }, 503);
  }
}
async function sendCurrentStatus2(request, env, headers) {
  const reply = (body, status = 200) => Response.json({ account: "ASSTRADES", autoOrders: false, ...body }, { headers, status });
  const results = [];
  try {
    const settings = await readMonitor2(env);
    const client = telegramClient2(await cloudTransport2(env, { telegram: true, mobile: false }));
    await client.verify();
    const nowMs = Date.now();
    for (const market of settings.markets) {
      const receipts = [];
      try {
        let monitor;
        try {
          ({ monitor } = await combinedPreview2({ market, tf: settings.signalTf, nowMs, manualStatus: true, monitorOptions: settings }));
        } catch (e) {
          if (!(e instanceof TypeError || ["TimeoutError", "AbortError"].includes(e.name) || /^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY|MARKET_MISMATCH)$/.test(e.message))) throw e;
        }
        const charts = (monitor?.charts ?? []).filter((c) => enabledAlertPhoto(c, settings));
        const requested = [settings.charts && 1, settings.hdChart && 2, settings.darkChart && 3].filter(Boolean);
        const unavailable = requested.filter((p) => !charts.some((c) => c.pageNumber === p));
        const caption = "TEST \u2022 " + market + " CURRENT STATUS";
        const message = [
          "TEST \u2022 AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL",
          "Auto orders OFF",
          ...unavailable.length ? [market + " \u2022 WAIT DATA \u2022 Image " + unavailable.join(", ") + " unavailable for " + settings.signalTf + " closed candles."] : [],
          monitor?.text ?? market + " \u2022 WAIT DATA \u2022 Chart data unavailable for " + settings.signalTf + " closed candles."
        ].join("\n");
        if (settings.telegramText === true) {
          const newline = message.indexOf("\n");
          const parts = splitTelegramReport629(
            message.slice(0, newline),
            market,
            message.slice(newline + 1)
          );
          for (const part of parts) {
            const msg = await client.text(part);
            if (!confirmed2(msg)) throw Error("NO_RECEIPT");
            receipts.push(msg.message_id);
          }
        }
        for (const chart of charts) {
          const photo = await client.photo({ ...chart, caption: [
            caption,
            chart.caption,
            chart.masterDetails?.sharedDetails ?? ""
          ].join("\n").slice(0, 1024) });
          if (!confirmed2(photo, true)) throw Error("NO_RECEIPT");
          receipts.push(photo.message_id);
        }
        results.push({ market, ok: true, receipts, ...unavailable.length ? { reason: unavailable.length === 1 && unavailable[0] === 3 ? "SUMMARY_UNAVAILABLE" : "SELECTED_IMAGE_UNAVAILABLE" } : {} });
      } catch {
        results.push({ market, ok: false, receipts, reason: "DELIVERY_FAILED" });
      }
    }
    return reply({ ok: results.length > 0 && results.every((r) => r.ok), results }, results.length > 0 && results.every((r) => r.ok) ? 200 : 503);
  } catch {
    return reply({ ok: false, results, reason: "STATUS_FAILED" }, 503);
  }
}

// src/github/cloudReadiness.mjs
function cloudReadiness2(env = {}) {
  const present = (k) => typeof env[k] === "string" && env[k].trim().length > 0;
  const checks = { database: typeof env.CONTROL_DB?.prepare === "function", controlToken: present("CONTROL_TOKEN") && env.CONTROL_TOKEN.length >= 32, cronToken: present("CF_CRON_TOKEN"), telegram: present("TELEGRAM_BOT_TOKEN") && present("TELEGRAM_CHAT_ID"), webPush: present("VAPID_PUBLIC_KEY") && present("VAPID_PRIVATE_KEY"), scanEnabled: env.CLOUD_SCAN_READY === "true", deliveryEnabled: env.CLOUD_DELIVERY_READY === "true", cronEnabled: env.CLOUD_CRON_READY === "true" };
  return { account: "ASSTRADES", checks, configured: Object.values(checks).every(Boolean), deliveryVerified: false, autoOrders: false };
}

// src/github/cloudCronControl.mjs
var schedulesByTf2 = { "5m": "2-59/5 * * * *", "15m": "2,17,32,47 * * * *" };
async function cloudCronControl2(env, enabled, { fetchFn = fetch, tf = "5m" } = {}) {
  const cron = schedulesByTf2[tf];
  if (!cron) throw Error("INVALID_TF");
  if (typeof enabled !== "boolean") throw Error("INVALID_CRON_SETTING");
  if (enabled && env.CLOUD_SCAN_READY !== "true") throw Error("SCANNER_NOT_READY");
  if (!env.CF_CRON_TOKEN) throw Error("CRON_TOKEN_REQUIRED");
  const url = "https://api.cloudflare.com/client/v4/accounts/0be91e3375cc677d3efbb96d8f97d4a5/workers/scripts/629/schedules";
  async function call(method, body) {
    const r = await fetchFn(url, { method, headers: { Authorization: "Bearer " + env.CF_CRON_TOKEN, "Content-Type": "application/json" }, body: body === void 0 ? void 0 : JSON.stringify(body), redirect: "error" });
    const data = await r.json();
    if (!r.ok || data.success !== true) throw Error("CRON_API_FAILED");
    return data.result;
  }
  const before = await call("GET");
  if (!Array.isArray(before?.schedules) || before.schedules.some((s) => !Object.values(schedulesByTf2).includes(s.cron))) throw Error("UNMANAGED_CRON_PRESENT");
  await call("PUT", enabled ? [{ cron }] : []);
  const after = await call("GET");
  if (!Array.isArray(after?.schedules) || after.schedules.length !== (enabled ? 1 : 0) || after.schedules.some((s) => s.cron !== cron)) throw Error("CRON_READBACK_MISMATCH");
  return { configured: enabled, propagationPending: true };
}

// src/github/cloudCronApi.mjs
async function cloudCronApi2(request, env, { control = cloudCronControl2 } = {}) {
  const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return json({ ok: false }, 401);
  try {
    const body = await request.json();
    if (typeof body.enabled !== "boolean") return json({ ok: false, error: "INVALID_SETTING" }, 400);
    const store = backgroundStore2(env.CONTROL_DB);
    const current = await store.read();
    if (body.enabled) {
      if (env.CLOUD_SCAN_READY !== "true" || env.CLOUD_DELIVERY_READY !== "true" || env.CLOUD_CRON_READY !== "true") return json({ ok: false, error: "NOT_READY" }, 409);
      if (current.mode !== "CLOUD_ACTIVE") return json({ ok: false, error: "CLOUD_MODE_REQUIRED" }, 409);
    } else if (current.mode === "CLOUD_ACTIVE") {
      await store.save({ mode: "STOP", tf: current.tf });
    }
    const result = await control(env, body.enabled, { tf: current.tf });
    return json({ ok: true, ...result });
  } catch {
    return json({ ok: false, error: "CRON_CONTROL_FAILED" }, 503);
  }
}

// src/github/deviceAuthorization.mjs
var hex2 = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
var hash2 = async (s) => hex2(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function deviceAuthorization2(request, env, path) {
  const bearer = request.headers.get("Authorization") || "";
  const master = typeof env.CONTROL_TOKEN === "string" && env.CONTROL_TOKEN.length >= 32 && bearer === "Bearer " + env.CONTROL_TOKEN;
  const db = env.CONTROL_DB, now = Date.now();
  const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (path === "/background/device-session" && request.method === "POST" && master) {
    const token2 = "device_" + hex2(crypto.getRandomValues(new Uint8Array(32))), expires = now + 7 * 864e5;
    await db.prepare("DELETE FROM v12_device_sessions WHERE expires_at<=?").bind(now).run();
    await db.prepare("INSERT INTO v12_device_sessions(token_hash,expires_at) VALUES(?,?)").bind(await hash2(token2), expires).run();
    return { response: reply({ ok: true, token: token2, expires }) };
  }
  if (path === "/background/lock" && request.method === "POST" && master) return { response: reply({ ok: true, locked: true }) };
  if (master && path !== "/background/device-session") return { allowed: true };
  const token = bearer.slice(7);
  if (!/^device_[a-f0-9]{64}$/.test(token) || !bearer.startsWith("Bearer ")) return { allowed: false };
  const digest = await hash2(token);
  if (path === "/background/device-session" && request.method === "DELETE") {
    await db.prepare("DELETE FROM v12_device_sessions WHERE token_hash=?").bind(digest).run();
    return { response: reply({ ok: true }) };
  }
  const allowedPaths = ["/background/monitor", "/background/settings", "/background/notifications", "/background/controls"];
  if (path === "/background/device-session" && request.method === "POST") {
    const row2 = await db.prepare("SELECT expires_at FROM v12_device_sessions WHERE token_hash=? AND expires_at>?").bind(digest, now).first();
    if (!row2) return { allowed: false };
    const next = "device_" + hex2(crypto.getRandomValues(new Uint8Array(32))), expires = now + 7 * 864e5;
    await db.prepare("INSERT INTO v12_device_sessions(token_hash,expires_at) VALUES(?,?)").bind(await hash2(next), expires).run();
    await db.prepare("DELETE FROM v12_device_sessions WHERE token_hash=?").bind(digest).run();
    return { response: reply({ ok: true, token: next, expires }) };
  }
  if (path === "/background/lock" && request.method === "POST") {
    const row2 = await db.prepare("SELECT expires_at FROM v12_device_sessions WHERE token_hash=? AND expires_at>?").bind(digest, now).first();
    if (!row2) return { allowed: false };
    await db.prepare("DELETE FROM v12_device_sessions WHERE token_hash=?").bind(digest).run();
    return { response: reply({ ok: true, locked: true }) };
  }
  if (!allowedPaths.includes(path)) return { allowed: false };
  const row = await db.prepare("SELECT expires_at FROM v12_device_sessions WHERE token_hash=? AND expires_at>?").bind(digest, now).first();
  return { allowed: !!row };
}

// src/github/backgroundControlApi.mjs
async function backgroundControlApi2(request, env) {
  const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  const path = new URL(request.url).pathname;
  if (path === "/background/readiness") {
    if (request.method !== "GET") return json({ ok: false }, 405);
    if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return json({ ok: false }, 401);
    return json({ ok: true, ...cloudReadiness2(env) });
  }
  if (path === "/background/cron") return cloudCronApi2(request, env);
  if (path !== "/background/monitor" && path !== "/background/settings" && path !== "/background/claim" && path !== "/background/notifications" && path !== "/background/device-session" && path !== "/background/controls" && path !== "/background/lock") return json({ ok: false }, 404);
  if (!env.CONTROL_DB) return json({ ok: false, error: "DB_UNAVAILABLE" }, 503);
  const store = backgroundStore2(env.CONTROL_DB);
  try {
    const auth = await deviceAuthorization2(request, env, path);
    if (auth.response) return auth.response;
    if (!auth.allowed) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
    if (path === "/background/lock") {
      if (request.method !== "POST") return json({ ok: false }, 405);
      return json({ ok: true, locked: true });
    }
    if (path === "/background/controls") {
      if (request.method === "GET") {
        const [settings2, preferences2] = await Promise.all([store.read(), store.readNotifications()]);
        return json({ ok: true, controls: { account: "ASSTRADES", cloudflare: settings2.mode === "CLOUD_ACTIVE", github: settings2.mode === "GITHUB_ACTIVE", mobilePush: preferences2.mobile, telegram: preferences2.telegram } });
      }
      if (request.method !== "POST") return json({ ok: false }, 405);
      const body2 = await request.json();
      for (const key of ["cloudflare", "github", "mobilePush", "telegram"]) if (typeof body2[key] !== "boolean") return json({ ok: false, error: "INVALID_CONTROL_SETTING" }, 400);
      if (env.HYBRID_FREE_MODE === "true" && body2.cloudflare) return json({ ok: false, error: "HYBRID_GITHUB_REQUIRED" }, 409);
      if (body2.cloudflare && body2.github) return json({ ok: false, error: "CONFLICTING_PROVIDERS" }, 409);
      if (body2.markets !== void 0 && (!Array.isArray(body2.markets) || body2.markets.some((x) => !MARKETS2.includes(x)) || new Set(body2.markets).size !== body2.markets.length)) return json({ ok: false, error: "INVALID_MARKETS" }, 400);
      const current = await store.read(), previous = await store.readNotifications();
      const mode = body2.cloudflare ? "CLOUD_ACTIVE" : body2.github ? "GITHUB_ACTIVE" : "STOP";
      await store.save({ mode, tf: current.tf });
      await store.saveNotifications({ automatic: previous.automatic, mobile: body2.mobilePush, telegram: body2.telegram });
      const [settings, preferences] = await Promise.all([store.read(), store.readNotifications()]);
      if (settings.mode !== mode || preferences.mobile !== body2.mobilePush || preferences.telegram !== body2.telegram || preferences.automatic !== previous.automatic) return json({ ok: false, error: "PERSISTENCE_VERIFY_FAILED" }, 503);
      return json({ ok: true, controls: { account: "ASSTRADES", cloudflare: settings.mode === "CLOUD_ACTIVE", github: settings.mode === "GITHUB_ACTIVE", mobilePush: preferences.mobile, telegram: preferences.telegram } });
    }
    if (path === "/background/monitor") return await monitorApi2(request, env);
    if (path === "/background/settings" && request.method === "GET") return json({ ok: true, settings: await store.read(), hybrid: env.HYBRID_FREE_MODE === "true" });
    if (path === "/background/notifications" && request.method === "GET") return json({ ok: true, preferences: await store.readNotifications() });
    if (request.method !== "POST") return json({ ok: false }, 405);
    const body = await request.json();
    if (path === "/background/notifications") return json({ ok: true, preferences: await store.saveNotifications(body) });
    if (path === "/background/settings") {
      if (env.HYBRID_FREE_MODE === "true" && body.mode === "CLOUD_ACTIVE") return json({ ok: false, error: "HYBRID_GITHUB_REQUIRED" }, 409);
      return json({ ok: true, settings: await store.save(body) });
    }
    if (!["GITHUB", "CLOUD"].includes(body.provider)) return json({ ok: false, error: "INVALID_PROVIDER" }, 400);
    return json({ ok: true, claimed: await store.claim(body.provider), researchOnly: true, liveDelivery: false, autoOrders: false });
  } catch {
    return json({ ok: false, error: "CONTROL_REQUEST_FAILED" }, 400);
  }
}

// src/github/sharedAlertSnapshot.mjs
function sharedAlertSnapshot2(preview, nowMs = Date.now()) {
  if (preview?.snapshot?.account !== "ASSTRADES" || preview.liveDelivery !== false || preview.snapshot.autoOrders !== false) throw Error("SAFETY_LOCK");
  const s = preview.snapshot;
  if (!Number.isFinite(s.candle?.close) || !Number.isFinite(s.candle?.ts)) throw Error("INVALID_SNAPSHOT");
  return { version: 1, account: "ASSTRADES", market: s.market, tf: s.tf, candleTs: s.candle.ts, generatedAt: nowMs, price: s.candle.close, marketZone: s.zone, signal: s.signal, finalDecision: preview.finalDecision ?? null, plans: preview.plans ?? [], ranges: preview.ranges ?? [], changes: preview.changes ?? [], summary: preview.text, mtfSummary: preview.mtfText, chart: preview.chart, researchOnly: true, autoOrders: false, liveDelivery: false };
}
function snapshotCandleFresh2(s, nowMs = Date.now()) {
  const span = { "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5 }[s?.tf];
  const t = s?.candleTs;
  return Number.isFinite(span) && Number.isFinite(t) && Number.isFinite(nowMs) && t % span === 0 && t + span <= nowMs && nowMs - (t + span) <= span + 6e4;
}
function validateSharedSnapshot2(s, { market, tf, nowMs = Date.now(), maxAgeMs = 9e5 } = {}) {
  return !!(s?.version === 1 && s.account === "ASSTRADES" && s.researchOnly === true && s.autoOrders === false && s.liveDelivery === false && s.market === market && s.tf === tf && snapshotCandleFresh2(s, nowMs) && Number.isFinite(s.price) && Number.isFinite(s.generatedAt) && s.generatedAt <= nowMs && nowMs - s.generatedAt <= maxAgeMs);
}

// src/github/cloudScanner.mjs
async function scanCloud2({ env, nowMs = Date.now(), fetchFn = fetch, previewFn = combinedPreview2, market = "BTCUSD", claimed = false, selected } = {}) {
  if (!env?.CONTROL_DB) throw Error("DB_UNAVAILABLE");
  const store = backgroundStore2(env.CONTROL_DB);
  const safe2 = (s2) => s2?.account === "ASSTRADES" && s2.mode === "CLOUD_ACTIVE" && s2.researchOnly === true && s2.autoOrders === false && s2.liveDelivery === false && ["5m", "15m"].includes(s2.tf);
  const s = await store.read();
  if (!safe2(s)) return { scanned: false, reason: "INACTIVE" };
  if (!claimed && !await store.claim("CLOUD", nowMs)) return { scanned: false, reason: "ALREADY_CLAIMED_OR_STOPPED" };
  const current = claimed ? s : await store.read();
  if (!safe2(current) || current.tf !== s.tf) return { scanned: false, reason: "SETTINGS_CHANGED" };
  let monitorOptions, invalid = false;
  try {
    monitorOptions = selected ?? await readMonitor2(env);
  } catch {
    invalid = true;
    console.warn("ASSTRADES_INVALID_ALERT_SETTINGS_TELEGRAM_MUTED");
    monitorOptions = monitorSettings2();
  }
  const prior = await env.CONTROL_DB.prepare("SELECT generated_at,payload FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market=? AND tf=?").bind(market, s.tf).first();
  const previous = prior ? JSON.parse(prior.payload) : null;
  if (previous && (previous.account !== "ASSTRADES" || previous.market !== market || previous.tf !== s.tf || previous.autoOrders !== false || previous.researchOnly !== true || previous.liveDelivery !== false)) throw Error("INVALID_SNAPSHOT");
  const saved = previous?.fastCloses;
  const lastCloses = { ...Object.fromEntries(["1m", "3m"].map((frame) => [frame, saved?.[frame] ?? prior?.generated_at ?? nowMs - 3e5])), ...saved };
  const preview = await previewFn({ market, tf: s.tf, nowMs, fetchFn, monitorOptions, lastCloses, previousPlan: previous?.researchPlan, previousDirection: previous?.directionCheckpoint ?? null, previousMissed: previous?.missedEntry ?? null, eventTimeCharts: true });
  const snapshot = sharedAlertSnapshot2(preview, nowMs);
  if (preview.monitor) {
    if (invalid) preview.monitor.muted = true;
    snapshot.fastCloses = preview.monitor.fastCloses;
    snapshot.missedEntry = preview.monitor.missedEntry ?? null;
    snapshot.directionCheckpoint = preview.monitor.nextDirection ?? previous?.directionCheckpoint ?? null;
    snapshot.entryFrame = monitorOptions.signalTf;
    snapshot.entryStrategies = monitorOptions.strategies;
    snapshot.entryChecks = preview.monitor.decision.checks ?? {};
    snapshot.researchPlan = preview.monitor.decision.plan ?? null;
    const { action, reason } = preview.monitor.decision;
    snapshot.finalDecision = { ...snapshot.finalDecision, decision: action, candidate: action, reason: reason ?? action };
    snapshot.signal = { action, reason: reason ?? action };
    snapshot.summary = preview.monitor.text;
    snapshot.mtfSummary = "";
  }
  if (!validateSharedSnapshot2(snapshot, { market, tf: s.tf, nowMs: Date.now() })) throw Error("INVALID_SNAPSHOT");
  const final = await store.read();
  if (!safe2(final) || final.tf !== s.tf) return { scanned: false, reason: "SETTINGS_CHANGED_AFTER_SCAN" };
  const channels = notificationChannels2(final, await store.readNotifications(), "CLOUD");
  return { scanned: true, checkedSettings: final, snapshot, previous, expectedGeneration: prior?.generated_at ?? null, monitor: preview.monitor, channels, published: false, liveDelivery: false, autoOrders: false };
}

// src/github/chartUrl.mjs
function chartUrl2(s) {
  const u = new URL("https://asstrades-ship-it.github.io/629/");
  for (const [k, v] of Object.entries({ symbol: s.market, tf: s.tf, view: "chart", account: "ASSTRADES" })) u.searchParams.set(k, v);
  return u.href;
}

// src/github/mobilePush.mjs
function mobilePushPayload2(s) {
  if (s?.account !== "ASSTRADES" || s.researchOnly !== true || s.autoOrders !== false || s.liveDelivery !== false || !["5m", "15m"].includes(s.tf) || s.market !== "BTCUSD" || !Number.isFinite(s.candleTs) || !Number.isFinite(s.price)) throw Error("INVALID_SNAPSHOT");
  const raw = typeof s.signal === "string" ? s.signal : s.signal?.action;
  const action = ["BUY", "SELL", "WAIT", "SL", "EXIT", "TARGET", "MIXED", "CHOPPY"].includes(raw) ? raw : "WAIT";
  return { title: "ASSTRADES V11 TEST | " + s.market + " | " + s.tf + " | " + decisionText2(s).decision, body: decisionText2(s).text, data: { url: chartUrl2(s) }, tag: "ASSTRADES-V10:" + s.market + ":" + s.tf + ":" + s.candleTs + ":" + action };
}

// src/github/sharedDelivery.mjs
function matchesTelegramMarket2(market, report) {
  if (!MARKETS2.includes(market) || !Array.isArray(report?.messages) || !Array.isArray(report?.charts)) return false;
  const labelled = (text) => {
    if (typeof text !== "string") return false;
    const symbols = text.toUpperCase().match(/\b[A-Z0-9]+USD\b/g) ?? [];
    return symbols.length > 0 && symbols.every((symbol) => symbol === market);
  };
  return report.messages.every(labelled) && report.charts.every((c) => c?.market === market && labelled(c.caption));
}
function planSharedDelivery2(snapshot, previous, { monitor, nowMs = Date.now() } = {}) {
  if (!MARKETS2.includes(snapshot?.market) || !validateSharedSnapshot2(snapshot, { market: snapshot?.market, tf: snapshot?.tf, nowMs }) || !["5m", "15m"].includes(snapshot.tf)) throw Error("INVALID_SNAPSHOT");
  if (previous?.account === "ASSTRADES" && previous.market === snapshot.market && previous.tf === snapshot.tf && previous.candleTs >= snapshot.candleTs) return [];
  const report = monitor?.report;
  if (report && !matchesTelegramMarket2(snapshot.market, report)) throw Error("MARKET_MISMATCH");
  if (snapshot.market !== "BTCUSD") {
    if (!report || report.silent || !report.messages?.length && !report.charts?.length) return [];
    const key = report.eventKey ?? snapshot.tf + ":" + snapshot.candleTs;
    return [{ channel: "telegram", id: "ASSTRADES-V10:" + snapshot.market + ":" + key + ":telegram", messages: report.messages ?? [] }];
  }
  const push = mobilePushPayload2(snapshot);
  const comparable = previous?.account === "ASSTRADES" && previous.market === snapshot.market && previous.tf === snapshot.tf;
  if (comparable && previous.candleTs >= snapshot.candleTs) return [];
  if (monitor?.report?.silent === true) return [];
  if (monitor?.report?.silent === false || monitor?.report?.messages?.length && ["BUY", "SELL", "EXIT", "SL", "TARGET"].includes(monitor?.decision?.action)) {
    const report2 = monitor.report;
    if (report2.eventKey) {
      push.tag = "ASSTRADES-V10:" + snapshot.market + ":" + report2.eventKey;
      push.title = "ASSTRADES V11 TEST | " + snapshot.market + " | " + (monitor.decision?.completedPlan?.frame ?? monitor.decision?.plan?.frame ?? snapshot.tf) + " | " + (monitor.decision?.action ?? snapshot.signal?.action ?? "WAIT");
      push.body = report2.messages[0]?.split("\n").slice(1, 11).join("\n") || push.body;
    }
    const id2 = push.tag;
    return [
      ...report2.messages.length || report2.charts.length ? [{ channel: "telegram", id: report2.eventKey ? "ASSTRADES-V10:" + snapshot.market + ":" + report2.eventKey + ":telegram" : id2 + ":telegram", messages: report2.messages }] : [],
      { channel: "push", id: id2 + ":push", payload: push }
    ];
  }
  const status = (s) => JSON.stringify([s?.marketZone, s?.signal?.action ?? s?.signal]);
  const changed = comparable && status(previous) !== status(snapshot);
  const events = Array.isArray(snapshot.changes) ? snapshot.changes : [];
  const pushTriggered = changed || events.length > 0 || !!monitor?.fastSummary;
  const telegramTriggered = monitor ? monitor.triggered : pushTriggered;
  if (!telegramTriggered && !pushTriggered) return [];
  const id = push.tag;
  const summary = [decisionText2(snapshot).text, monitor?.text, ...monitor?.details === false || monitor?.text === snapshot.summary ? [] : [snapshot.summary, snapshot.mtfSummary], "Open Chart: " + chartUrl2(snapshot)].filter((x) => typeof x === "string").join("\n\n");
  const chunks = [];
  let chunk3 = "";
  for (const line of summary.split("\n")) {
    for (const part of Array.from(line.matchAll(/.{1,3000}/gu), (m) => m[0])) {
      if (chunk3.length + part.length + 1 > 3500) {
        chunks.push(chunk3);
        chunk3 = "";
      }
      chunk3 += (chunk3 ? "\n" : "") + part;
    }
  }
  if (chunk3) chunks.push(chunk3);
  const final = push.title + "\n" + push.body + "\nOpen Chart: " + chartUrl2(snapshot);
  if (chunks.length && chunks.at(-1).length + final.length + 2 <= 3500) chunks[chunks.length - 1] += "\n\n" + final;
  else chunks.push(final);
  if (monitor?.fastSummary) push.body = monitor.fastSummary + "\n" + push.body;
  const deliveries = [{ channel: "telegram", id: id + ":telegram", messages: chunks.map((x) => "RESEARCH TEST \u2014 NOT A LIVE SIGNAL\n" + x) }, { channel: "push", id: id + ":push", payload: push }];
  return deliveries.filter((e) => e.channel === "telegram" ? telegramTriggered : pushTriggered);
}

// src/github/deliveryCoordinator.mjs
function lifecycleDeliveryRetry629(monitor) {
  const action = monitor?.decision?.action, key = monitor?.report?.eventKey ?? "";
  return ["BUY", "SELL"].includes(action) && /^\w+:\d+$/.test(key) || ["EXIT", "SL", "TARGET"].includes(action) && !!monitor?.decision?.completedPlan && key.match(/^\w+:\d+:(EXIT|SL|TARGET)$/)?.[1] === action;
}
async function coordinateDelivery2({ monitor, snapshot, previous, ledger, settings, transport, approved: approved2 = false, channels, automatic = false, provider = "GITHUB", nowMs = Date.now() } = {}) {
  if (approved2 !== true) return { sent: false, reason: "NOT_APPROVED" };
  if (!["GITHUB", "CLOUD"].includes(provider)) return { sent: false, reason: "INVALID_PROVIDER" };
  if (settings?.account !== "ASSTRADES" || settings.mode !== provider + "_ACTIVE" || settings.tf !== snapshot?.tf || settings.researchOnly !== true || settings.autoOrders !== false || settings.liveDelivery !== false) return { sent: false, reason: "INACTIVE_OR_UNSAFE" };
  const events = planSharedDelivery2(snapshot, previous, { nowMs, monitor }).filter((e) => !channels || (e.channel === "push" ? channels.mobile === true : channels.telegram === true)).map((e) => automatic ? e.channel === "push" ? { ...e, payload: { ...e.payload, title: e.payload.title.replace(/ASSTRADES V\d+ TEST/, "ASSTRADES V12 AUTO RESEARCH") } } : { ...e, messages: e.messages.map((m) => m.replace("RESEARCH TEST \u2014 NOT A LIVE SIGNAL", "AUTOMATIC RESEARCH \u2014 NOT A LIVE SIGNAL").replace(/ASSTRADES V\d+ TEST/g, "ASSTRADES V12 AUTO RESEARCH")) } : e);
  if (!events.length) return { sent: false, reason: "NO_CHANGE" };
  const entryDelivery = lifecycleDeliveryRetry629(monitor);
  const senders = createDeliverySenders2({ ...transport, entryDelivery, compactDelivery: monitor?.report?.compact629 === true, testMode: !automatic, charts: monitor?.report?.charts ?? monitor?.charts, chart: snapshot.chart });
  const results = await deliverResearchEvents2({ events, tf: snapshot.tf, ledger, senders, approved: true });
  return { sent: results.some((r) => r.status === "SENT"), results, autoOrders: false, liveDelivery: false };
}

// src/github/standaloneDelivery629.mjs
var approved = /* @__PURE__ */ new Set([
  "RETEST",
  "MA_CROSSOVER",
  "MA_CROSSUNDER",
  "TARGET_1",
  "TARGET_2",
  "TARGET_3"
]);
function standaloneReports629(monitor, market, prefs, nowMs) {
  if (monitor?.muted || !prefs?.markets?.includes(market)) return [];
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const r of monitor.eventReports ?? []) {
    const span = RESOLUTION_MS[r.frame];
    const actions = r.actions ?? [r.action];
    if (!Array.isArray(actions) || !actions.length || !actions.every((a) => approved.has(a)) || (actions.length === 1 ? r.action !== actions[0] : r.action !== "EVENTS") || r.silent !== false || !span || !Number.isSafeInteger(r.eventClose) || r.eventClose % span !== 0 || r.eventClose > nowMs || nowMs - r.eventClose > 6e5 || r.eventKey !== [
      r.frame,
      r.eventClose - span,
      "EVENTS"
    ].join(":") || seen.has(r.eventKey)) continue;
    const report = {
      ...r,
      messages: prefs.telegramText === true ? r.messages ?? [] : [],
      charts: (r.charts ?? []).filter((c) => [1, 2, 3].includes(c.pageNumber) && enabledAlertPhoto(c, prefs))
    };
    if (!report.messages.length && !report.charts.length)
      continue;
    if (!matchesTelegramMarket2(market, report))
      continue;
    seen.add(r.eventKey);
    result.push(report);
  }
  return result;
}

// src/github/compactAlert629.mjs
var FRAMES = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "1d"];
var ENTRY = ["BUY", "SELL"];
var TERMINAL = ["SL", "TARGET", "EXIT"];
var fmt5 = (n) => Number.isFinite(n) ? n.toFixed(2) : "N/A";
var date = (t) => Number.isSafeInteger(t) ? formatIstTimestamp(t) : "WAIT DATA";
var unique = (lines) => [...new Set(lines.filter(Boolean))];
var actionName = (a) => String(a ?? "EVENT").replaceAll("_", " ");
var eventName = (a) => /^TARGET_[123]$/.test(a ?? "") ? actionName(a) + " REACHED" : actionName(a);
var safePanel = (panels, frame, at) => panels.find((p) => p.tf === frame && !p.missing && Number.isSafeInteger(p.closedAt) && p.closedAt <= at);
var signalStatus = (p) => {
  const d = p?.direction ?? "WAIT DATA", s = p?.signal ?? "WAIT";
  const label = s === "HOLD" ? "HOLD" + (ENTRY.includes(p?.holdSide) ? " " + p.holdSide : "") : s;
  return statusEmoji629(d) + " " + d + " / " + statusEmoji629(s) + " " + label;
};
function compactMtf629(panels, at) {
  const entries = [], groups2 = /* @__PURE__ */ new Map();
  for (const tf of FRAMES) {
    const p = safePanel(panels, tf, at);
    const status = p ? signalStatus(p) : "\u{1F7E1} WAIT DATA";
    if (p?.signalScope === "ENTRY") {
      entries.push(tf + " | " + status + " | ENTRY FRAME");
      continue;
    }
    const list = groups2.get(status) ?? [];
    list.push(tf);
    groups2.set(status, list);
  }
  return ["ALL TIMEFRAMES \u2014 STATUS ONLY", ...entries, "CHART ONLY (not new entries)", ...[...groups2].map(([status, frames]) => frames.join(", ") + " | " + status)];
}
function exactPrimary(claim, decision) {
  const plan = decision?.completedPlan ?? decision?.plan, action = decision?.action;
  if (!claim || !plan || ![...ENTRY, ...TERMINAL].includes(action) || plan.frame !== claim.frame) return null;
  if (ENTRY.includes(action) && (!decision.completedPlan && plan.side === action && plan.closed === claim.close)) return { plan, action };
  if (TERMINAL.includes(action) && decision.completedPlan === plan && decision.closed === claim.close && ENTRY.includes(plan.side)) return { plan, action };
  return null;
}
function confirmedHold(g, decision, panels, at) {
  const p = decision?.plan, chart = safePanel(panels, g.frame, at);
  if (decision?.action !== "WAIT" || !p || !ENTRY.includes(p.side) || p.frame !== g.frame || !Number.isSafeInteger(p.closed) || p.closed >= g.close || g.close !== at || /^WAIT.DATA/.test(decision.reason ?? "")) return null;
  if (chart && (chart.closedAt !== g.close || chart.signal !== "HOLD" || chart.holdSide !== p.side || chart.signalScope !== "ENTRY")) return null;
  return p;
}
var levelsLine = (p) => {
  const levels = targetLevels629(p);
  const lines = levels.map((t) => "T" + t.n + ": " + fmt5(t.price) + (t.final ? " (FINAL)" : ""));
  if (!levels.some((t) => t.final)) lines.push("Final target: " + fmt5(p.target));
  return lines.join("\n");
};
var original = (p) => "Original " + p.side + ": " + fmt5(p.entry) + " | " + date(p.closed);
function closedTargetLines629(plan, decision, chart, events, verified) {
  const levels = targetLevels629(plan);
  const reached = /* @__PURE__ */ new Map();
  const marker = chart?.signalMarker;
  const terminal = chart?.terminalMarker;
  const samePrice = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-7;
  const exactChart = chart?.closedAt === decision.closed && chart.signalScope === "ENTRY" && marker?.authorized === true && marker.closedAt === plan.closed && marker.side === plan.side && samePrice(marker.price, plan.entry) && terminal?.side === decision.action && terminal.closeSide === plan.side && terminal.closedAt === decision.closed && samePrice(terminal.price, decision.price);
  if (exactChart) {
    for (const m of chart.milestoneMarkers ?? []) {
      const level = levels.find(
        (x) => m.side === "T" + x.n && samePrice(x.price, m.price)
      );
      if (!level || level.final || !Number.isSafeInteger(m.closedAt) || m.closedAt <= plan.closed || m.closedAt > decision.closed || decision.action === "SL" && m.closedAt === decision.closed)
        continue;
      const prior = reached.get(level.n);
      if (!Number.isSafeInteger(prior) || m.closedAt < prior)
        reached.set(level.n, m.closedAt);
    }
  }
  const finalHit = decision.action === "TARGET" && samePrice(decision.price, plan.target) && Number.isSafeInteger(decision.closed) && decision.closed > plan.closed;
  if (finalHit) {
    for (const level of levels)
      if (level.final) reached.set(level.n, decision.closed);
  }
  for (const e of events) {
    const match = String(e.action).match(/^TARGET_([123])$/);
    if (!match) continue;
    const n = Number(match[1]);
    const level = levels.find((x) => x.n === n);
    if (!level || reached.get(n) !== e.close) continue;
    const expected = [
      "TARGET " + n + " REACHED | " + plan.side + " | NOT A NEW ENTRY",
      "Original " + plan.side + " candle close: " + date(plan.closed),
      "Entry: " + fmt5(plan.entry) + " | T" + n + ": " + fmt5(level.price) + " | SL: " + fmt5(plan.stop) + " | Final target: " + fmt5(plan.target)
    ];
    const raw = String(e.message ?? "").split("\n").map((x) => x.trim());
    if (expected.every((line) => raw.includes(line)))
      verified.add(e);
  }
  const lines = levels.map(
    (level) => "T" + level.n + ": " + fmt5(level.price) + (level.final ? " (FINAL)" : "") + (reached.has(level.n) ? " | HIT @ " + date(reached.get(level.n)) : " | NOT CONFIRMED")
  );
  if (!levels.some((x) => x.final))
    lines.push("Final target: " + fmt5(plan.target) + (finalHit ? " | HIT @ " + date(decision.closed) : " | NOT CONFIRMED"));
  return lines;
}
function oldDetail(claim, market) {
  return (claim.report.messages ?? []).flatMap((m) => String(m).split("\n").slice(1)).filter((l) => l && l !== "629 " + market && l !== "Auto orders OFF" && !l.startsWith("Candle close: ") && !l.startsWith("629 " + market + " | "));
}
function eventLine(e, hold, primary) {
  const raw = String(e.message ?? "");
  const line = raw.split("\n")[0];
  const short = line.split(" | ")[0];
  const a = e.action;
  if (a === "RETEST") {
    const dir = line.match(/RETEST CONFIRMED (LONG|SHORT)\b/i)?.[1]?.toUpperCase() ?? (line.match(/^RETEST_(BUY|SELL)\b/i)?.[1]?.toUpperCase() === "BUY" ? "LONG" : /^RETEST_SELL\b/i.test(line) ? "SHORT" : null);
    const side = dir === "LONG" ? "BUY" : dir === "SHORT" ? "SELL" : null;
    const entry = primary && ENTRY.includes(primary.action) && primary.plan.reason === "CONFIRMED_RETEST_NO_FRESH_CROSSOVER" && side === primary.action;
    const active3 = hold && side === hold.side;
    return "\u{1F504} " + short + (entry ? " | ENTRY RETEST" : active3 ? " | EXISTING SIGNAL" : " | INFORMATION ONLY \u2014 NOT A NEW ENTRY");
  }
  if (/^TARGET_[123]$/.test(a ?? "")) return "\u{1F7E9} " + line + " | " + date(e.close) + (hold || primary ? "" : raw.includes("\n") ? "\n" + raw.split("\n").slice(1).join("\n") : "");
  if (["MA_CROSSOVER", "MA_CROSSUNDER"].includes(a))
    return statusEmoji629(a) + " " + short.toUpperCase() + " | INFORMATION ONLY";
  return statusEmoji629(a) + " " + line.replace(/\s*\|\s*information only\s*\|/i, " | ") + " | INFORMATION ONLY";
}
function compactGroups629({ market, claims, monitor, panels, at, prefs }) {
  const groups2 = /* @__PURE__ */ new Map();
  for (const claim of claims) {
    const key = claim.frame + ":" + claim.close;
    const g = groups2.get(key) ?? { frame: claim.frame, close: claim.close, claims: [], actions: [] };
    g.claims.push(claim);
    g.actions.push(...(claim.report.actions ?? [claim.report.action ?? (claim.primary ? monitor?.decision?.action : void 0)]).filter(Boolean));
    groups2.set(key, g);
  }
  const notes = [], labels2 = [];
  const priority = (g) => {
    const pc = g.claims.find((x) => x.primary);
    if (exactPrimary(pc, monitor?.decision)) return 0;
    if (!pc && confirmedHold(g, monitor?.decision, panels, at)) return 1;
    return 2;
  };
  for (const g of [...groups2.values()].sort((a, b) => priority(a) - priority(b))) {
    const pc = g.claims.find((x) => x.primary), primary = exactPrimary(pc, monitor?.decision);
    const hold = !pc ? confirmedHold(g, monitor?.decision, panels, at) : null;
    const actions = unique(g.actions);
    const events = (monitor?.approvedEvents ?? []).filter((e) => e.frame === g.frame && e.close === g.close && (pc || actions.includes(e.action)));
    const chart = safePanel(panels, g.frame, at);
    const close = chart?.closedAt === g.close ? chart.close : null;
    const lines = [];
    const verifiedHoldTargets = /* @__PURE__ */ new Set();
    let label = actions.map((a) => statusEmoji629(a) + " " + eventName(a)).join(" + ") || "EVENT";
    if (primary) {
      const { plan, action } = primary;
      if (ENTRY.includes(action)) {
        const retest = plan.reason === "CONFIRMED_RETEST_NO_FRESH_CROSSOVER";
        label = statusEmoji629(action) + " FRESH " + action + " \u2014 " + (retest ? "RETEST ENTRY CONFIRMED" : "ENTRY CONFIRMED");
        lines.push(
          "NEW ENTRY CONFIRMED",
          "Entry: " + fmt5(plan.entry),
          "SL: " + fmt5(plan.stop),
          levelsLine(plan)
        );
        if (plan.reason && !retest) lines.push("Reason: " + actionName(plan.reason));
        if (Array.isArray(prefs?.strategies) && prefs.strategies.length) lines.push("Strategy: " + prefs.strategies.join("+"));
      } else {
        label = statusEmoji629(action) + " " + (action === "TARGET" ? "FINAL TARGET" : action === "SL" ? "STOP LOSS" : "EXIT") + " \u2014 " + plan.side + " CLOSED \u2014 NOT A NEW ENTRY";
        lines.push(
          "CYCLE CLOSED",
          "NO NEW ENTRY",
          original(plan),
          "Closed: " + date(monitor.decision.closed),
          actionName(action) + " level: " + fmt5(monitor.decision.price)
        );
        if (action !== "SL") lines.push("SL: " + fmt5(plan.stop));
        lines.push(...closedTargetLines629(
          plan,
          monitor.decision,
          chart,
          events,
          verifiedHoldTargets
        ));
        if (monitor.decision.reason) lines.push("Reason: " + actionName(monitor.decision.reason));
      }
    } else if (hold) {
      label = "\u{1F7E2} HOLD " + hold.side + " \u2014 EXISTING SIGNAL";
      lines.push(
        "NO NEW ENTRY",
        original(hold)
      );
      if (Number.isFinite(close)) {
        const movement = Number.isFinite(hold.entry) ? (hold.side === "BUY" ? 1 : -1) * (close - hold.entry) : null;
        lines.push("Current close: " + fmt5(close) + (movement === null ? "" : " (" + (movement >= 0 ? "+" : "") + fmt5(movement) + " pts)"));
      }
      lines.push("SL: " + fmt5(hold.stop));
      const levels = targetLevels629(hold);
      const reached = /* @__PURE__ */ new Map();
      const remember = (n, time) => {
        const old = reached.get(n);
        if (!Number.isSafeInteger(old) || time < old)
          reached.set(n, time);
      };
      const marker = chart?.signalMarker;
      if (marker?.authorized === true && marker.closedAt === hold.closed && marker.side === hold.side) {
        for (const m of chart.milestoneMarkers ?? []) {
          const level = levels.find(
            (t) => "T" + t.n === m.side && Math.abs(t.price - m.price) < 1e-7
          );
          if (level && !level.final && Number.isSafeInteger(m.closedAt) && m.closedAt > hold.closed && m.closedAt <= g.close)
            remember(level.n, m.closedAt);
        }
      }
      for (const e of events) {
        const match = String(e.action).match(/^TARGET_([123])$/);
        if (!match) continue;
        const n = Number(match[1]);
        const level = levels.find((x) => x.n === n);
        if (!level || level.final) continue;
        const raw = String(e.message ?? "");
        const expected = [
          "TARGET " + n + " REACHED | " + hold.side + " | NOT A NEW ENTRY",
          "Original " + hold.side + " candle close: " + date(hold.closed),
          "Entry: " + fmt5(hold.entry) + " | T" + n + ": " + fmt5(level.price) + " | SL: " + fmt5(hold.stop) + " | Final target: " + fmt5(hold.target)
        ];
        const eventLines = raw.split("\n").map((x) => x.trim());
        if (expected.every((x) => eventLines.includes(x)) && e.close === g.close && e.close > hold.closed) {
          remember(n, e.close);
          verifiedHoldTargets.add(e);
        }
      }
      for (const level of levels) {
        const hit = reached.get(level.n);
        lines.push("T" + level.n + ": " + fmt5(level.price) + (level.final ? " (FINAL)" : "") + (Number.isSafeInteger(hit) ? " | HIT @ " + date(hit) : " | NOT CONFIRMED"));
      }
      if (!levels.some((x) => x.final))
        lines.push("Final target: " + fmt5(hold.target) + " | NOT CONFIRMED");
    } else if (!pc) {
      label += " \u2014 NOT A NEW ENTRY";
    }
    if (events.length) lines.push(...events.map(
      (e) => (hold || primary && TERMINAL.includes(primary.action)) && /^TARGET_[123]$/.test(e.action) && !verifiedHoldTargets.has(e) ? actionName(e.action) + " EVENT | NOT VERIFIED FOR THIS ENTRY | INFORMATION ONLY" : eventLine(e, hold, primary)
    ));
    for (const c of g.claims) {
      const raw = oldDetail(c, market);
      const claimActions = c.report.actions ?? [c.report.action];
      const hasStructured = events.some((e) => c.primary || claimActions.includes(e.action));
      if (!hasStructured && (!c.primary || !primary)) lines.push(...raw);
      else if (!c.primary) lines.push(...raw.filter((l) => /^HIGHER TF\b/.test(l)));
    }
    if (pc && !primary && events.length) lines.push(...oldDetail(pc, market));
    const header = g.frame.toUpperCase() + " | " + (g.close === at ? "" : date(g.close) + " | ") + label;
    notes.push([header, ...unique(lines)].join("\n"));
    labels2.push(g.frame + " " + label + (g.close === at ? "" : " @ " + date(g.close)));
  }
  return { notes, labels: labels2 };
}

// src/github/combinedDelivery629.mjs
var date2 = (t) => Number.isSafeInteger(t) ? formatIstTimestamp(t) : "WAIT DATA";
function combinedReport629({ market, claims, prefs, monitor }) {
  if (!claims.length) return null;
  const first = claims[0], latest = [...claims].sort((a, b) => b.close - a.close || Number(b.primary) - Number(a.primary))[0];
  const at = latest.close;
  const eventCharts = (latest.report.charts ?? []).filter((c) => [1, 2, 3].includes(c.pageNumber) && (c.eventSnapshotClose === at || !c.eventSnapshotClose && (c.panels ?? c.summary)?.every((p) => p.missing === true || Number.isSafeInteger(p.closedAt) && p.closedAt <= at)));
  const page = eventCharts.find((c) => c.pageNumber === 1) ?? eventCharts.find((c) => c.pageNumber === 2) ?? eventCharts.find((c) => c.pageNumber === 3);
  const panels = page?.panels ?? page?.summary ?? [];
  const { notes, labels: labels2 } = compactGroups629({ market, claims, prefs, monitor, panels, at });
  const management = labels2.some((l) => l.includes("\u2014 EXISTING SIGNAL")) || claims.some((c) => (c.report.actions ?? [c.report.action]).some((a) => /^TARGET_[123]$/.test(a ?? "")));
  const heading = first.primary ? first.report.messages?.[0]?.split("\n")[0] ?? "SIGNAL UPDATE \u2014 AUTO ORDERS OFF" : management ? "TRADE MANAGEMENT ALERT \u2014 NOT A NEW ENTRY \u2014 AUTO ORDERS OFF" : "MARKET UPDATE \u2014 NOT A NEW ENTRY \u2014 AUTO ORDERS OFF";
  const prefix = "Snapshot: " + date2(at);
  const context = compactMtf629(panels, at).join("\n");
  const body = [prefix, ...notes, context, .../AUTO ORDERS OFF/i.test(heading) ? [] : ["Auto orders OFF"]].join("\n\n");
  const charts = eventCharts.filter((c) => enabledAlertPhoto(c, prefs)).map((c) => {
    const caption = ["629 " + market + " | " + date2(at), ...labels2, { 1: "Image 1 \u2022 Main Chart", 2: "Image 2 \u2022 HD MTF", 3: "Image 3 \u2022 MTF Summary" }[c.pageNumber], "Auto orders OFF", ...prefs.telegramText === true ? [] : notes].join("\n").slice(0, 970);
    return { ...c, caption };
  });
  const messages = prefs.telegramText === true ? singleTelegramReport629(heading, market, body) : [];
  return { ...first.report, compact629: true, charts, messages, silent: !messages.length && !charts.length };
}
async function deliverCombined629({ monitor, snapshot, prefs, settings, transport, ledger, channels, provider, deliver, primary, clock = Date.now, deadline = Infinity }) {
  const results = [];
  if (channels?.telegram !== true || monitor?.muted || !prefs?.markets?.includes(snapshot.market) || clock() >= deadline) return { sent: false, results };
  const market = snapshot.market, candidates = [];
  if (primary && monitor.report?.silent === false) {
    const report = { ...monitor.report, messages: prefs.telegramText === true ? monitor.report.messages : [], charts: (monitor.report.charts ?? []).filter((c) => [1, 2, 3].includes(c.pageNumber) && enabledAlertPhoto(c, prefs)) };
    if (matchesTelegramMarket2(market, report) && (report.messages.length || report.charts.length))
      candidates.push({ primary: true, report, frame: primary.frame, close: primary.closed, event: { channel: "telegram", id: ["ASSTRADES-V10", market, "ENTRY", primary.frame, primary.closed, primary.action, "telegram"].join(":") } });
  }
  for (const report of standaloneReports629(monitor, market, prefs, clock())) {
    candidates.push({ report, frame: report.frame, close: report.eventClose, event: { channel: "telegram", id: "ASSTRADES-V10:" + market + ":" + report.eventKey + ":telegram" } });
  }
  const claimed = [];
  let finished = false;
  const finish = async (ok) => {
    if (finished) return;
    finished = true;
    for (const x of claimed) await ledger.finish(x.event, ok);
  };
  try {
    for (const c of candidates) {
      if (clock() >= deadline) break;
      if (await ledger.claim(c.event, snapshot.tf)) claimed.push(c);
      else results.push({ channel: "telegram", status: "SKIPPED" });
    }
    if (!claimed.length) return { sent: false, results };
    const report = combinedReport629({ market, claims: claimed, prefs, monitor });
    if (clock() >= deadline || !report || report.silent) {
      await finish(false);
      return { sent: false, results };
    }
    let used = false;
    const batchLedger = { claim: async (e) => {
      if (used || e.channel !== "telegram") return false;
      used = true;
      return true;
    }, finish: async (e, ok) => finish(ok) };
    const combinedMonitor = { ...monitor, report };
    const outcome = await deliver({ monitor: combinedMonitor, snapshot, previous: null, ledger: batchLedger, settings, transport, channels: { telegram: true, mobile: false }, approved: true, automatic: true, provider, nowMs: clock() });
    await finish(outcome.sent === true);
    return { sent: outcome.sent === true, results: [...results, ...outcome.results ?? []] };
  } catch (e) {
    await finish(false);
    throw e;
  }
}

// src/github/freshEntry629.mjs
function freshEntry(monitor, now) {
  const d = monitor?.decision;
  const report = monitor?.report;
  const action = d?.action;
  const terminal = ["SL", "TARGET", "EXIT"].includes(action);
  const entry = ["BUY", "SELL"].includes(action);
  if (!entry && !terminal) return null;
  if (monitor.muted || report?.silent !== false) return null;
  const plan = terminal ? d.completedPlan : d.plan;
  if (!plan) return null;
  const frame = plan.frame;
  const closed = d.closed ?? (entry ? plan.closed : void 0);
  const span = RESOLUTION_MS[frame];
  if (!Number.isSafeInteger(closed) || !span || closed % span || closed > now || now - closed > 6e5)
    return null;
  const reportFrame = report.eventKey?.split(":")[0];
  const reportSpan = RESOLUTION_MS[reportFrame];
  if (!reportSpan) return null;
  const expected = reportFrame + ":" + (closed - reportSpan) + (terminal ? ":" + action : "");
  if (report.eventKey !== expected) return null;
  if (!report.messages?.length && !report.charts?.length)
    return null;
  const heading = entry ? "SIGNAL ALERT \u2014 FRESH " + action + " \u2014 AUTO ORDERS OFF" : "TRADE MANAGEMENT ALERT \u2014 " + action + " \u2014 NOT A NEW ENTRY \u2014 AUTO ORDERS OFF";
  if (report.messages?.length && !report.messages[0].startsWith(heading))
    return null;
  return { action, frame, closed };
}

// src/github/cloudScheduled.mjs
async function lease092(db, now) {
  const id = "629:cloud:scanner:lease";
  const row = await db.prepare(`INSERT INTO v10_background_events(account,event_id,created_at)
  SELECT 'ASSTRADES',?,? WHERE EXISTS(SELECT 1 FROM v10_background_settings WHERE account='ASSTRADES' AND mode='CLOUD_ACTIVE')
  ON CONFLICT(account,event_id) DO UPDATE SET created_at=excluded.created_at
  WHERE v10_background_events.created_at<=?`).bind(id, now, now - 3e5).run();
  if (row.meta?.changes !== 1) return null;
  return () => db.prepare("DELETE FROM v10_background_events WHERE account='ASSTRADES' AND event_id=? AND created_at=?").bind(id, now).run();
}
async function cloudScheduled2(controller, env, ctx, { scan = scanCloud2, log = console, transportFactory = cloudTransport2 } = {}) {
  const task = (async () => {
    let stage = "SCAN";
    try {
      if (env.CLOUD_SCAN_READY !== "true") return { scanned: false, reason: "NOT_READY" };
      const nowMs = Date.now();
      if (scan === scanCloud2 && (await backgroundStore2(env.CONTROL_DB).read()).mode !== "CLOUD_ACTIVE") return { scanned: false, reason: "INACTIVE" };
      const selected = scan === scanCloud2 ? await readMonitor2(env) : null;
      const markets = selected?.markets ?? ["BTCUSD"];
      if (!markets.length) return { scanned: false, reason: "NO_MARKETS" };
      const release = selected ? await lease092(env.CONTROL_DB, nowMs) : null;
      if (selected && !release) return { scanned: false, reason: "ALREADY_CLAIMED_OR_STOPPED" };
      try {
        if (selected && !await backgroundStore2(env.CONTROL_DB).claim("CLOUD", nowMs))
          return { scanned: false, reason: "ALREADY_CLAIMED_OR_STOPPED" };
        let queued = false, recovery;
        if (env.CONTROL_DB?.prepare && env.CLOUD_DELIVERY_READY === "true") {
          queued = await hasOutbox2(env.CONTROL_DB);
          if (queued) {
            const db = env.CONTROL_DB;
            const pending = await db.prepare("SELECT id FROM v16_telegram_outbox WHERE account='ASSTRADES' AND state IN ('READY','SENDING') LIMIT 1").first();
            if (pending) recovery = await drain2(db, await transportFactory(env, { telegram: true, mobile: false }), Date.now(), env);
          }
        }
        const outcomes = [];
        for (const market of markets) {
          const start = Date.now();
          stage = "SCAN";
          try {
            const expired = () => Date.now() >= nowMs + 3e5;
            if (expired()) {
              outcomes.push({ market, scanned: false, reason: "EXPIRED_SLOT" });
              continue;
            }
            let requests = 0;
            const fetchFn = (url, options) => {
              requests++;
              return fetch(url, options);
            };
            const result = await scan({ env, market, claimed: !!selected, selected, nowMs, fetchFn });
            if (expired()) {
              outcomes.push({ market, scanned: false, reason: "EXPIRED_SLOT" });
              continue;
            }
            const scanMs = Date.now() - start;
            if (!result.scanned) {
              outcomes.push({ ...result, market });
              continue;
            }
            stage = "PUBLISH";
            const store = backgroundStore2(env.CONTROL_DB);
            const settings = result.checkedSettings ?? await store.read();
            if (settings.mode !== "CLOUD_ACTIVE" || settings.tf !== result.snapshot.tf) return { scanned: false, reason: "SETTINGS_CHANGED_BEFORE_PUBLISH" };
            const channels = result.channels ?? notificationChannels2(settings, await store.readNotifications(), "CLOUD");
            const latestMonitor = selected ? await readMonitor2(env) : null;
            const muted3 = result.monitor?.muted || !actionableAlert(result.monitor?.decision?.action ?? result.snapshot?.signal?.action) || latestMonitor && !latestMonitor.markets.includes(market);
            const deliveryMonitor = result.monitor?.report && latestMonitor ? { ...result.monitor, report: { ...result.monitor.report, charts: (result.monitor.report.charts ?? []).filter((c) => enabledAlertPhoto(c, latestMonitor)) } } : result.monitor;
            const report = !latestMonitor && queued && env.CLOUD_DELIVERY_READY === "true" && channels.telegram && !muted3 && !deliveryMonitor?.report?.silent ? { ...deliveryMonitor.report, action: result.monitor?.decision?.action ?? result.snapshot?.signal?.action } : null;
            const response = await snapshotApi2(new Request("https://629.asstrades.workers.dev/background/snapshot", { method: "POST", headers: { Authorization: "Bearer " + env.CONTROL_TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(result.snapshot) }), env, "CLOUD", result.expectedGeneration, report);
            if (!response.ok) {
              log.error(JSON.stringify({ component: "ASSTRADES_CLOUD_CRON", stage, status: response.status }));
              outcomes.push({ scanned: true, published: false, reason: "PUBLISH_REJECTED" });
              continue;
            }
            stage = "DELIVERY";
            let delivery = { sent: false, reason: "TRANSPORT_NOT_READY" };
            if (latestMonitor) {
              if (!expired() && env.CLOUD_DELIVERY_READY === "true") {
                const final = await store.read(), prefs = notificationChannels2(final, await store.readNotifications(), "CLOUD");
                const finalMonitor = await readMonitor2(env);
                if (final.mode === "CLOUD_ACTIVE" && final.tf === result.snapshot.tf && finalMonitor.markets.includes(market) && !result.monitor?.muted) {
                  const active3 = { telegram: channels.telegram && prefs.telegram, mobile: channels.mobile && prefs.mobile };
                  const primary = freshEntry(result.monitor, Date.now());
                  const ledger = deliveryLedger2(env.CONTROL_DB, "CLOUD");
                  if (active3.telegram || active3.mobile) {
                    const transport = await transportFactory(env, active3);
                    if (primary && active3.mobile) {
                      const identity = (e) => ({ ...e, id: ["ASSTRADES-V10", market, "ENTRY", primary.frame, primary.closed, primary.action, e.channel].join(":") });
                      const mobileLedger = { claim: (e, t) => ledger.claim(identity(e), t), finish: (e, ok) => ledger.finish(identity(e), ok) };
                      delivery = await coordinateDelivery2({ monitor: deliveryMonitor, snapshot: result.snapshot, previous: null, ledger: mobileLedger, settings: final, transport, channels: { mobile: true, telegram: false }, approved: true, automatic: true, provider: "CLOUD" });
                    }
                    const batch = await deliverCombined629({ monitor: result.monitor, snapshot: result.snapshot, prefs: finalMonitor, settings: final, transport, ledger, channels: active3, provider: "CLOUD", deliver: coordinateDelivery2, primary, deadline: nowMs + 3e5 });
                    delivery = { ...delivery, sent: delivery.sent || batch.sent, results: [...delivery.results ?? [], ...batch.results] };
                  }
                }
              }
            } else {
              if (!muted3 && !result.monitor?.report?.silent && env.CLOUD_DELIVERY_READY === "true" && typeof transportFactory === "function" && (channels.mobile || channels.telegram)) {
                const transport = await transportFactory(env, channels);
                const latest = await store.read();
                const prefs = notificationChannels2(latest, await store.readNotifications(), "CLOUD");
                delivery = await coordinateDelivery2({ monitor: deliveryMonitor, snapshot: result.snapshot, previous: result.previous, settings: latest, channels: { mobile: channels.mobile && prefs.mobile, telegram: !queued && channels.telegram && prefs.telegram }, transport, ledger: deliveryLedger2(env.CONTROL_DB, "CLOUD"), approved: true, automatic: true, provider: "CLOUD" });
                if (report && prefs.telegram && recovery?.status !== "RETRY") {
                  const sent = await drain2(env.CONTROL_DB, transport, Date.now(), env);
                  delivery = { ...delivery, sent: delivery.sent || sent.status === "SENT", results: [...delivery.results ?? [], sent], reason: sent.status };
                }
              }
            }
            if (recovery) log.log(JSON.stringify({ component: "ASSTRADES_RECOVERY", status: recovery.status }));
            log.log(JSON.stringify({ component: "ASSTRADES_CLOUD_CRON", scanned: true, published: true, sent: delivery.sent === true, reason: delivery.reason ?? null, results: (delivery.results ?? []).map((r) => ({ channel: r.channel, status: r.status, errorCode: r.errorCode ?? null, ...r.telegramDiagnostic ? { telegramDiagnostic: r.telegramDiagnostic } : {}, ...r.telegramParts ? { telegramParts: r.telegramParts } : {} })), autoOrders: false }));
            const diagnostics = {
              market,
              scanMs,
              elapsedMs: Date.now() - start,
              plannedImages: result.monitor?.report?.charts?.length ?? 0,
              timing: "wall_ms",
              dataRequests: requests,
              cpuMs: null,
              memoryBytes: null,
              wait: result.monitor?.dataReasons
            };
            log.log(JSON.stringify({ component: "629_MARKET_SCAN", ...diagnostics }));
            outcomes.push({ ...result, market, published: true, delivery, diagnostics });
          } catch (e) {
            const reason = e.waitReason ?? "MARKET_SCAN_FAILED";
            log.error(JSON.stringify({ component: "ASSTRADES_MARKET_SCAN_FAILED", market, stage, reason }));
            outcomes.push({ market, scanned: false, reason });
          }
        }
        return outcomes.length === 1 ? outcomes[0] : { scanned: outcomes.some((x) => x.scanned), markets: outcomes, autoOrders: false };
      } finally {
        if (release) await release();
      }
    } catch (e) {
      const msg = String(e?.message ?? "");
      const reason = /^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY|INVALID_SNAPSHOT|DB_UNAVAILABLE|INVALID_SETTINGS|UNSUPPORTED_TF)$/.test(msg) ? msg : "ERROR_" + (e?.name === "TimeoutError" ? "TIMEOUT" : e?.name === "TypeError" ? "TYPE" : "OTHER");
      log.error(JSON.stringify({ component: "ASSTRADES_CLOUD_CRON_FAILED", stage, reason }));
      throw Error("CLOUD_SCAN_FAILED");
    }
  })();
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
  return task;
}

// src/worker/v13ControlAdapter.mjs
var paths2 = /* @__PURE__ */ new Set(["/background/monitor", "/background/settings", "/background/claim", "/background/notifications", "/background/device-session", "/background/controls", "/background/lock", "/background/cron", "/background/readiness"]);
var origin2 = "https://asstrades-ship-it.github.io";
async function scheduledProvider629(event, env, ctx, {
  dispatch = dispatchHybrid,
  cloud = cloudScheduled2,
  read = () => backgroundStore2(env.CONTROL_DB).read()
} = {}) {
  if (hybridEnabled(env)) {
    let settings;
    try {
      settings = await read();
    } catch {
      return { scanned: false, reason: "CONTROL_UNAVAILABLE", autoOrders: false };
    }
    if (settings?.mode === "GITHUB_ACTIVE") return dispatch(event, env, ctx);
    if (settings?.mode !== "CLOUD_ACTIVE") return { scanned: false, reason: "INACTIVE", autoOrders: false };
  }
  if (env.CLOUD_SCAN_READY !== "true" || env.CLOUD_DELIVERY_READY !== "true" || env.CLOUD_CRON_READY !== "true") return;
  return cloud(event, env, ctx);
}
function withV13Controls2(existing) {
  return { ...existing, async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === "/background/hybrid") return hybridApi(request, env);
    if (hybridEnabled(env)) {
      if (path === "/background/claim") return Response.json({ ok: false, error: "HYBRID_CLAIM_REQUIRED" }, { status: 409 });
      if (path === "/background/snapshot") return snapshotApi2(request, env);
      if (path.startsWith("/background/delivery/")) return deliveryApi2(request, env);
      if (path === "/background/current-status" && request.method !== "OPTIONS") {
        const headers2 = { "Access-Control-Allow-Origin": origin2, "Cache-Control": "no-store" };
        if (request.method !== "POST" || typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return Response.json({ ok: false }, { status: 401, headers: headers2 });
        let mode;
        try {
          mode = (await backgroundStore2(env.CONTROL_DB).read()).mode;
        } catch {
          return Response.json({ ok: false, error: "CONTROL_UNAVAILABLE" }, { status: 503, headers: headers2 });
        }
        if (mode === "CLOUD_ACTIVE") return sendCurrentStatus2(request, env, headers2);
        const result = await dispatchHybrid({ scheduledTime: Date.now() }, env, ctx, { manualTest: true });
        return Response.json({ ok: result.dispatched, queued: result.dispatched, error: result.dispatched ? void 0 : result.reason, dispatchStatus: result.status ?? null, diagnostic: result.diagnostic ?? null }, { status: result.dispatched ? 202 : 503, headers: headers2 });
      }
      if (["/background/telegram-report", "/background/connectivity"].includes(path) && request.method !== "OPTIONS") return Response.json({ ok: false, error: "HYBRID_RUNNER_REQUIRED" }, { status: 503, headers: { "Access-Control-Allow-Origin": origin2, "Cache-Control": "no-store" } });
    }
    if (["/background/telegram-test", "/background/telegram-report", "/background/current-status"].includes(new URL(request.url).pathname)) {
      const headers2 = { "Access-Control-Allow-Origin": "https://asstrades-ship-it.github.io", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Cache-Control": "no-store" };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: headers2 });
      if (request.method !== "POST" || typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return Response.json({ ok: false }, { status: 401, headers: headers2 });
      if (new URL(request.url).pathname === "/background/current-status") return sendCurrentStatus2(request, env, headers2);
      if (new URL(request.url).pathname === "/background/telegram-report") return sendReports2(request, env, headers2);
      try {
        const transport = await cloudTransport2(env, { telegram: true, mobile: false });
        const sender = createDeliverySenders2(transport).telegram;
        if (!sender) throw Error("NOT_CONFIGURED");
        await sender({ channel: "telegram", id: "ASSTRADES-V10:BTCUSD:manual-test", messages: ["RESEARCH TEST \u2014 NOT A LIVE SIGNAL\nASSTRADES common server sender test. No order placed."] });
        return Response.json({ ok: true, account: "ASSTRADES" }, { headers: headers2 });
      } catch (e) {
        return Response.json({ ok: false, account: "ASSTRADES", reason: e?.name === "TypeError" ? "NETWORK_TYPE_ERROR" : e?.name === "TimeoutError" ? "TIMEOUT" : "DELIVERY_FAILED" }, { status: 503, headers: headers2 });
      }
    }
    if (new URL(request.url).pathname === "/background/connectivity") {
      const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
      if (request.method !== "POST") return reply({ ok: false }, 405);
      if (typeof env.CONTROL_TOKEN !== "string" || env.CONTROL_TOKEN.length < 32 || request.headers.get("Authorization") !== "Bearer " + env.CONTROL_TOKEN) return reply({ ok: false }, 401);
      const tf = new URL(request.url).searchParams.get("tf") || "5m";
      if (!["5m", "15m"].includes(tf)) return reply({ ok: false }, 400);
      const market = new URL(request.url).searchParams.get("market") ?? "BTCUSD";
      if (!MARKETS2.includes(market)) return reply({ ok: false }, 400);
      try {
        const rows = await loadCompletedCandles2(tf, { market });
        return reply({ ok: true, account: "ASSTRADES", market, tf, count: rows.length, lastOpen: rows.at(-1).ts, diagnosticOnly: true });
      } catch (e) {
        const reason = /^(UPSTREAM_HTTP_\d{3}|INVALID_OR_STALE_HISTORY)$/.test(e.message) ? e.message : "FETCH_FAILED";
        return reply({ ok: false, tf, reason, diagnosticOnly: true }, 503);
      }
    }
    if (!paths2.has(new URL(request.url).pathname)) return existing.fetch(request, env, ctx);
    const headers = { "Access-Control-Allow-Origin": origin2, "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Cache-Control": "no-store", "Vary": "Origin" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const r = await backgroundControlApi2(request, env);
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(headers)) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  }, async scheduled(event, env, ctx) {
    return scheduledProvider629(event, env, ctx);
  } };
}

// src/worker/production-entry.source.mjs
function chart629(chart) {
  return [1, 2, 3].includes(chart?.pageNumber) ? workerChartPng2(chart) : workerChartPng(chart);
}
var worker = withV13Controls2(production_entry_default);
var production_entry_source_default = worker;
export {
  chart629,
  telegramMonitor2 as currentMonitor629,
  monitorSettings2 as currentSettings629,
  production_entry_source_default as default,
  coordinateDelivery as deliver629,
  product09 as offlineProduct09,
  combinedPreview as preview629,
  sharedAlertSnapshot as snapshot629
};
/*! 629 Chart Masks
Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/
Upstream-Name: DejaVu fonts
Upstream-Author: Stepan Roh <src@users.sourceforge.net> (original author),
                  see /usr/share/doc/fonts-dejavu-core/AUTHORS for full list
Source: https://dejavu-fonts.github.io/

Files: *
Copyright: Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved.
 Bitstream Vera is a trademark of Bitstream, Inc.
 DejaVu changes are in public domain.
License: bitstream-vera
 Permission is hereby granted, free of charge, to any person obtaining a copy
 of the fonts accompanying this license ("Fonts") and associated
 documentation files (the "Font Software"), to reproduce and distribute the
 Font Software, including without limitation the rights to use, copy, merge,
 publish, distribute, and/or sell copies of the Font Software, and to permit
 persons to whom the Font Software is furnished to do so, subject to the
 following conditions:
 .
 The above copyright and trademark notices and this permission notice shall
 be included in all copies of one or more of the Font Software typefaces.
 .
 The Font Software may be modified, altered, or added to, and in particular
 the designs of glyphs or characters in the Fonts may be modified and
 additional glyphs or characters may be added to the Fonts, only if the fonts
 are renamed to names not containing either the words "Bitstream" or the word
 "Vera".
 .
 This License becomes null and void to the extent applicable to Fonts or Font
 Software that has been modified and is distributed under the "Bitstream
 Vera" names.
 .
 The Font Software may be sold as part of a larger software package but no
 copy of one or more of the Font Software typefaces may be sold by itself.
 .
 THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
 OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
 FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
 TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM OR THE GNOME
 FOUNDATION BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING
 ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES,
 WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF
 THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE
 FONT SOFTWARE.
 .
 Except as contained in this notice, the names of Gnome, the Gnome
 Foundation, and Bitstream Inc., shall not be used in advertising or
 otherwise to promote the sale, use or other dealings in this Font Software
 without prior written authorization from the Gnome Foundation or Bitstream
 Inc., respectively. For further information, contact: fonts at gnome dot
 org.
*/
