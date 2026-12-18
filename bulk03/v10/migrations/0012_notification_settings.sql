CREATE TABLE IF NOT EXISTS v12_notification_settings (account TEXT PRIMARY KEY CHECK(account='ASSTRADES'), automatic INTEGER NOT NULL DEFAULT 0 CHECK(automatic IN (0,1)), mobile INTEGER NOT NULL DEFAULT 1 CHECK(mobile IN (0,1)), telegram INTEGER NOT NULL DEFAULT 1 CHECK(telegram IN (0,1)));
INSERT OR IGNORE INTO v12_notification_settings(account,mobile,telegram) VALUES('ASSTRADES',1,1);
