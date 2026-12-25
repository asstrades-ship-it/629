# 629 Development Progress

Branch: `629-alert-control-repair-2026-12-23`
Checkpoint base: `e31584e`

## Completed in this session
- Added master-trend ON gating and filter failure aggregation changes in the existing strategy module.
- Rebuilt the Worker bundle after source changes.
- Preserved automatic orders OFF and production deployment HOLD.

## Unresolved
- Focused `conditions629` tests currently fail 3 of 26 cases. The remaining mismatch is a 15m master `WAIT_MASTER_TREND_DATA` result despite the master filter being OFF, plus dependent BUY and SELL fixtures.
- No local commit has been made for the unverified source changes.

## Pending bulk work
- Finish OFF bypass through source and Worker candidate validation, then run the focused tests.
- Complete and verify WMA entry/strong-entry/exit/recovery alerts, VWAP cross/retest alerts, and independent notification controls.
- Verify HD charts, image selection, settings synchronization, Telegram delivery controls, and the background scanner.
- Run the complete regression and integration suite. Keep backtesting deferred until manual live-alert confirmation.

## Continuation
1. Continue independent chart, image, Telegram settings and scanner work without waiting on the current filter failures.
2. Return to the three filter test failures before integration.
3. Run focused tests, full regression, Worker build/check and permitted integration checks.
4. Commit verified 629-only files locally. Never edit 529, expose secrets, enable automatic orders, or deploy production.

## Independent validation update
- Focused chart, output-control, scanner-delivery, Telegram client/transport and monitor integration suites passed 56/56.
- Existing tests confirm Image 1/2/3 selections persist, image delivery follows enabled settings, notification settings preserve automatic/mobile flags, Telegram writes are guarded against duplicates and uncertainty, and scanner delivery remains locked in tests.
- Filter failures remain unresolved and block final integration. No live Telegram send, full regression, Node 24 validation, or local commit has been completed.

## Bulk implementation update
- Added closed-candle strong WMA12 HIGH/LOW alerts, daily VWAP crossover and retest events, and active-plan WMA channel warning/recovery/close-exit messages in the existing monitor path.
- Rebuilt and checked the Worker bundle successfully. Worker bundle current; SHA-256 6f5bdf8f73fd77a1d407dcc9fbaaf73e383fc5ee496a96d47cd12a3bc7dce2bd.
- Node syntax checks for the edited monitor and strategy modules and git diff --check passed.
- Detailed entry-filter assertions and feature-specific integration tests remain pending. Keep deployment HOLD and backtest deferred.

## Implementation mode update
- Independent entry filters report OFF and are excluded from enabled-filter failure aggregation. The 15m master gate is guarded by 	rend15m and enabled 1m/3m/other trend checks are gated at final entry validation. Detailed filter assertions remain unverified.
- Chart panels now expose BUY/SELL/WAIT alignment for all generated frames and include an exact completed signal marker with side, price and close timestamp.
- Added strong WMA and VWAP cross/retest events to information-event routing so event-based image selection can include them.
- Existing settings validation/persistence, image 1/2/3 selection, Telegram transport, cloud scanner routing and ledger deduplication modules remain wired through monitor settings, reportParts, deliveryCoordinator and the Worker scheduler. No change was needed to those existing implementations in this pass.
- Basic validation passed: Worker build, Worker bundle check and syntax checks for modified modules. No detailed regression suite was repeated per request.
- Current pending items: PowerShell stage testing of filter cases, chart marker/status rendering, image routing, settings persistence, Cloudflare scanner and duplicate suppression. No production deployment or backtest.

Checkpoint b9c4bc7 saved. Strong entry classification and recovery tests 6/6 PASS. Next: chronological missed candle recovery and Telegram routing. Production HOLD. Automatic orders OFF. Never modify 529.

Checkpoint f742f5b verified. Chronological exit protection PASS. Next: Bulk Patch 15 - persistent 24x7 signal cycle history and completion alerts.

Checkpoint b1c22da: Cycle identity and database storage 17/17 tests PASS. Next: Chronological management event history and scanner integration.

Checkpoint 22a78af: Active management replay verified. Strong recovery 10/10 PASS. Next PATCH 15E-7: Preserve management history before terminal events.

Checkpoint 333d3a3: PATCH 15E complete. Management tests 16/16, cycle identity 12/12, database 5/5 PASS. Next PATCH 15F permanent management event storage.

Checkpoint 92103c4: PATCH 15F complete. 38/38 focused tests PASS. Next PATCH 15G WAIT REASON.

## Bulk Patch 16 from e4ee352
- Restored indicator selection and disabled overlay protection in both chart paths. Draw candles over markers to preserve exact body and wick colours. Scale oversized vertical layouts for ten frames.
- Updated fixtures for selected signal frames, independent filters, close entries, plan management fields, MA trend versus alignment, missing-data reasons and ten-frame charts. Entry, recovery, history and settings defaults unchanged.
- Focused checks passed. Single full run on Node v27.0.0-alpha.0.1.1 recorded 471/475 passing including all 24 prior failures. Four localhost connections failed with sandbox EACCES. All 8 tests in those four files passed with loopback access. One new disabled-overlay PNG test.
- Worker rebuilt and verified SHA-256 52838af2ae056662abeb53c2f50d614611e49b533a49adcec7170215f34a79da. Production HOLD. Automatic orders OFF.

## Bulk Patch 17 from cbe99c8
- Reviewed Patch 16 assertions. Added paired retest and stale-master checks, exact LOW_VOLUME reason, dashboard save mismatch detection and all eight image selections for BUY and SELL. MA ABOVE and BELOW are informational and deduplicated. Automatic Telegram remains limited to actionable decisions.
- Ten visible overlays out of fourteen across ten timeframes. BTCUSD and Image 1 only by default. Explicit stored choices preserved. Updated local SQL fallback only. No migration executed outside test fixtures.
- Six offline 2160 x 4050 synthetic previews and marker manifest in bulk03/v10/previews17. HD retest remains visible alongside levels and the price axis fits the panel.
- 201 distinct focused and integration tests passed across runs, including targeted reruns of two fixtures that depended on periodic status. Patch 16 combined 475/475 remains the prior baseline. No full regression repeated. Local Node v27.0.0-alpha.0.1.1 only. Node 24 compatibility pending.
- Worker rebuilt and verified SHA-256 fe1d15c8c8466c4b7e2e6966afc4edd11491b2cf504b80172072f34253382c6c.
- Local scanner findings and Android UAT plan in bulk03/v10/ANDROID-UAT-17.md. Separate approval required for any delivery. Automatic orders OFF. Production HOLD.
