-- BULK10C2: existing owner/channel tables remain authoritative.
INSERT INTO v12_notification_settings(account,automatic,mobile,telegram)
VALUES('ASSTRADES',0,1,1)
ON CONFLICT(account) DO NOTHING;
ALTER TABLE v10_background_settings ADD COLUMN markets_json TEXT NOT NULL DEFAULT '["BTCUSD","ETHUSD"]';
-- BTCUSD and ETHUSD are default application markets; no strategy or delivery changes.
UPDATE v10_background_settings
SET updated_at=updated_at
WHERE account='ASSTRADES';
