# 629 BULK H - Final Master Alert Engine Replay

Research-only replay using the fixed 7-day public Delta dataset also used for BULK G:

- UTC range: 2026-12-14 00:00 through 2026-12-21 00:00
- IST range: 2026-12-14 05:30 through 2026-12-21 05:30
- Markets: BTCUSD and ETHUSD
- Entry frames: 5m and 15m
- RR: 1:3 and 1:5
- Automatic orders: OFF
- Real Telegram: OFF

All BULK G reports and historical results remain unchanged.

## Corrected Entry Gate

- 1m and 3m both confirm positive only when WMA12 CLOSE and EMA21 CLOSE are both above EMA200 CLOSE.
- 1m and 3m both confirm negative only when WMA12 CLOSE and EMA21 CLOSE are both below EMA200 CLOSE.
- 1m and 3m PENDING/MIXED states do not independently create BUY/SELL entries.
- 5m WMA12 HIGH breakout or LOW breakdown is the primary entry trigger.
- WMA12 CLOSE crossover remains a READY LONG/SHORT signal.
- Confirmed retests remain eligible without another fresh crossover.
- Obstacles and all advisory indicators do not block signal notification.
- 1m and 3m MA-to-MA crossovers remain advisory only.

## Original G Versus Corrected H

| Metric | BULK G original | BULK H corrected |
|---|---:|---:|
| Raw candidate rows | 5,068 | 10,752 |
| Confirmed BUY/SELL entries | 0 | 436 entry notifications |
| BUY entries | 0 | 182 |
| SELL entries | 0 | 254 |
| Strong Movement BUY | 0 | 86 |
| Strong Movement SELL | 0 | 130 |
| Valid confirmed retests rejected | 1,307 | 228 corrected entries are confirmed-retest or crossover-retained cases |
| NO_FRESH_CROSSOVER | 8,584 | 0 |
| WAIT_DATA | 2,162 | 5,376 |
| WAIT_OBSTACLE | 6 | 0 |
| WAIT_TREND_CONFIRMATION | 0 | 0 |

The corrected H replay contains 436 primary entry notifications across RR and frame combinations. Trade rows include open entries and completed SL/TARGET/EXIT rows.

## WAIT_DATA Investigation

All replay-period 1m, 3m, 5m and 15m candle coverage was complete for the public seven-day range. The remaining 5,376 WAIT_DATA rows are concentrated in 5m replay cases where the 3m master trend is PENDING or where warmup/3m alignment validation cannot establish a confirmed 1m+3m pair. This is not represented as successful coverage; exact candidate rows preserve `trend1m`, `trend3m` and `rejection`.

No missing replay candle is silently removed.

## Files

- [Candidates CSV](./bulk-h-candidates.csv)
- [Trades CSV](./bulk-h-trades.csv)
- [Summary JSON](./bulk-h-summary.json)
- [Full JSON](./bulk-h-full.json)
- [Telegram mock JSON](./bulk-h-telegram-mocks.json)
