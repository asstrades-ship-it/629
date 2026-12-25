# 629 Android Telegram acceptance plan

**Pending separate approval. No live delivery or production change is authorized.**

## Offline evidence

The six synthetic BTCUSD images in [previews17](previews17/) use the real HD renderer. The [manifest](previews17/manifest.json) records the 5m close, signal, levels and exact marker for each case. Regenerate with `node scripts/preview17.mjs` from this directory. No network, scanner or transport runs. The 5m entry panel is row two on the left. Other timeframes show chart-only status.

The approved 10 visible lines are WMA12 and WMA144 high, close and low, plus EMA21, EMA50, EMA200 and daily VWAP close. EMA50 and EMA200 high and low remain selectable. Existing saved lists win, including older explicit 14-line lists. No existing database was migrated. The local 0017 SQL changes only fallback values for missing preferences on future runs. Do not replay that migration on an installed database.

## Controlled Android run after approval

1. Record approval for an isolated test bot, one private test chat, time window and maximum message count. Confirm the test recipient without recording tokens. Keep production, scheduled delivery and orders disabled. Use the same local build and synthetic fixtures. Never forward a live signal.
2. Record the device model, Android and Telegram versions, notification permission, battery restrictions, network and current IST time. Capture initial settings. Confirm BTCUSD alone, Image 1 alone and no periodic WAIT. Check the ten selected lines before saving anything.
3. First send only one distinctly labelled synthetic test entry with Image 1. Confirm the correct chat, notification, market, side, IST close, entry, SL and target. Stop if the response lacks a receipt or the wrong recipient or duplicate appears. Never retry an uncertain write automatically.
4. Only within the approved cap, exercise the image matrix below. Use a unique test event per row. For the HD row, inspect the 5m panel at full resolution, including marker, retest, axis and levels. Compare to the offline fixture. Test a locked phone and reopen Telegram. Record actual delay, message IDs, order and enabled pages. Mask identifiers in shared evidence.
5. Replay the same event key after restart. Require zero extra messages. Check independent BUY, SELL and terminal EXIT, SL and TARGET if approved. WAIT, HOLD, standalone MA crosses, warning and recovery are chart or history checks and must not become new automatic Telegram entries. Confirm the original cycle remains intact.
6. Stop on mismatch, unexpected sends, rate limit, ambiguous response or missing receipt. Save redacted evidence. Restore isolated settings and disable the test transport. No promotion or production restart follows acceptance.

| Images 1/2/3 | Expected pages with mandatory fresh entry text |
|---|---|
| 000 | None |
| 100 | 1 |
| 010 | 2 |
| 001 | 3 |
| 110 | 1, 2 |
| 101 | 1, 3 |
| 011 | 2, 3 |
| 111 | 1, 2, 3 |

## Cloud scanner review

- The local Worker integration fixture logged 11 data requests per market. The direct cloud path fetches one product and ten histories sequentially. Seven selected markets would mean 77 data requests before notification traffic. Only BTCUSD starts enabled. Hybrid dispatch has a separate execution path.
- The product timeout is 8 seconds and each history allows 12 seconds. The nominal timeout sum is 128 seconds per market. Multiple slow markets can exceed the 300-second lease. Expiry checks around a scan cannot cancel an in-flight request. The slot claim and lease reduce overlap but later markets can miss a slot. Test deadline propagation and fair market rotation before expanding coverage.
- A 2160 x 4050 RGB chart allocates 26,248,050 bytes including scanline bytes, about 25 MiB before compression, histories and upload buffers. Avoid concurrent image renders. The scanner log reports wall time only. Mocked clocks and null CPU and memory fields cannot establish deployed headroom.
- A fixture reported insufficient 1m warm-up. Verify the upstream feed returns enough anchor history before trusting every frame. Preserve WAIT on incomplete data. A claimed slot or an ambiguous delivery can require manual reconciliation. Check snapshot generation, ledger and outbox before any retry.
- Before any production decision, separately verify Node 24 and obtain authorized runtime evidence for CPU, memory, subrequests, database activity, late slots and delivery receipts. No Cloudflare account was queried or changed.
