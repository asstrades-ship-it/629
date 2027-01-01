export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_START_MINUTES_IST = 5 * 60 + 30;

export function toIstDate(epochMs) {
  return new Date(Number(epochMs) + IST_OFFSET_MS);
}

export function formatIstTimestamp(epochMs) {
  const d = toIstDate(epochMs);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} IST`;
}

export function getDailySessionStartMs(epochMs) {
  // IST 05:30 is UTC midnight. These windows align to UTC multiples.
  return Math.floor(Number(epochMs) / DAY_MS) * DAY_MS;
}

export function getAvwap15mAnchorMs(epochMs) {
  const fifteenMinMs = 15 * 60 * 1000;
  return Math.floor(Number(epochMs) / fifteenMinMs) * fifteenMinMs;
}

export function getAvwap1hAnchorMs(epochMs) {
  // IST 05:30 is UTC midnight. These windows align to UTC multiples.
  return Math.floor(Number(epochMs) / 3600000) * 3600000;
}

export function getAvwap4hAnchorMs(epochMs) {
  // IST 05:30 is UTC midnight. These windows align to UTC multiples.
  return Math.floor(Number(epochMs) / 14400000) * 14400000;
}

export function getCalendarPeriodRange(period, epochMs, offsetPeriods = 0) {
  const p = String(period).toUpperCase();
  const offset = Number(offsetPeriods) || 0;
  const d = toIstDate(epochMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();

  if (p === "D") {
    const start = getDailySessionStartMs(epochMs) + offset * DAY_MS;
    return { period: "D", startMs: start, endMs: start + DAY_MS };
  }
  if (p === "W") {
    const istMidnight = Date.UTC(y, m, day);
    const dow = new Date(istMidnight).getUTCDay();
    const daysSinceMonday = dow === 0 ? 6 : dow - 1;
    let weekStart = istMidnight - daysSinceMonday * DAY_MS - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1000;
    if (epochMs < weekStart) weekStart -= 7 * DAY_MS;
    weekStart += offset * 7 * DAY_MS;
    return { period: "W", startMs: weekStart, endMs: weekStart + 7 * DAY_MS };
  }
  if (p === "M") {
    let monthIdx = m;
    const firstOfMonthSessionStart = Date.UTC(y, monthIdx, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1000;
    if (epochMs < firstOfMonthSessionStart) monthIdx -= 1;
    monthIdx += offset;
    const startMs = Date.UTC(y, monthIdx, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1000;
    const endMs = Date.UTC(y, monthIdx + 1, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1000;
    return { period: "M", startMs, endMs };
  }
  if (p === "Y") {
    let yearVal = y;
    const jan1SessionStart = Date.UTC(yearVal, 0, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1000;
    if (epochMs < jan1SessionStart) yearVal -= 1;
    yearVal += offset;
    const startMs = Date.UTC(yearVal, 0, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1000;
    const endMs = Date.UTC(yearVal + 1, 0, 1) - IST_OFFSET_MS + SESSION_START_MINUTES_IST * 60 * 1000;
    return { period: "Y", startMs, endMs };
  }
  throw new Error(`UNSUPPORTED_CALENDAR_PERIOD: ${period}`);
}
