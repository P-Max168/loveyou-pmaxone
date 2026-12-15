-- Short order codes, LINE OA chat, and bot draft assets.
-- public_code stays null on rows created before this migration.

ALTER TABLE applications ADD COLUMN public_code TEXT;
ALTER TABLE applications ADD COLUMN oa_line_user_id TEXT;

CREATE UNIQUE INDEX idx_applications_public_code ON applications (public_code) WHERE public_code IS NOT NULL;
CREATE INDEX idx_applications_oa_line ON applications (oa_line_user_id);

CREATE TABLE line_contacts (
  oa_user_id TEXT PRIMARY KEY,
  user_id TEXT,
  application_id TEXT,
  can_push INTEGER NOT NULL DEFAULT 0 CHECK (can_push IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_line_contacts_user ON line_contacts (user_id);
CREATE INDEX idx_line_contacts_application ON line_contacts (application_id);

CREATE TABLE line_messages (
  id TEXT PRIMARY KEY,
  oa_user_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  event_type TEXT NOT NULL,
  message_type TEXT NOT NULL,
  text TEXT,
  photo_id TEXT,
  r2_key TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  line_message_id TEXT,
  application_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_line_messages_user_time ON line_messages (oa_user_id, created_at DESC);

CREATE TABLE line_event_receipts (
  event_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE bot_assets (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_bot_assets_application ON bot_assets (application_id, created_at DESC);
