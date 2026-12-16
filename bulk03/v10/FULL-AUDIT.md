# ASSTRADES Delta Monitor audit

Starting point [45a688a](https://github.com/asstrades-ship-it/delta-btc-monitor/tree/45a688add00816c7477d2ee6d49ef4f3b2f56a59) remains in Git history. The dashboard source was available from main 2248b8c. The Worker comes from the repair branch. The live version and readiness baseline are recorded in the [release plan](RELEASE-0015.md). The active Worker version matched the earlier source comparison. No production secrets, database records, routes, deployments or triggers were changed. No SMT PRO changes or order submission.

PASS identifies the specific check in the evidence column. FAIL identifies a failed criterion. MISSING distinguishes absent coverage or functionality. Browser and transport fixtures use simulated responses. Live production delivery is outside this run.

## Feature matrix

| Feature | Result | Evidence and scope |
|---|---|---|
| WMA12, WMA144, EMA21, EMA50, EMA200 | PASS | All H/C/L series match on closed bars. Close, 3 px default. |
| White background, blue/red bodies, original line colors, 1–6 px | PASS | Rendered [short](samples/short.png), [medium](samples/medium.png), [long](samples/long.png), [summary](samples/master.png). Mobile save and reload at 6 px. |
| Daily VWAP and H/C/L VWAP | PASS | Same 500-bar window and session reset. If the session starts before the window, VWAP uses available bars only. |
| AVWAP 15m, 1h, 4h | PASS | Shared anchor series, [1h example](samples/avwap.png). Crosses require two observations in one anchor. Bars at least as long as the anchor cannot confirm a cross. |
| RSI14, ADX14, ATR14 | PASS | Array parity, ADX warmup, [RSI example](samples/rsi.png). |
| SMA20, EMA20 volume and 1/1.5/2 thresholds | PASS | Prior completed average for filtering, current average for plotting. |
| Weak, Normal, Strong, Very Strong | PASS | Relative to prior SMA20 at 0.8, 1.2 and 1.5 boundaries. |
| D/W/M/Y CPR, previous OHLC and Fibonacci | PASS | Previous complete calendar periods, prior high to low retracements. Missing data suppresses levels. |
| 4h OHLC, midpoint, ORB | PASS | Last closed 4h and first completed hour after 05:30 IST. Dashboard and summary caption. |
| MTF support/resistance, breakout, breakdown, crossover, retest | PASS | Frozen range replay, nearby MA levels, reversal and intermediate event tests. |
| Individual and combined strategies, edit/save/disable | PASS | One persisted selection of built-in rules with configurable volume and reward. Opposing active sides yield WAIT. Empty selection retains legacy default rules. |
| Custom strategy formula editor and named portfolios | MISSING | Only built-in rules and their settings can be edited. |
| Entry, stop, target, reversal exit | PASS | Scheduled research scenarios use 1.5 ATR, stop first on ambiguous bars. Chart shows new setups. |
| Fees, slippage, funding, 1:3 and 1:5, CSV | PASS | Simulated next-bar fills, estimated costs. Actual realized ratios vary. Browser backtest uses 5m source and 5m/15m/30m/1h entries. |
| Seven Delta symbols | PASS | Public India product listing returned all seven live. Market history results below. |
| All ten chart and background decision intervals | PASS | Independent settings. Existing scheduler supports 5m or 15m report slots. Cron stays at minutes 02, 07, …, 57. |
| Background delivery outside BTCUSD | MISSING | Production account, snapshots, ledger and report endpoints remain BTCUSD only. Seven symbols available for chart and research. |
| Completed candles, stale guard, IST | PASS | Exact closed boundary, stale guards, unfinished spike excluded from 22 price lines and five studies. |
| Four default reports, independent switches | PASS | SQLite scheduled integration, 4 photos on a quiet 5m close. Saved choices override defaults. |
| Individual images | PASS | 22 price overlays plus RSI/ADX/ATR/volume on decision frame. All 39 renders including defaults exercised locally. |
| Separate CPR, Fibonacci, ORB and OHLC photos | PASS | Independent photos for four CPR periods, Fibonacci, ORB, prior day, [4h levels](samples/four-hour.png) and support range. Absent history yields WAIT DATA. |
| WAIT, BUY/SELL, SL, EXIT, target, breakout and retest | PASS | WAIT images with fallback, events add text. All photos off selects text only. |
| 1m/3m recovery and duplicate guards | PASS | Published checkpoints, missing history, overlapping scans, 300 replayable closes per frame. Captions have finite space. |
| Delivery after publication | PASS | Local D1 adapter, atomic enqueue, 429, delay, restart, partial completion, concurrent claims, uncertain acknowledgement and rejection. |
| Telegram isolation and transport | PASS | Trimmed encoded token, manual redirects, bot identity and receipt checks. |
| Master, Telegram, mobile and timed night silence | PASS | Separate preferences, IST window including midnight, saved via authenticated API. |
| Tap-to-chart switch | PASS | Service worker reads persisted preference and restricts navigation to app scope. Source inspection only. |
| Zoom, touch pan, vertical adjustment, crosshair and OHLC time | PASS | 390 × 844 Chromium touch test, [chart](samples/mobile-chart.png). |
| Persistent settings, duplicate controls, backtest | PASS | One shared HLC panel, [settings](samples/mobile-settings.png), [backtest](samples/mobile-backtest.png), reload and CSV link. |
| Live Telegram, mobile OS push and notification taps | MISSING | No live sends or physical device test. |
| D1 compatibility | PASS | Read-only inspection reported 24 rows read, zero written. Recreated 12 table definitions, applied 0015 and 0016 twice locally, 14 tables and integrity OK. |
| Active Worker, safety and rollback | PASS | Read-only version check, [release instructions](RELEASE-0015.md), local Wrangler 4.173.1 dry run 157.82 KiB, 43.44 KiB gzip without bindings. |
| Production resource headroom | MISSING | Staging load test required before release. |

## Public history inspection

Each query requested up to 500 bars ending at the completed boundary. The Worker validator accepted 69 returned histories including timestamps, continuity and OHLCV. OILUSD daily returned only 77 bars against a 200-bar minimum and stays in WAIT DATA.

| Market | 1m | 3m | 5m | 15m | 30m | 1h | 2h | 4h | 6h | 1d |
|---|---|---|---|---|---|---|---|---|---|---|
| BTCUSD | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 |
| ETHUSD | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 |
| SOLUSD | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 |
| XRPUSD | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 |
| XAUTUSD | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 243 |
| SLVONUSD | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 293 |
| OILUSD | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 500 | PASS 460 | PASS 307 | FAIL 77 |

## Individual strategy checks

Each rule passed bullish, bearish and neutral inputs. Counts are closed trades from a seeded synthetic week with 5m entries. Run `node samples/strategy-audit.mjs` to reproduce. These counts demonstrate execution only.

| ID | Rule | BUY / SELL / WAIT | Net 1:3 | Net 1:5 |
|---|---|---|---:|---:|
| S01 | WMA12 Pure Close Crossover | PASS | 61 | 24 |
| S02 | EMA21 Pure Close Crossover | PASS | 50 | 32 |
| S03 | WMA12 Support and Resistance | PASS | 73 | 33 |
| S04 | EMA21 Support and Resistance | PASS | 57 | 39 |
| S05 | WMA12 Breakout and Retest | PASS | 57 | 35 |
| S06 | EMA21 Breakout and Retest | PASS | 54 | 34 |
| S07 | Combined WMA12 + EMA21 MA Zone | PASS | 68 | 29 |
| S08 | MA Zone Breakout / Breakdown | PASS | 47 | 42 |
| S09 | MA Zone Retest | PASS | 63 | 28 |
| S10 | Previous Candle High / Low Close Break | PASS | 60 | 49 |
| S11 | Daily VWAP Crossover | PASS | 31 | 22 |
| S12 | AVWAP 15m Crossover | PASS | 52 | 40 |
| S13 | AVWAP 1H Crossover | PASS | 58 | 37 |
| S14 | AVWAP 4H Crossover | PASS | 41 | 34 |
| S15 | AVWAP 15m vs 1H Crossover | PASS | 33 | 25 |
| S16 | AVWAP 15m vs 4H Crossover | PASS | 31 | 21 |
| S17 | AVWAP 1H vs 4H Crossover | PASS | 24 | 10 |
| S18 | Combined AVWAP Alignment | PASS | 61 | 31 |
| S19 | WMA12 / WMA144 Crossover | PASS | 34 | 24 |
| S20 | EMA50 / EMA200 Crossover | PASS | 15 | 15 |
| S21 | ORB Breakout | PASS | 39 | 24 |
| S22 | ORB Retest | PASS | 39 | 24 |
| S23 | MA Zone + Previous Candle Break | PASS | 62 | 48 |
| S24 | MA Zone + Retest + Previous Candle Break | PASS | 53 | 33 |
| S25 | MA Zone + VWAP Confirmation | PASS | 61 | 31 |
| S26 | All Combined Strategy | PASS | 54 | 40 |

## Test and capacity evidence

[Commands](TELEGRAM-MONITOR.md#local-checks) ran with Node 24.22.3 and Chromium. The complete Node run passed 218 tests with no failures or skips. Browser requests were intercepted. No production notification or migration was exercised.

Replaying public BTCUSD responses through combinedPreview and sequential PNG rendering in Node took about 0.70 CPU seconds for four photos and 1.24 for 39. Report JSON measured 118,891 and 348,111 bytes respectively. Node process peak RSS ranged from 97 MiB through 133 MiB across runs. This includes runtime overhead and is not a Worker isolate measurement. Test the 128 MiB isolate budget before enabling all photos.

A normal run can use 11 history requests including an annual prefix, bot verification, 4–39 photo sends, optional text and push. Recovery can add another job. Each part requires two guarded D1 writes plus snapshot, enqueue, settings, cleanup and scanner operations. At 288 five-minute slots the four-photo case alone represents 2,304 part updates daily before index costs. Large photo sets and recovery risk exhausting low-plan subrequest or D1 query limits and hitting Telegram throttles. Check actual plan, D1 billed rows and Worker telemetry in staging. Review expired and uncertain jobs before release.
