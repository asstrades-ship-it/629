# ASSTRADES BTCUSD Telegram monitor

## Mobile controls

Unlock alerts with the existing control password. Open **Telegram charts and alert settings**, select **Load settings**, edit the switches and choose **Save and apply**. The Worker reads the saved preferences on each scheduled scan. Loading or saving also applies indicator visibility and widths to the main chart on this device.

The Telegram switch changes only the Telegram notification channel. The master automatic switch, mobile push, scanner mode, schedule, readiness checks and ASSTRADES bot identity remain independent. The existing authenticated manual test and individual report endpoints are explicit requests. They do not start the scanner.

The dashboard uses the PWA from main commit 2248b8c because the Worker branch carried an older EMA20 dashboard. Both the Worker and the browser now use the same EMA21, WMA, VWAP and ATR implementations with a 500-bar window. A regression test compares the published dashboard modules with the Worker modules. The live price can change before a bar closes. Indicator values use closed bars.

## Images and settings

| Sample using synthetic data | Default |
| --- | --- |
| [1m / 3m / 5m](samples/short.png) | On |
| [15m / 30m / 1h](samples/medium.png) | On |
| [2h / 4h](samples/long.png) | Off |
| [Master Summary](samples/master.png) | Off |

Each panel shows up to 60 completed bars. Blue indicates bullish candles and red indicates bearish candles. Header times are UTC closes. Dashed horizontal lines mark frozen range boundaries or nearby MA levels. Master MA counts the price positions relative to WMA12, WMA144, EMA21, EMA50, EMA200 and standard daily VWAP. The five close lines and standard VWAP default to 3 px. Each H/C/L line has a separate switch and width from 1 to 6 px.

The optional ASSTRADES_ALERT_SETTINGS JSON variable supplies defaults until preferences are saved. An example follows.

```json
{
  "frames": ["1m","3m","5m","15m","30m","1h","2h","4h"],
  "summary": true,
  "indicators": ["WMA12C","WMA12H","EMA21C","VWAP_STANDARD"],
  "widths": {"WMA12H": 2},
  "strategies": ["S01","S02"],
  "alerts": ["status","cross","break","retest"],
  "details": false
}
```

- The four alert types default to enabled. S01 through S26 are individually opt-in. S24 evaluates a confirmed component retest of WMA12 or EMA21 with the existing zone and previous-bar conditions. The original dashboard appendix can be hidden with details.
- The frames list selects report groups. The optional alertFrames list defaults to all ten supported intervals. Status and pair changes use alertFrames. Range transitions and strategy triggers use the intersection of both lists. The existing 5m or 15m schedule samples the latest closed bar, so intermediate changes on faster frames can be missed.
- Volume strength uses the previous 20 bars where available. Ranges are reconstructed from the available history after warmup. Older ranges can roll out of the window. Extra panels stay in memory. Text precedes photos and remains delivered if an automatic photo fails.

## Production comparison and review

Read-only comparison with delta-monitor-pro-v10 version 8bf31fba-1e65-4856-a794-fe7acc2397e8 at 100% traffic confirmed the 500-bar Delta request and 12-second timeout. The deployed source also contained Telegram fixes absent from the GitHub Worker base. The PR carries over the authenticated telegram-test and telegram-report routes, photo receipt checks, trimmed and encoded bot token, manual redirects, sanitized failure logging and text fallback.

The proposed additive migration [0015_monitor.sql](migrations/0015_monitor.sql) is required for dashboard saves. It creates an ASSTRADES-only preference table. It has only been exercised locally. Before migration the scanner can use the environment defaults. The existing notification settings table stores the Telegram channel flag. Both changes are saved in one D1 batch. No live database, secrets, cron settings or deployment pins were changed.

## Local checks

Run these from bulk03/v10 with Node 24 and Python Playwright with Chromium.

```sh
node --test tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs
python tests/mobile_dashboard.py
node samples/render.mjs
```

The scheduled test uses in-memory SQLite with a D1 adapter and simulated Delta and Telegram responses. The 390 px browser test intercepts HTTP requests. Live delivery and production Worker resource usage remain unverified.
