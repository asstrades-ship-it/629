export const RESOLUTION_MS = Object.freeze({
  "1m": 60 * 1000,
  "3m": 3 * 60 * 1000,
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "30m": 30 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "2h": 2 * 60 * 60 * 1000,
  "3h": 3 * 60 * 60 * 1000,
  "4h": 4 * 60 * 60 * 1000,
  "6h": 6 * 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
  "D": 24 * 60 * 60 * 1000,
  "1w": 7 * 24 * 60 * 60 * 1000,
  "W": 7 * 24 * 60 * 60 * 1000,
  "1M": 30 * 24 * 60 * 60 * 1000,
  "M": 30 * 24 * 60 * 60 * 1000
});

export function validateCandles(candles, {
  timeframe = "5m",
  nowMs = Date.now(),
  maxStaleMs = null,
  requireClosed = true,
  allowSynthetic = false
} = {}) {
  const tfMs = RESOLUTION_MS[timeframe];
  if (!tfMs) return { ok: false, state: "WAIT DATA", reason: `UNSUPPORTED_TIMEFRAME:${timeframe}`, candles: [] };
  if (!Array.isArray(candles) || candles.length === 0) return { ok: false, state: "WAIT DATA", reason: "EMPTY_CANDLES", candles: [] };

  const seenTs = new Set();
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
    if (requireClosed && (ts + tfMs) > nowMs) return { ok: false, state: "WAIT DATA", reason: `UNCLOSED_OR_FUTURE_CANDLE_AT_${i}`, candles: [] };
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
  const staleThreshold = maxStaleMs ?? (tfMs * 3);
  if ((nowMs - (lastCandle.ts + tfMs)) > staleThreshold) {
    return { ok: false, state: "WAIT DATA", reason: "STALE_CANDLE_FEED", candles: [] };
  }
  return { ok: true, state: "OK", reason: "VERIFIED", candles: normalized };
}
