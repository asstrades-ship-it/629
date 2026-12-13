CREATE TABLE IF NOT EXISTS v10_push_subscription (
 account TEXT PRIMARY KEY CHECK(account='ASSTRADES'),
 subscription_json TEXT NOT NULL CHECK(length(subscription_json)<=8192),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 updated_at INTEGER NOT NULL
);
