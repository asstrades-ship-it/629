# ASSTRADES Worker research alerts

The existing automatic and Telegram switches, provider, readiness gates, bot identity check and ledger remain authoritative. No migration or new secret is needed. The optional Worker variable `ASSTRADES_ALERT_SETTINGS` accepts a JSON string. Example for a compact report with two charts and selected strategy triggers

```json
{
  "frames": ["5m", "15m"],
  "alertFrames": ["5m", "15m"],
  "alerts": ["cross", "break", "retest"],
  "strategies": ["S01", "S02", "S03", "S04"],
  "indicators": ["WMA12C", "EMA21C", "VWAP_STANDARD"],
  "details": false
}
```

- `frames` selects one to four reports. Defaults are 5m, 15m and 1h. Each photo uses up to 60 closed candles. Arrows compare price with the named line. Dashed lines mark frozen range boundaries or nearest available MA levels. Master MA counts price positions across WMA12C, WMA144C, EMA21C, EMA50C, EMA200C and VWAP_STANDARD. All six are shown individually by default.
- `alertFrames` defaults to 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h and 1d. The existing 5m or 15m scan samples the latest completed candle per timeframe. Faster intermediate changes can be missed.
- `alerts` defaults to status, cross (MA pairs), break (including failed breaks) and retest. Range and optional strategy events apply to frames in both lists. Ranges replay the available history after 200 candles of warmup. Older ranges can expire as history rolls. Optional `strategies` defaults to none and accepts S01–S04 and S08–S11 from strategies26. Empty alerts and strategies mute Telegram. Invalid settings also mute Telegram.
- Boolean switches `master`, `volume`, `atr`, `levels`, `charts` and `details` default to true. The first five control the new reports. Disable details to omit the original full dashboard and MTF appendix. Volume strength compares with the preceding 20 bars where supported.
- The extra reports stay in memory. A photo failure leaves the text delivered and logs a warning. No orders are submitted.

Run `node --test tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs` here with Node 24 for the SQLite integration fixture.
