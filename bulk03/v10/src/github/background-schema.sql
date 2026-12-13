CREATE TABLE IF NOT EXISTS v10_background_settings (
 account TEXT PRIMARY KEY CHECK(account='ASSTRADES'),
 mode TEXT NOT NULL DEFAULT 'STOP' CHECK(mode IN ('STOP','GITHUB_ACTIVE','CLOUD_ACTIVE')),
 tf TEXT NOT NULL DEFAULT '15m' CHECK(tf IN ('5m','15m')),
 updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO v10_background_settings(account) VALUES ('ASSTRADES');
CREATE TABLE IF NOT EXISTS v10_background_claims (
 account TEXT NOT NULL CHECK(account='ASSTRADES'),
 tf TEXT NOT NULL CHECK(tf IN ('5m','15m')),
 slot INTEGER NOT NULL CHECK(slot>=0),
 provider TEXT NOT NULL CHECK(provider IN ('GITHUB','CLOUD')),
 PRIMARY KEY(account,tf,slot)
);
CREATE TABLE IF NOT EXISTS v10_background_events (
 account TEXT NOT NULL CHECK(account='ASSTRADES'),
 event_id TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(account,event_id)
);
