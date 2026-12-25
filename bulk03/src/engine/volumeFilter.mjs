export function volumeFilter(candles, { enabled = true, method = "SMA", multiplier = 1 } = {}) {
  if (!enabled) return { pass: true, state: "DISABLED" };
  if (!["SMA", "EMA"].includes(method) || ![1, 1.5, 2].includes(multiplier)) throw new Error("INVALID_VOLUME_SETTINGS");
  const values = candles.map(c => c.volume);
  if (values.length < 21 || values.some(v => !Number.isFinite(v) || v < 0)) return { pass: false, state: "WAIT_DATA" };
  const history = values.slice(0, -1);
  let baseline = history.slice(0, 20).reduce((a,b) => a+b, 0)/20;
  if (method === "SMA") baseline = history.slice(-20).reduce((a,b) => a+b, 0)/20;
  else for (const v of history.slice(20)) baseline += (2/21)*(v-baseline);
  if (baseline <= 0) return { pass: false, state: "WAIT_DATA" };
  const ratio = values.at(-1)/baseline;
  return { pass: ratio >= multiplier, state: ratio >= multiplier ? "PASS" : "LOW_VOLUME", baseline, ratio, method, multiplier };
}
