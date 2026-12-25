import { STRATEGIES_26 } from "../core/constants.mjs";
import { evaluateMaZone, evaluateVwapAlignment } from "./indicators.mjs";

export function evaluateStrategySignal(strategyId, ctx) {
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

  const crossUp = (aP, bP, aC, bC) => [aP, bP, aC, bC].every(Number.isFinite) && aP <= bP && aC > bC;
  const crossDown = (aP, bP, aC, bC) => [aP, bP, aC, bC].every(Number.isFinite) && aP >= bP && aC < bC;

  // Compare prices within the same anchor. A VWAP reset alone is not a cross.
  const anchor={S11:86400000,S12:900000,S13:3600000,S14:14400000,S15:900000,S16:900000,S17:3600000}[id];
  if(anchor&&Math.floor(prev.ts/anchor)!==Math.floor(curr.ts/anchor))return {action:'WAIT',reason:'ANCHOR_RESET'};
  switch (id) {
    case "S01": return crossUp(prevClose, w12Prev, close, w12) ? { action: "BUY", reason: "CLOSE_CROSSED_ABOVE_WMA12" } : crossDown(prevClose, w12Prev, close, w12) ? { action: "SELL", reason: "CLOSE_CROSSED_BELOW_WMA12" } : { action: "WAIT", reason: "NO_WMA12_CLOSE_CROSS" };
    case "S02": return crossUp(prevClose, e21Prev, close, e21) ? { action: "BUY", reason: "CLOSE_CROSSED_ABOVE_EMA21" } : crossDown(prevClose, e21Prev, close, e21) ? { action: "SELL", reason: "CLOSE_CROSSED_BELOW_EMA21" } : { action: "WAIT", reason: "NO_EMA21_CLOSE_CROSS" };
    case "S03": return !Number.isFinite(w12) ? { action: "WAIT", reason: "UNAVAILABLE_WMA12" } : (curr.low <= w12 && close > w12) ? { action: "BUY", reason: "WMA12_SUPPORT_BOUNCE" } : (curr.high >= w12 && close < w12) ? { action: "SELL", reason: "WMA12_RESISTANCE_REJECTION" } : { action: "WAIT", reason: "NO_WMA12_SR_TEST" };
    case "S04": return !Number.isFinite(e21) ? { action: "WAIT", reason: "UNAVAILABLE_EMA21" } : (curr.low <= e21 && close > e21) ? { action: "BUY", reason: "EMA21_SUPPORT_BOUNCE" } : (curr.high >= e21 && close < e21) ? { action: "SELL", reason: "EMA21_RESISTANCE_REJECTION" } : { action: "WAIT", reason: "NO_EMA21_SR_TEST" };
    case "S05": return retestState?.confirmed && retestState.direction === "LONG" ? { action: "BUY", reason: "WMA12_RETEST_OK_LONG" } : retestState?.confirmed && retestState.direction === "SHORT" ? { action: "SELL", reason: "WMA12_RETEST_OK_SHORT" } : { action: "WAIT", reason: retestState?.phase || "WAIT_WMA12_RETEST" };
    case "S06": return retestState?.confirmed && retestState.direction === "LONG" ? { action: "BUY", reason: "EMA21_RETEST_OK_LONG" } : retestState?.confirmed && retestState.direction === "SHORT" ? { action: "SELL", reason: "EMA21_RETEST_OK_SHORT" } : { action: "WAIT", reason: retestState?.phase || "WAIT_EMA21_RETEST" };
    case "S07": { const z = evaluateMaZone(close, w12, e21); return z.state === "STRONG BULLISH" ? { action: "BUY", reason: "MA_ZONE_STRONG_BULLISH" } : z.state === "STRONG BEARISH" ? { action: "SELL", reason: "MA_ZONE_STRONG_BEARISH" } : { action: "WAIT", reason: z.state }; }
    case "S08": { const zp = evaluateMaZone(prevClose, w12Prev, e21Prev), zc = evaluateMaZone(close, w12, e21); return zp.state !== "STRONG BULLISH" && zc.state === "STRONG BULLISH" ? { action: "BUY", reason: "MA_ZONE_BREAKOUT" } : zp.state !== "STRONG BEARISH" && zc.state === "STRONG BEARISH" ? { action: "SELL", reason: "MA_ZONE_BREAKDOWN" } : { action: "WAIT", reason: "NO_MA_ZONE_BREAK" }; }
    case "S09": { const z = evaluateMaZone(close, w12, e21); return z.upper !== null && curr.low <= z.upper && close > z.upper ? { action: "BUY", reason: "MA_ZONE_UPPER_RETEST" } : z.lower !== null && curr.high >= z.lower && close < z.lower ? { action: "SELL", reason: "MA_ZONE_LOWER_RETEST" } : { action: "WAIT", reason: "NO_MA_ZONE_RETEST" }; }
    case "S10": return prevClose <= prev.high && close > prev.high ? { action: "BUY", reason: "CLOSE_BROKE_PREV_HIGH" } : prevClose >= prev.low && close < prev.low ? { action: "SELL", reason: "CLOSE_BROKE_PREV_LOW" } : { action: "WAIT", reason: "NO_PREV_HL_BREAK" };
    case "S11": return crossUp(prevClose, dvPrev, close, dv) ? { action: "BUY", reason: "CROSSED_ABOVE_DAILY_VWAP" } : crossDown(prevClose, dvPrev, close, dv) ? { action: "SELL", reason: "CROSSED_BELOW_DAILY_VWAP" } : { action: "WAIT", reason: "NO_DAILY_VWAP_CROSS" };
    case "S12": return crossUp(prevClose, a15Prev, close, a15) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP15M" } : crossDown(prevClose, a15Prev, close, a15) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP15M" } : { action: "WAIT", reason: "NO_AVWAP15M_CROSS" };
    case "S13": return crossUp(prevClose, a1hPrev, close, a1h) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP1H" } : crossDown(prevClose, a1hPrev, close, a1h) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP1H" } : { action: "WAIT", reason: "NO_AVWAP1H_CROSS" };
    case "S14": return crossUp(prevClose, a4hPrev, close, a4h) ? { action: "BUY", reason: "CROSSED_ABOVE_AVWAP4H" } : crossDown(prevClose, a4hPrev, close, a4h) ? { action: "SELL", reason: "CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP4H_CROSS" };
    case "S15": return crossUp(a15Prev, a1hPrev, a15, a1h) ? { action: "BUY", reason: "AVWAP15M_CROSSED_ABOVE_AVWAP1H" } : crossDown(a15Prev, a1hPrev, a15, a1h) ? { action: "SELL", reason: "AVWAP15M_CROSSED_BELOW_AVWAP1H" } : { action: "WAIT", reason: "NO_AVWAP15M_1H_CROSS" };
    case "S16": return crossUp(a15Prev, a4hPrev, a15, a4h) ? { action: "BUY", reason: "AVWAP15M_CROSSED_ABOVE_AVWAP4H" } : crossDown(a15Prev, a4hPrev, a15, a4h) ? { action: "SELL", reason: "AVWAP15M_CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP15M_4H_CROSS" };
    case "S17": return crossUp(a1hPrev, a4hPrev, a1h, a4h) ? { action: "BUY", reason: "AVWAP1H_CROSSED_ABOVE_AVWAP4H" } : crossDown(a1hPrev, a4hPrev, a1h, a4h) ? { action: "SELL", reason: "AVWAP1H_CROSSED_BELOW_AVWAP4H" } : { action: "WAIT", reason: "NO_AVWAP1H_4H_CROSS" };
    case "S18": { const al = evaluateVwapAlignment(close, a15, a1h, a4h); return al === "BULLISH" ? { action: "BUY", reason: "AVWAP_STACK_BULLISH" } : al === "BEARISH" ? { action: "SELL", reason: "AVWAP_STACK_BEARISH" } : { action: "WAIT", reason: `AVWAP_${al}` }; }
    case "S19": return crossUp(w12Prev, w144Prev, w12, w144) ? { action: "BUY", reason: "WMA12_CROSSED_ABOVE_WMA144" } : crossDown(w12Prev, w144Prev, w12, w144) ? { action: "SELL", reason: "WMA12_CROSSED_BELOW_WMA144" } : { action: "WAIT", reason: "NO_WMA12_144_CROSS" };
    case "S20": return crossUp(e50Prev, e200Prev, e50, e200) ? { action: "BUY", reason: "EMA50_CROSSED_ABOVE_EMA200" } : crossDown(e50Prev, e200Prev, e50, e200) ? { action: "SELL", reason: "EMA50_CROSSED_BELOW_EMA200" } : { action: "WAIT", reason: "NO_EMA50_200_CROSS" };
    case "S21": return !orb ? { action: "WAIT", reason: "ORB_UNAVAILABLE" } : (prevClose <= orb.high && close > orb.high) ? { action: "BUY", reason: "ORB_HIGH_BREAKOUT" } : (prevClose >= orb.low && close < orb.low) ? { action: "SELL", reason: "ORB_LOW_BREAKDOWN" } : { action: "WAIT", reason: "NO_ORB_BREAKOUT" };
    case "S22": return !orb ? { action: "WAIT", reason: "ORB_UNAVAILABLE" } : (curr.low <= orb.high && close > orb.high) ? { action: "BUY", reason: "ORB_HIGH_RETEST_HOLD" } : (curr.high >= orb.low && close < orb.low) ? { action: "SELL", reason: "ORB_LOW_RETEST_HOLD" } : { action: "WAIT", reason: "NO_ORB_RETEST" };
    case "S23": { const z = evaluateMaZone(close, w12, e21); return z.state === "STRONG BULLISH" && close > prev.high ? { action: "BUY", reason: "MA_ZONE_BULL_AND_PREV_HIGH" } : z.state === "STRONG BEARISH" && close < prev.low ? { action: "SELL", reason: "MA_ZONE_BEAR_AND_PREV_LOW" } : { action: "WAIT", reason: "NO_MA_ZONE_PREV_BREAK" }; }
    case "S24": { const z = evaluateMaZone(close, w12, e21); return z.state === "STRONG BULLISH" && retestState?.confirmed && retestState.direction === "LONG" && close > prev.high ? { action: "BUY", reason: "MA_ZONE_RETEST_PREV_HIGH" } : z.state === "STRONG BEARISH" && retestState?.confirmed && retestState.direction === "SHORT" && close < prev.low ? { action: "SELL", reason: "MA_ZONE_RETEST_PREV_LOW" } : { action: "WAIT", reason: "NO_MA_ZONE_RETEST_PREV_BREAK" }; }
    case "S25": { const z = evaluateMaZone(close, w12, e21), al = evaluateVwapAlignment(close, a15, a1h, a4h); return z.state === "STRONG BULLISH" && al === "BULLISH" ? { action: "BUY", reason: "MA_ZONE_AND_AVWAP_BULLISH" } : z.state === "STRONG BEARISH" && al === "BEARISH" ? { action: "SELL", reason: "MA_ZONE_AND_AVWAP_BEARISH" } : { action: "WAIT", reason: "MA_ZONE_VWAP_MISMATCH" }; }
    case "S26": { const z = evaluateMaZone(close, w12, e21), al = evaluateVwapAlignment(close, a15, a1h, a4h); return z.state === "STRONG BULLISH" && al === "BULLISH" && Number.isFinite(e200) && close > e200 ? { action: "BUY", reason: "ALL_COMBINED_BULLISH" } : z.state === "STRONG BEARISH" && al === "BEARISH" && Number.isFinite(e200) && close < e200 ? { action: "SELL", reason: "ALL_COMBINED_BEARISH" } : { action: "WAIT", reason: "ALL_COMBINED_NOT_ALIGNED" }; }
    default: return { action: "WAIT", reason: "UNHANDLED" };
  }
}
