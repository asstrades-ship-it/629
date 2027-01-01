import {
  getDailySessionStartMs,
  getAvwap15mAnchorMs,
  getAvwap1hAnchorMs,
  getAvwap4hAnchorMs
} from "../core/istTime.mjs";

export function calcWma(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || period <= 0 || values.length < period) return out;
  const denom = (period * (period + 1)) / 2;
  const direct = () => {
    for (let i = period - 1; i < values.length; i++) {
      let weightedSum = 0;
      for (let j = 0; j < period; j++) weightedSum += values[i - period + 1 + j] * (j + 1);
      out[i] = weightedSum / denom;
    }
    return out;
  };
  // Keep the original coercion and NaN recovery behavior for unusual inputs.
  if (!Number.isSafeInteger(period)) return direct();
  const numeric = new Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value !== null && !['number', 'string', 'boolean'].includes(typeof value)) return direct();
    const n = Number(value);
    if (!Number.isFinite(n)) return direct();
    numeric[i] = n;
  }
  // A sliding weighted sum makes each subsequent WMA point O(1), rather than
  // multiplying every candle in every overlapping window. Periodic rebasing
  // bounds floating-point drift without changing the closed-candle inputs.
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

export function calcEma(values, period) {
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

export function calcRsi(values, period = 14) {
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
  out[period] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? Math.abs(diff) : 0)) / period;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function calcAtr(candles, period = 14) {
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

export function calcAdx(candles, period = 14) {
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
    const pdi = (100 * sP) / sTr;
    const mdi = (100 * sM) / sTr;
    return pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi);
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

export function calcAnchoredVwapSeries(candles5m, anchorFn) {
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

export function evaluateMaZone(close, wma12, ema21, { trendFilterEnabled = true } = {}) {
  if (!Number.isFinite(close) || !Number.isFinite(wma12) || !Number.isFinite(ema21)) {
    return { state: "UNAVAILABLE", allowedSide: "NONE", upper: null, lower: null };
  }
  const upper = Math.max(wma12, ema21);
  const lower = Math.min(wma12, ema21);
  if (close > upper) return { state: "STRONG BULLISH", allowedSide: trendFilterEnabled ? "LONG" : "BOTH", upper, lower };
  if (close < lower) return { state: "STRONG BEARISH", allowedSide: trendFilterEnabled ? "SHORT" : "BOTH", upper, lower };
  return { state: "MIXED / WAIT", allowedSide: trendFilterEnabled ? "WAIT" : "BOTH", upper, lower };
}

export function evaluateVwapAlignment(price, avwap15m, avwap1h, avwap4h) {
  if (![price, avwap15m, avwap1h, avwap4h].every(Number.isFinite)) return "UNAVAILABLE";
  if (price > avwap15m && avwap15m > avwap1h && avwap1h > avwap4h) return "BULLISH";
  if (price < avwap15m && avwap15m < avwap1h && avwap1h < avwap4h) return "BEARISH";
  return "MIXED";
}

export function detectShortAnchorCrossovers5m(candles5m, avwap15mSeries, avwap1hSeries, avwap4hSeries) {
  const events = [];
  for (let i = 1; i < candles5m.length; i++) {
    const resetOccurred =
      getAvwap15mAnchorMs(candles5m[i - 1].ts) !== getAvwap15mAnchorMs(candles5m[i].ts) ||
      getAvwap1hAnchorMs(candles5m[i - 1].ts) !== getAvwap1hAnchorMs(candles5m[i].ts) ||
      getAvwap4hAnchorMs(candles5m[i - 1].ts) !== getAvwap4hAnchorMs(candles5m[i].ts);
    if (resetOccurred) continue;

    const pPrev = candles5m[i - 1].close, pCurr = candles5m[i].close;
    const a15Prev = avwap15mSeries[i - 1], a15Curr = avwap15mSeries[i];
    const a1hPrev = avwap1hSeries[i - 1], a1hCurr = avwap1hSeries[i];
    const a4hPrev = avwap4hSeries[i - 1], a4hCurr = avwap4hSeries[i];

    if ([pPrev, pCurr, a15Prev, a15Curr].every(Number.isFinite)) {
      if (pPrev <= a15Prev && pCurr > a15Curr) {
        events.push({ ts: candles5m[i].ts, type: "AVWAP15M_CROSS_UP", mappedHigherTimeframes: ["15m", "30m", "1h", "4h"] });
      } else if (pPrev >= a15Prev && pCurr < a15Curr) {
        events.push({ ts: candles5m[i].ts, type: "AVWAP15M_CROSS_DOWN", mappedHigherTimeframes: ["15m", "30m", "1h", "4h"] });
      }
    }
    if ([a15Prev, a15Curr, a1hPrev, a1hCurr].every(Number.isFinite)) {
      if ((a15Prev <= a1hPrev && a15Curr > a1hCurr) || (a15Prev >= a1hPrev && a15Curr < a1hCurr)) {
        events.push({ ts: candles5m[i].ts, type: "AVWAP_15M_1H_CROSS", mappedHigherTimeframes: ["15m", "1h", "4h"] });
      }
    }
    if ([a1hPrev, a1hCurr, a4hPrev, a4hCurr].every(Number.isFinite)) {
      if ((a1hPrev <= a4hPrev && a1hCurr > a4hCurr) || (a1hPrev >= a4hPrev && a1hCurr < a4hCurr)) {
        events.push({ ts: candles5m[i].ts, type: "AVWAP_1H_4H_CROSS", mappedHigherTimeframes: ["1h", "4h"] });
      }
    }
  }
  return events;
}

export function stepRetestState(prevState, candle, level, side) {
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

export function computeIndicatorBundle(candles5m, {projectAnchors=false}={}) {
  const closes = candles5m.map((c) => c.close);
  const volumes = candles5m.map((c) => c.volume);
  const wma12 = calcWma(closes, 12);
  const wma144 = calcWma(closes, 144);
  const ema21 = calcEma(closes, 21);
  const ema50 = calcEma(closes, 50);
  const ema200 = calcEma(closes, 200);
  const dailyVwap = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getDailySessionStartMs);
  const avwap15m = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getAvwap15mAnchorMs);
  const avwap1h = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getAvwap1hAnchorMs);
  const avwap4h = projectAnchors ? null : calcAnchoredVwapSeries(candles5m, getAvwap4hAnchorMs);
  const rsi14 = calcRsi(closes, 14);
  const adx14 = calcAdx(candles5m, 14);
  const atr14 = calcAtr(candles5m, 14);
  const volEma20 = calcEma(volumes, 20);
  const volSma20 = calcSma(volumes, 20);
  const volMa20 = volEma20; // legacy compatibility

  const orbByIndex = new Array(candles5m.length).fill(null);
  const span=candles5m[1]?.ts-candles5m[0]?.ts;
  let session = null, high = -Infinity, low = Infinity, first = 0;
  for (let i = 0; i < candles5m.length; i++) {
    const c = candles5m[i], start = getDailySessionStartMs(c.ts);
    if (start !== session) { session = start; high = -Infinity; low = Infinity; first=i; }
    if (c.ts < start + 3600000) { high = Math.max(high,c.high); low = Math.min(low,c.low);  }
    else if (span>0 && span<=3600000 && candles5m[first].ts===start && (i-first)>=3600000/span) orbByIndex[i] = {high,low};
  }

  return { wma12, wma144, ema21, ema50, ema200, dailyVwap, avwap15m, avwap1h, avwap4h, rsi14, adx14, atr14, volMa20, volSma20, volEma20, orbByIndex };
}

export function calcSma(values, period) {
  const out = Array(values.length).fill(null); let sum = 0;
  for (let i=0;i<values.length;i++) { sum += values[i]; if(i>=period) sum-=values[i-period]; if(i>=period-1) out[i]=sum/period; }
  return out;
}
