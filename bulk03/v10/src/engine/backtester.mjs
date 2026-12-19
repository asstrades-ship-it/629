import {commonVwap,applyCommonVwap} from './commonVwap.mjs';
import { normalizeVolumeFilter, evaluateVolumeFilter } from "./volumeFilter.mjs";
import { getCalendarPeriodRange } from "../core/istTime.mjs";
import {advanceRetests,confirmedRetest,consensus} from "./studies.mjs";
import {STRATEGIES_26} from "../core/constants.mjs";
import { computeIndicatorBundle } from "./indicators.mjs";
import { evaluateStrategySignal } from "./strategies26.mjs";

export function roundToTick(price, tickSize = 0.5) {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return price;
  return Math.round(price / tickSize) * tickSize;
}

export function aggregateEntryCandles(base, timeframe, cutoff = Infinity) {
  const n = ({"5m":1,"15m":3,"30m":6,"1h":12})[timeframe];
  if (!n) throw new Error("UNSUPPORTED_ENTRY_TIMEFRAME");
  const step = 300000, span = n * step, out = [];
  let group = [];
  let previous = -Infinity;
  for (const c of base) {
    if (!Number.isSafeInteger(c.ts) || c.ts % step || c.ts <= previous) throw new Error("INVALID_OR_NON_MONOTONIC_TIMESTAMP");
    previous = c.ts;
    if (group.length && c.ts !== group.at(-1).ts + step) group = [];
    if (c.ts % span === 0) group = [];
    if (!group.length && c.ts % span !== 0) continue;
    group.push(c);
    if (group.length === n) {
      if (c.ts + step <= cutoff) out.push({ts:group[0].ts, open:group[0].open, high:Math.max(...group.map(x=>x.high)), low:Math.min(...group.map(x=>x.low)), close:c.close, volume:group.reduce((a,x)=>a+x.volume,0)});
      group = [];
    }
  }
  return out;
}

export function sizeNetTrade({side, entry, stop, budget, capital, spec, fx, rr, fundingHours=24}) {
  if (!['LONG','SHORT'].includes(side) || !Number.isFinite(entry) || !Number.isFinite(stop) || entry<=0 || stop<=0 || (side==='LONG'?stop>=entry:stop<=entry)) return null;
  const d = side === "LONG" ? 1 : -1, f=spec.feeRate||0, slip=spec.slippagePct||0, tick=spec.tickSize, unit=spec.contractSizeUsd*fx;
  const stopFill=roundToTick(stop*(1-d*slip),tick);
  const funding=entry*(spec.fundingRatePer8h||0)*fundingHours/8;
  const loss=(d*(entry-stopFill)+f*(entry+stopFill)+funding)*unit;
  if (!(loss>0 && unit>0 && tick>0 && budget>0 && capital>0)) return null;
  const lot=spec.lotSize||1;
  const margin=entry*unit*((spec.marginRate||0.05)+f);
  const qty=Math.floor(Math.min(budget/loss,capital/margin)/lot)*lot;
  if (!(qty>=lot)) return null;
  const targetFill=(rr*loss/unit+d*entry+f*entry+funding)/(d-f);
  const raw=targetFill/(1-d*slip);
  const target=(d===1?Math.ceil(raw/tick):Math.floor(raw/tick))*tick;
  if (!(target>0 && d*(target-entry)>0)) return null;
  return {qty,target,plannedRiskInr:loss*qty};
}

export function runBacktest({
  strategyId,
  market = "BTCUSD",
  timeframe = "15m",
  period = "D",
  periodOffset = 0,
  referenceMs = Date.now(),
  candles5m,
  initialCapitalInr = 10000,
  riskPercent = 5,
  usdInr = 85,
  netRr = 3,
  compounding = false,
  slVariant = "ATR15",
  warmupCandles = 250,
  fundingHours = 24,
  allowReentry = false,
  volumeFilter = {},
  contractSpec = {
    lotSize: 1,
    tickSize: 0.5,
    contractSizeUsd: 1,
    marginRate: 0.05,
    feeRate: 0.0005,
    slippagePct: 0.0002,
    fundingRatePer8h: 0.0001
  }
}) {
  if (![3, 5].includes(Number(netRr))) {
    throw new Error(`INVALID_NET_RR:${netRr} — only 1:3 and 1:5 are allowed`);
  }

  const ids=Array.isArray(strategyId)?[...new Set(strategyId)]:[strategyId];
  if(!ids.length||ids.some(id=>!STRATEGIES_26.some(s=>s.id===id)))throw Error('INVALID_STRATEGY');
  strategyId=ids.join('+');
  if(![initialCapitalInr,usdInr,riskPercent].every(x=>Number.isFinite(Number(x))&&Number(x)>0)||riskPercent>100)throw Error('INVALID_CAPITAL_OR_RISK');
  const volCfg = normalizeVolumeFilter(volumeFilter);
  const range = getCalendarPeriodRange(period, referenceMs, periodOffset);
  const base = candles5m;
  const entryCandles = aggregateEntryCandles(base, timeframe, referenceMs);
  const baseBundle = computeIndicatorBundle(base);
  const bundle = computeIndicatorBundle(entryCandles);
  const span = ({"5m":1,"15m":3,"30m":6,"1h":12})[timeframe]*300000;
  const byTs = new Map(base.map((c,i)=>[c.ts,i]));
  applyCommonVwap(bundle,commonVwap(base,referenceMs),entryCandles,span,referenceMs);
  bundle.orbByIndex=entryCandles.map(c=>baseBundle.orbByIndex[byTs.get(c.ts+span-300000)] ?? null);
  const retests={};
  let processed=-1;

  const windowIndices = [];
  for (let i = 0; i < entryCandles.length; i++) {
    const ts = entryCandles[i].ts;
    if (ts >= range.startMs && ts < range.endMs && i >= warmupCandles) {
      windowIndices.push(i);
    }
  }

  let capitalInr = Number(initialCapitalInr);
  let openPosition = null;
  const trades = [];
  let consecutiveLosses = 0;
  let maxConsecutiveLosses = 0;
  let peakEquity = capitalInr;
  let maxDrawdownInr = 0;
  let grossPnlInr = 0;
  let netPnlInr = 0;
  let totalFeesInr = 0;

  for (let wIdx = 0; wIdx < windowIndices.length; wIdx++) {
    const i = windowIndices[wIdx];
    const c = entryCandles[i];
    const nextCandle = i + 1 < entryCandles.length ? entryCandles[i + 1] : null;

    let exitedThisBar = false;
    if (openPosition) {
      const pos = openPosition;
      const hitSl = pos.side === "LONG" ? c.low <= pos.slPrice : c.high >= pos.slPrice;
      const hitTp = pos.side === "LONG" ? c.high >= pos.tpPrice : c.low <= pos.tpPrice;
      const gappedPastSl = pos.side === "LONG" ? c.open < pos.slPrice : c.open > pos.slPrice;

      let exitReason = null;
      let rawExitPrice = null;
      if (gappedPastSl) {
        exitReason = "GAP_SL";
        rawExitPrice = c.open;
      } else if (hitSl && hitTp) {
        exitReason = "SL_FIRST";
        rawExitPrice = pos.slPrice;
      } else if (hitSl) {
        exitReason = "SL";
        rawExitPrice = pos.slPrice;
      } else if (hitTp) {
        exitReason = "TP";
        rawExitPrice = pos.tpPrice;
      }

      if (exitReason !== null && rawExitPrice !== null) {
        const slipFactor = contractSpec.slippagePct || 0;
        const exitPrice = roundToTick(
          pos.side === "LONG" ? rawExitPrice * (1 - slipFactor) : rawExitPrice * (1 + slipFactor),
          contractSpec.tickSize
        );
        const priceDeltaUsd = pos.side === "LONG"
          ? (exitPrice - pos.entryPrice) * pos.qty * contractSpec.contractSizeUsd
          : (pos.entryPrice - exitPrice) * pos.qty * contractSpec.contractSizeUsd;

        const grossTradeInr = priceDeltaUsd * usdInr;
        const exitFeeInr = Math.abs(exitPrice * pos.qty * contractSpec.contractSizeUsd) * (contractSpec.feeRate || 0) * usdInr;
        const holdingHours = Math.max(0, (c.ts - pos.entryTs) / (3600 * 1000));
        const fundingInr = Math.abs(pos.entryPrice * pos.qty * contractSpec.contractSizeUsd) * (contractSpec.fundingRatePer8h || 0) * (holdingHours / 8) * usdInr;
        const tradeFeesInr = pos.entryFeeInr + exitFeeInr + fundingInr;
        const netTradeInr = grossTradeInr - tradeFeesInr;

        capitalInr += netTradeInr;
        grossPnlInr += grossTradeInr;
        netPnlInr += netTradeInr;
        totalFeesInr += tradeFeesInr;

        if (capitalInr > peakEquity) peakEquity = capitalInr;
        const dd = peakEquity - capitalInr;
        if (dd > maxDrawdownInr) maxDrawdownInr = dd;

        if (netTradeInr < 0) {
          consecutiveLosses += 1;
          if (consecutiveLosses > maxConsecutiveLosses) maxConsecutiveLosses = consecutiveLosses;
        } else {
          consecutiveLosses = 0;
        }

        trades.push({
          strategyId, market, timeframe, period, side: pos.side,
          entryTs: pos.entryTs, exitTs: c.ts, entryPrice: pos.entryPrice, exitPrice,
          slPrice: pos.slPrice, tpPrice: pos.tpPrice, qty: pos.qty, exitReason,
          grossPnlInr: Number(grossTradeInr.toFixed(2)),
          feesInr: Number(tradeFeesInr.toFixed(2)),
          netPnlInr: Number(netTradeInr.toFixed(2)),
          equityAfterInr: Number(capitalInr.toFixed(2))
        });
        openPosition = null;
        exitedThisBar = true;
      }
    }

    if(ids.some(id=>['S05','S06','S24'].includes(id))){
      while(processed<i){processed++;advanceRetests(retests,entryCandles[processed],bundle,processed);}
    }
    if (!openPosition && (!exitedThisBar || allowReentry) && nextCandle && nextCandle.ts === c.ts+span && nextCandle.ts < range.endMs) {
      const sig=consensus(ids.map(id=>evaluateStrategySignal(id,{i,candles:entryCandles,...bundle,orb:bundle.orbByIndex[i],retestState:confirmedRetest(id,retests)})));
      if (sig.action === "BUY" || sig.action === "SELL") {
        if (!evaluateVolumeFilter({...volCfg,volume:c.volume,volSma20:bundle.volSma20[i-1],volEma20:bundle.volEma20[i-1]}).pass) continue;
        const side = sig.action === "BUY" ? "LONG" : "SHORT";
        const baseCapital = compounding ? Math.max(0, capitalInr) : Number(initialCapitalInr);
        const riskBudgetInr = baseCapital * (Number(riskPercent) / 100);
        const slipFactor = contractSpec.slippagePct || 0;
        const entryPrice = roundToTick(
          side === "LONG" ? nextCandle.open * (1 + slipFactor) : nextCandle.open * (1 - slipFactor),
          contractSpec.tickSize
        );
        const atrVal = bundle.atr14[i];
        if (slVariant !== "ORIGINAL" && !(Number.isFinite(atrVal) && atrVal > 0)) continue;
        const slPrice = roundToTick(slVariant === "ORIGINAL" ? (side === "LONG" ? c.low : c.high) : entryPrice + (side === "LONG" ? -1 : 1)*Math.max(contractSpec.tickSize,atrVal*1.5),contractSpec.tickSize);
        const sizing = sizeNetTrade({side,entry:entryPrice,stop:slPrice,budget:riskBudgetInr,capital:capitalInr,spec:contractSpec,fx:usdInr,rr:Number(netRr),fundingHours});
        if (sizing) {
          const {qty,target:tpPrice}=sizing;
          const entryFeeInr = Math.abs(entryPrice * qty * contractSpec.contractSizeUsd) * (contractSpec.feeRate || 0) * usdInr;
          openPosition = { side, entryTs: nextCandle.ts, entryPrice, slPrice, tpPrice, qty, entryFeeInr };
        }
      }
    }
  }

  const csvHeader = ["strategy_id,market,timeframe,period,side,entry_ts,exit_ts,entry_price,exit_price,sl_price,tp_price,qty,exit_reason,gross_pnl_inr,fees_inr,net_pnl_inr,equity_after_inr,volume_enabled,volume_ma_type,volume_multiplier"];
  const csvRows = trades.map((t) => [
    t.strategyId, t.market, t.timeframe, t.period, t.side, t.entryTs, t.exitTs,
    t.entryPrice, t.exitPrice, t.slPrice, t.tpPrice, t.qty, t.exitReason,
    t.grossPnlInr, t.feesInr, t.netPnlInr, t.equityAfterInr, volCfg.enabled, volCfg.maType, volCfg.multiplier
  ].join(","));

  return {
    strategyId, market, timeframe, period: range.period, periodStartMs: range.startMs, periodEndMs: range.endMs,
    initialCapitalInr: Number(initialCapitalInr), riskPercent: Number(riskPercent),
    initialRiskBudgetInr: Number(initialCapitalInr) * (Number(riskPercent) / 100),
    usdInr: Number(usdInr), netRr: Number(netRr), compounding: Boolean(compounding), slVariant,
    entryCandleCount: entryCandles.length,
    fundingPlanningHours: fundingHours,
    volumeFilter: volCfg,
    winRate: trades.length ? 100*trades.filter(t=>t.netPnlInr>0).length/trades.length : 0,
    profitFactor: trades.some(t=>t.netPnlInr<0) ? trades.filter(t=>t.netPnlInr>0).reduce((a,t)=>a+t.netPnlInr,0)/-trades.filter(t=>t.netPnlInr<0).reduce((a,t)=>a+t.netPnlInr,0) : null,
    totalTrades: trades.length,
    buy: trades.filter((t) => t.side === "LONG").length,
    sell: trades.filter((t) => t.side === "SHORT").length,
    win: trades.filter((t) => t.netPnlInr > 0).length,
    loss: trades.filter((t) => t.netPnlInr < 0).length,
    breakeven: trades.filter((t) => t.netPnlInr === 0).length,
    openPositions: openPosition ? 1 : 0,
    grossPnlInr: Number(grossPnlInr.toFixed(2)),
    netPnlInr: Number(netPnlInr.toFixed(2)),
    feesInr: Number(totalFeesInr.toFixed(2)),
    maxDrawdownInr: Number(maxDrawdownInr.toFixed(2)),
    consecutiveLosses: maxConsecutiveLosses,
    finalEquityInr: Number(capitalInr.toFixed(2)),
    trades,
    csvHistory: [csvHeader, ...csvRows].join("\n")
  };
}

export function runSmaVsEmaBacktestComparison(params={}) {
 const multiplier=params.multiplier??1;
 const run=(enabled,maType)=>runBacktest({...params,volumeFilter:{enabled,maType,multiplier}});
 return {off:run(false,"SMA20"),sma20:run(true,"SMA20"),ema20:run(true,"EMA20")};
}
