# Historical chart verification · release pending

Tested revision e5eea1a2330525cd2c514f57efaa9b541e86c5c1. Worker SHA-256 e3a5a709a5cedd0fd3244eda7c5cd7509232c7b41449b5ed264302b540f99373. Auto orders OFF.

## TEST — NOT LIVE ENTRY

| Decision | Completed 5m candle in IST | BTCUSD close | Charts | Summary |
|---|---|---:|---|---|
| BUY | 22 Apr 2026 09:15 | 77,545 | [1m–15m](previews06/BUY-1.png) · [30m–4h](previews06/BUY-2.png) | [MTF](previews06/BUY-3.png) |
| SELL | 23 May 2026 05:00 | 75,639 | [1m–15m](previews06/SELL-1.png) · [30m–4h](previews06/SELL-2.png) | [MTF](previews06/SELL-3.png) |
| WAIT | 5 Jun 2026 06:00 | 63,883.50 | [1m–15m](previews06/WAIT-1.png) · [30m–4h](previews06/WAIT-2.png) | [MTF](previews06/WAIT-3.png) |

Source [Delta India public OHLCV](https://api.india.delta.exchange/v2/history/candles?resolution=5m&symbol=BTCUSD&start=1780272000&end=1780704000). Offline input in previews06/delta.json.gz contains 500 completed native candles per timeframe per example. Each is a separate snapshot with no open position. Selected historical examples illustrate the existing default WMA12 CLOSE decisions. They do not estimate performance. No persisted monitor override was found. Saved indicator subsets and widths were tested separately.

## Verified

- 327 checks passed (300 main, 7 standalone Worker and 20 modular integration). Zero failed or skipped. Five new tests cover historical decisions, pixel comparisons, settings and session boundaries.
- All 24 panels passed independent OHLCV, WMA12/144, EMA21/50/200, Wilder ATR14, SMA20 volume, prior-volume ratios and daily VWAP comparisons. Each of 1,440 candles was checked for body colour and applicable wicks. Both colours appeared in every panel. The standard VWAP uses completed 5m typical prices weighted by volume and resets at UTC midnight, 05:30 IST. Incomplete VWAP histories remain unavailable. The ten-frame summary may therefore show WAIT DATA.
- Renderer honors selected overlays, H/L off by default and width 3 unless overridden. Labels identify lines beside price and signed indicator-minus-close difference. Green replaces blue for bullish candles as explicitly requested. Red, volume colours, MA palette, interpolated font and image sizes retained. No changes to strategies, stops or fees.
- Run node scripts/historical06.mjs to regenerate offline and node --test --test-isolation=none tests/historical06.test.mjs to compare pixels and calculations.

## Release gates

- PASS read-only version 90f915e4-d9e6-416e-8f0e-5922bfd07223 at 100%, expected D1 binding, CLOUD_ACTIVE 5m, one cron 2-59/5 * * * *, six uncertain Telegram records with zero retries. Do not replay.
- PASS local isolated workerd with disposable credentials and intercepted destinations. Authenticated crypto check made no outbound calls. Each WAIT produced three photos, BUY and SELL three photos plus text. Repeated scans were suppressed. Two full local process CPU readings per case in ms were WAIT 1740/1000, BUY 1210/870, SELL 1360/630.
- PASS manual workflow syntax, exact revision and digest, mocked success and rejection of version drift, changed cron and missing binding.
- PENDING hosted CPU headroom, production credential pairing and real recipient acceptance. No hosted staging target was available. Require an approved isolated target matching the production compatibility date and limits. Test with external delivery disabled before separately authorized receipt tests.
- PENDING approval for merge and production deployment. The manual job requires main, production environment, ALLOW_629_RELEASE and the complete approved revision. Recheck drift before promotion. The job changes all traffic. Observe several five-minute cycles and stop on CPU or delivery errors, unexpected duplicates or order lock changes. With rollback authorization restore the recorded prior version without touching D1 or replaying messages.
