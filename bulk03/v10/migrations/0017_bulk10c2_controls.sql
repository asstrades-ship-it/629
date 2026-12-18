-- BULK10C2: existing owner/channel tables remain authoritative.
-- BTCUSD and ETHUSD are default application markets; no strategy or delivery changes.
UPDATE v10_background_settings
SET updated_at=updated_at
WHERE account='ASSTRADES';
