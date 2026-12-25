# 629 release checklist · HOLD

Draft candidate 3644ad7 compared with d5651bc. No production mutations, real delivery, merge, deployment or secret changes. No changes to strategies, default WMA12 CLOSE, fees, stops, order locks, 529 or V7.

## Passed

- [x] Read-only Cloudflare check. Worker 629, active version 90f915e4-d9e6-416e-8f0e-5922bfd07223. CONTROL_DB matched the expected D1 ID. Both VAPID, both Telegram and both control token bindings present. All three readiness flags true. D1 reported CLOUD_ACTIVE and 5m. One cron at 2-59/5 * * * *. GitHub remains the standby by design.
- [x] Local Miniflare 4.20260730.0 and workerd 1.20260730.1 with isolated D1, disposable keys, authenticated no-send crypto check, zero outbound calls during that check and a mock-only outbound service for all scheduled traffic. Health returned CLOUD_ACTIVE and autoOrders false.
- [x] Scheduled ten-frame WAIT, BUY and SELL. One intercepted push per scan, three Telegram PNGs, exactly one text on actionable signals and none on WAIT. Repeat triggers skipped. No network requests to real recipients.
- [x] 322/322 local checks, comprising 295 main, 7 standalone Worker and 20 modular integration checks. Includes all previous 320 and new redirect and glyph isolation tests. Zero skipped. Worker source checks and mocked release safeguards passed.
- [x] All six production UNCERTAIN records still present at inspection, with zero retries and empty payloads. An audit-only copy is outside Git. The saved production cleanup expired all six aged synthetic rows locally. Candidate retained all six across scans. Never import the audit copy into a delivery queue. No receipt inferred.

## Mobile transport

Saved production source reproduced TRANSPORT_ERROR with zero requests at the intercepted push endpoint. The d5651bc sender completed signing and encryption, then threw a TypeError because workerd rejects the Fetch redirect value error. A synthetic-only diagnostic captured the exception. The production snapshot uses this same option. The fixed sender uses manual mode, rejects redirects as PUSH_REDIRECT and sends credentials only to the original validated URL. A 201 mock now produces SENT. This establishes a pre-dispatch defect. The 187 historical failures lack per-attempt cause data. Provider acceptance, device validity and production VAPID pairing remain unverified.

## Performance and visual evidence

Linux workerd process CPU in milliseconds including local D1, scheduled scan, publication, cryptography, three PNGs and mocked delivery. Ten-millisecond sampling granularity. Four runs per scenario, each followed by a duplicate trigger outside timing.

| Case | First | Three warmed runs | Warm median |
|---|---:|---|---:|
| d5651bc WAIT, push rejected locally | 1900 | 1000, 740, 790 | 790 |
| Candidate WAIT | 1880 | 910, 800, 720 | 800 |
| Candidate BUY | 2090 | 850, 640, 690 | 690 |
| Candidate SELL | 1360 | 1070, 940, 710 | 940 |

No reliable end-to-end CPU savings demonstrated. The new bounded cache shares only coverage masks (at most 384 × 2048 bytes plus overhead). Opaque pixels skip blending and compression streams from the raw buffer without constructing an intermediate Blob. No runtime dependencies added. Byte-for-byte comparison of all six image pairs passed on Node 24.22.3 with fixed synthetic inputs. Both chart panels retain 2880×2640, actionable summaries 1440×1220, WAIT 1440×940. The 20×22 glyphs, colours, layout and MA widths are unchanged.

| Synthetic fixture | Before | After |
|---|---|---|
| BUY chart 1 | [PNG](previews05/BUY-before-1.png) | [PNG](previews05/BUY-after-1.png) |
| BUY chart 2 | [PNG](previews05/BUY-before-2.png) | [PNG](previews05/BUY-after-2.png) |
| BUY summary | [PNG](previews05/BUY-before-3.png) | [PNG](previews05/BUY-after-3.png) |
| SELL chart 1 | [PNG](previews05/SELL-before-1.png) | [PNG](previews05/SELL-after-1.png) |
| SELL chart 2 | [PNG](previews05/SELL-before-2.png) | [PNG](previews05/SELL-after-2.png) |
| SELL summary | [PNG](previews05/SELL-before-3.png) | [PNG](previews05/SELL-after-3.png) |

## Outstanding release gates

- [ ] No isolated hosted 629 target was identified. Before promotion, use an approved isolated Worker with matching compatibility date 2026-12-13 and account CPU limits, test D1 only, no live cron and intercepted transports. Local compatibility date was 2026-07-30. The API returned no explicit CPU limit. Measure complete scheduled WAIT, BUY, SELL and recovery runs. Confirm headroom and no exceededCpu outcomes. Local process CPU cannot establish billable isolate CPU.
- [ ] Verify authenticated no-send diagnostics against approved target bindings. Obtain separate approval for controlled device and Telegram receipt tests. Never replay historical records. Keep the private audit copy because old production cleanup can still expire rows.
- [ ] Recheck version, bindings, scheduler, D1 and auto orders OFF before approval. Resolve workflow differences with main. Require separate merge and deployment authorization. The release job switches all traffic. Hold on drift or missing evidence.
- [ ] After approved release, monitor several five-minute cycles for CPU, channel-specific outcomes, duplicate claims, uncertain writes and device receipts. On regression halt promotion and obtain rollback approval for the recorded prior version. Preserve D1 and verify scheduler ownership and order locks after rollback.

## Local reproduction

Run in bulk03/v10 on Linux with a temporary npm prefix for test tooling. The Worker has no Miniflare dependency.

```sh
node --test --test-isolation=none tests/*.test.mjs src/github/*.test.mjs src/worker/*.test.mjs
REVIEW_WORKER=src/worker/production-entry.mjs node tests/bulk01.test.mjs
TEST_MODULAR=1 node src/worker/monitor.integration.test.mjs
baseline=$(mktemp)
git show d5651bc:bulk03/v10/src/worker/production-entry.mjs > "$baseline"
node scripts/compare05.mjs "$baseline"
prefix=$(mktemp -d)
npm install --prefix "$prefix" --ignore-scripts --no-audit --no-fund miniflare@4.20260730.0
for s in '' BUY SELL; do SIGNAL="$s" node scripts/workerd05.mjs "$prefix"; done
```
