-- Ablestore accounts + paid subscription (v3). Run once after schema-v2.sql.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  email TEXT NOT NULL UNIQUE,
  name TEXT, phone TEXT, lang TEXT,
  pass_salt TEXT NOT NULL, pass_hash TEXT NOT NULL,   -- PBKDF2-SHA256, 100k rounds
  paid_until TEXT,        -- ISO time; access is allowed while this is in the future
  sub_order TEXT,         -- Allpay subscription order_id
  sub_status INTEGER,     -- Allpay: 1 active, 2 completed, 3 error, 4 cancelled
  sub_checked TEXT,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS users_sub ON users (sub_order);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS auth_fail (ip_hash TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS auth_fail_ip ON auth_fail (ip_hash, created_at);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  order_id TEXT, user_id INTEGER, status INTEGER, amount REAL, test_mode INTEGER
);
ALTER TABLE pros ADD COLUMN user_id INTEGER;
ALTER TABLE jobs ADD COLUMN user_id INTEGER;
-- v3.1: one-month payments (Bit / Apple Pay / Google Pay) and their renewal reminder
ALTER TABLE users ADD COLUMN plan TEXT;          -- 'sub' (card, auto-renews) or 'once' (one month paid ahead)
ALTER TABLE users ADD COLUMN reminded_for TEXT;  -- paid_until the reminder email was sent for ('fail:'+that if refused)
