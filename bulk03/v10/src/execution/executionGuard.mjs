import { EXECUTION_MODES, DELIVERY_STATES } from "../core/constants.mjs";
import { formatIstTimestamp } from "../core/istTime.mjs";

export function normalizeExecutionMode(mode) {
  const m = String(mode || "").trim().toUpperCase();
  if (m === EXECUTION_MODES.CLOUD_ACTIVE) return EXECUTION_MODES.CLOUD_ACTIVE;
  if (m === EXECUTION_MODES.GITHUB_ACTIVE) return EXECUTION_MODES.GITHUB_ACTIVE;
  return EXECUTION_MODES.STOP_ALL;
}

export function canExecuteInMode({
  requestedRunner,
  activeMode,
  scannerEnabled = false,
  cloudflareReachable = true,
  cloudflareStillActiveUnknown = false
}) {
  const mode = normalizeExecutionMode(activeMode);
  if (!scannerEnabled || mode === EXECUTION_MODES.STOP_ALL) {
    return { allowed: false, reason: "MODE_STOP_ALL_OR_SCANNER_OFF" };
  }
  if (requestedRunner === "CLOUD") {
    return mode === EXECUTION_MODES.CLOUD_ACTIVE
      ? { allowed: true, reason: "CLOUD_EXCLUSIVE_VERIFIED" }
      : { allowed: false, reason: `CLOUD_DENIED_IN_${mode}` };
  }
  if (requestedRunner === "GITHUB") {
    if (mode !== EXECUTION_MODES.GITHUB_ACTIVE) return { allowed: false, reason: `GITHUB_DENIED_IN_${mode}` };
    if (!cloudflareReachable || cloudflareStillActiveUnknown) return { allowed: false, reason: "FAIL_CLOSED_CLOUDFLARE_UNVERIFIED" };
    return { allowed: true, reason: "GITHUB_EXCLUSIVE_VERIFIED" };
  }
  return { allowed: false, reason: "UNKNOWN_RUNNER" };
}

export function buildEventIdentity({ market, strategy, timeframe, eventType, candleTs }) {
  return `${String(market).toUpperCase()}|${String(strategy).toUpperCase()}|${String(timeframe)}|${String(eventType).toUpperCase()}|${Number(candleTs)}`;
}

export function transitionDeliveryState(currentState, outcome) {
  const curr = String(currentState || DELIVERY_STATES.PENDING).toUpperCase();
  if (outcome === "CLAIM") {
    if (curr === DELIVERY_STATES.SENT || curr === DELIVERY_STATES.UNCERTAIN || curr === DELIVERY_STATES.SENDING) {
      return { nextState: curr, allowed: false, reason: "NO_BLIND_RETRY_ON_SENT_OR_UNCERTAIN" };
    }
    return { nextState: DELIVERY_STATES.SENDING, allowed: true, reason: "CLAIMED" };
  }
  if (outcome === "HTTP_OK_API_OK") return { nextState: DELIVERY_STATES.SENT, allowed: true, reason: "DELIVERED" };
  if (outcome === "TIMEOUT_OR_AMBIGUOUS") return { nextState: DELIVERY_STATES.UNCERTAIN, allowed: true, reason: "MARKED_UNCERTAIN_DO_NOT_BLIND_RETRY" };
  if (outcome === "HTTP_ERR_OR_API_ERR") return { nextState: DELIVERY_STATES.FAILED, allowed: true, reason: "MARKED_FAILED" };
  return { nextState: curr, allowed: false, reason: "UNKNOWN_OUTCOME" };
}

export function formatTelegramAlertMessage(payload = {}) {
  const fmt = (v) => (v === undefined || v === null || v === "" ? "UNAVAILABLE" : String(v));
  const lines = [
    `Market: ${fmt(payload.market)}`,
    `Timeframe: ${fmt(payload.timeframe)}`,
    `Strategy: ${fmt(payload.strategy)}`,
    `IST Candle Close: ${payload.candleCloseTs ? formatIstTimestamp(payload.candleCloseTs) : "UNAVAILABLE"}`,
    `Price: ${fmt(payload.price)}`,
    `Trend: ${fmt(payload.trend)}`,
    `MA Zone: ${fmt(payload.maZone)}`,
    `VWAP Alignment: ${fmt(payload.vwapAlignment)}`,
    `Support/Resistance: ${fmt(payload.supportResistance)}`,
    `Breakout/Retest: ${fmt(payload.breakoutRetest)}`,
    `Previous Candle Break: ${fmt(payload.prevCandleBreak)}`,
    `Action: ${fmt(payload.action)}`,
    `Reason: ${fmt(payload.reason)}`,
    `Confirmation: ${fmt(payload.confirmation)}`,
    `Invalidation: ${fmt(payload.invalidation)}`
  ];
  if (payload.action === "BUY" || payload.action === "SELL") {
    lines.push(`Entry: ${fmt(payload.entry)}`);
    lines.push(`SL: ${fmt(payload.sl)}`);
    lines.push(`Quantity: ${fmt(payload.quantity)}`);
    lines.push(`Risk: ${fmt(payload.risk)}`);
    lines.push(`Targets: ${fmt(payload.targets)}`);
  }
  if (payload.chartImageUrl !== undefined) lines.push(`Candle Chart Image: ${fmt(payload.chartImageUrl)}`);
  if (payload.dailySummary0530Ist !== undefined) lines.push(`05:30 IST Daily Summary: ${fmt(payload.dailySummary0530Ist)}`);
  return lines.join("\n");
}
