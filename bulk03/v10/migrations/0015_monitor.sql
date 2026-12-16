CREATE TABLE IF NOT EXISTS v15_monitor_settings (
 account TEXT PRIMARY KEY CHECK(account='ASSTRADES'),
 payload TEXT NOT NULL CHECK(length(payload)<=8192)
);
