# ASSTRADES release and rollback plan

This is a procedure for an approved release. No production operation has been performed beyond read-only inspection. The target is the ASSTRADES Worker and its dashboard only.

## Verified baseline

| Item | Observed live value |
| --- | --- |
| Worker | delta-monitor-pro-v10 |
| Active version | 8bf31fba-1e65-4856-a794-fe7acc2397e8 at 100% |
| Compatibility date | 2026-12-13 |
| Schedule | `2-59/5 * * * *` at minutes 02, 07, 12, …, 57 UTC |
| D1 binding | CONTROL_DB → delta-monitor-v10-research-control (`f7b694c5-eeac-43d2-87d9-1a0a31e9c7b9`) |
| Scanner | ASSTRADES, CLOUD_ACTIVE, 5m |
| Plain text flags | CLOUD_SCAN_READY, CLOUD_DELIVERY_READY, CLOUD_CRON_READY all set to the string `true` |
| Secret binding names | CF_CRON_TOKEN, CONTROL_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY |
| workers.dev and previews | Both enabled |

Read-only D1 inspection found 12 application tables. No object named v15_monitor_settings existed. The existing v12_notification_settings table has an ASSTRADES primary key, boolean checks and defaults for automatic, mobile and telegram. Its telegram-only upsert can preserve the other channels. The v10_latest_snapshot payload permits 200,000 characters. Two close timestamps fit inside the existing JSON structure. Leave the original v10 claim, delivery and snapshot tables and both asstrades_image_* tables intact.

The local check recreated the 12 table definitions without production records in SQLite memory. Applying 0015 and 0016 twice created exactly two new tables, preserved all existing table definitions and passed integrity_check. This verifies syntax and table compatibility. It does not exercise remote D1 execution.

## Before approval

1. Review the exact PR commit, the migration and dashboard diff. The Worker branch and dashboard main branch have different histories. Record the current published dashboard revision and its assets separately. Compare the active Worker source with the reviewed version again if production changes.
2. Run the [regression checks](TELEGRAM-MONITOR.md#local-checks). Build the reviewed entry point `src/worker/production-entry.mjs` with Wrangler 4 in dry-run mode. Keep all output local. The disabled reference TOML and the existing pinned V13 deploy workflow use an empty cron and false readiness flags. **Do not publish either configuration.**
3. Recheck the Worker deployment, version bindings by name and type, compatibility date, routes and schedules. Record the current version ID and traffic weights. Inspect D1 with the following read-only queries. Reconcile any differences from the baseline before proceeding. Never export secret values.

```sql
SELECT type,name,sql FROM sqlite_master
 WHERE name IN ('v16_telegram_outbox','v15_monitor_settings','v12_notification_settings',
                'v10_latest_snapshot','v10_background_claims','v10_delivery_ledger');
SELECT mode,tf FROM v10_background_settings WHERE account='ASSTRADES';
SELECT automatic,mobile,telegram FROM v12_notification_settings WHERE account='ASSTRADES';
```

## After explicit approval only

1. Record a D1 Time Travel bookmark and the pre-release settings. In the verified CONTROL_DB database apply only [0015_monitor.sql](migrations/0015_monitor.sql) followed by [0016_telegram_outbox.sql](migrations/0016_telegram_outbox.sql) through the D1 console. Avoid a bulk migration command that might run earlier files. Verify both tables and the v16_pending index DDL matches the reviewed file and existing settings are unchanged. Stop if verification fails.
2. Create an unpublished Worker version from the reviewed bundle using the existing Worker's bindings. For a dashboard/API upload, retain the live secret bindings by reference, all three readiness strings, the same D1 ID, module entry and compatibility date. With the Workers Versions API use the version upload endpoint, retain `secret_text` and `plain_text` with `keep_bindings` and explicitly supply the CONTROL_DB D1 binding. Compare the resulting version metadata against the baseline before traffic. Discard a candidate with missing bindings. Leave routes, subdomains and schedules untouched. No secret rotation, secret sync, readiness toggle or trigger deployment is part of this release.
3. Immediately after a completed scheduled run, switch traffic to 100% of the approved version using Workers Deployments. Avoid simultaneous schedulers. Verify version, traffic, readiness flags and exact cron again. Use authenticated GET requests to /background/readiness, /background/settings, /background/notifications and /background/monitor. Check existing channel choices and report defaults without writing preferences or sending a test message.
4. Observe at least two scheduled slots. Inspect sanitized logs for successful publication, intact claim and delivery behavior, CPU limits, upstream errors and photo warnings. Read the following query twice. Each available frame should advance independently to its latest completed boundary. Confirm one Telegram job per enabled, unmuted slot and separate push claims. A quiet slot should send four photos with default preferences.

```sql
SELECT generated_at, json_extract(payload,'$.fastCloses') AS closes, length(payload) AS bytes_estimate
  FROM v10_latest_snapshot WHERE account='ASSTRADES' AND market='BTCUSD' AND tf='5m';
SELECT state,part,attempts,due,created FROM v16_telegram_outbox
 WHERE account='ASSTRADES' ORDER BY created DESC LIMIT 10;
SELECT channel,state,COUNT(*) FROM v10_delivery_ledger
 WHERE account='ASSTRADES' AND updated_at >= (unixepoch()-900)*1000 GROUP BY channel,state;
```

5. Publish only the reviewed dashboard assets through the existing dashboard release process. Verify the main chart and authenticated settings readback at mobile width. Keep the previous dashboard revision available for rollback.

## Rollback

On binding drift, repeated missed scans, duplicate sends, authorization failure or renderer resource failures, stop the rollout. Restore the previous dashboard revision if published. Use Workers Deployments to direct 100% of traffic back to the recorded good version. Verify its bindings and secret names first, particularly if a secret has rotated since release. If a rotation occurred, retain current secret bindings in a new version of the known-good code.

Recheck the exact cron, readiness flags, CONTROL_DB ID, routes and notification choices. Observe two successful slots. Leave both new tables in place, including saved preferences. The old Worker ignores them. Wait out the 30-minute pending window before restarting a rolled-back candidate to avoid delayed reports. Do not drop tables, delete claims, replay delivery messages or restore the entire database during a code rollback. A database recovery would require separate authorization because resetting the ledger can cause duplicate sends. If the migration alone succeeded, the old Worker can continue running without further changes.

## Delivery recovery and staging gates

Before traffic, reproduce the default and full photo sets under the actual Worker plan in an isolated environment with fake destinations. Measure CPU, peak memory, subrequests, D1 reads/writes, throttling and concurrent scheduled runs. Require staging success and separate approval for production. The bare dry run does not include bindings.

Publication and Telegram enqueue share one transaction. READY resumes from the stored part. SENDING older than two minutes moves to UNCERTAIN on a subsequent drain. Check recipient receipts and sanitized logs manually for UNCERTAIN or FAILED. Do not reset a claim, resend a job or copy the payload into logs. Confirmed parts are skipped. Expired jobs stop after 30 minutes and routine drains remove records older than one day. Keep a record of states before retention cleanup. A request to Telegram may succeed even if its response is lost.
