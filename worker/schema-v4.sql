-- v4: free business listings that craftsmen add themselves (shown to paying members in /directory/). Run once.
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  token TEXT NOT NULL UNIQUE,        -- the business's private manage link
  review_token TEXT NOT NULL UNIQUE, -- the owner's approve link (only emailed to LEAD_TO)
  status TEXT NOT NULL DEFAULT 'pending', -- pending | live | paused (by the business) | held (after a removal request)
  approved_at TEXT,
  biz TEXT NOT NULL, contact_name TEXT,
  trades TEXT NOT NULL, cities TEXT NOT NULL, area TEXT, langs TEXT, about TEXT,
  phone TEXT, phone_digits TEXT, whatsapp INTEGER NOT NULL DEFAULT 0, email TEXT, website TEXT,
  show_phone INTEGER NOT NULL DEFAULT 1, show_email INTEGER NOT NULL DEFAULT 0, show_website INTEGER NOT NULL DEFAULT 0,
  lang TEXT, consent_at TEXT NOT NULL, ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS listings_status ON listings (status);
CREATE INDEX IF NOT EXISTS listings_phone ON listings (phone_digits);
CREATE TABLE IF NOT EXISTS listing_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  phone_digits TEXT, email TEXT, msg TEXT, matched INTEGER, ip_hash TEXT
);
-- v4.1: businesses published on OpenStreetMap, refreshed daily by the cron
ALTER TABLE listings ADD COLUMN source TEXT NOT NULL DEFAULT 'self';  -- 'self' (registered here) or 'osm'
ALTER TABLE listings ADD COLUMN osm_id TEXT;                          -- e.g. node/123, only for source='osm'
ALTER TABLE listings ADD COLUMN seen_at TEXT;                         -- last refresh that still found it
CREATE UNIQUE INDEX IF NOT EXISTS listings_osm ON listings (osm_id);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
