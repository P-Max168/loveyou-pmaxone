-- LoveYou application store. D1 (SQLite).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('line', 'google')),
  provider_user_id TEXT NOT NULL,
  email TEXT,
  display_name TEXT,
  picture_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (provider, provider_user_id)
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('line', 'google')),
  nonce TEXT NOT NULL,
  redirect_to TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  character_type TEXT NOT NULL CHECK (character_type IN ('person', 'pet')),
  sticker_count INTEGER NOT NULL CHECK (sticker_count IN (8, 16, 24, 32)),
  animated INTEGER NOT NULL CHECK (animated IN (0, 1)),
  extra_caption_languages INTEGER NOT NULL CHECK (extra_caption_languages >= 0 AND extra_caption_languages <= 10),
  style_preference TEXT NOT NULL,
  notes TEXT,
  contact_line_id TEXT,
  contact_phone TEXT,
  price_baht INTEGER NOT NULL,
  consent_portrait INTEGER NOT NULL CHECK (consent_portrait = 1),
  consent_rights INTEGER NOT NULL CHECK (consent_rights = 1),
  consent_copyright INTEGER NOT NULL CHECK (consent_copyright = 1),
  consent_no_refund INTEGER NOT NULL CHECK (consent_no_refund = 1),
  consent_ownership INTEGER NOT NULL CHECK (consent_ownership = 1),
  status TEXT NOT NULL CHECK (status IN ('received', 'paid', 'drafting', 'revising', 'review', 'done', 'cancelled')),
  admin_memo TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- application_id is null while a photo is staged and not yet submitted.
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  application_id TEXT,
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  original_name TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_applications_user ON applications (user_id, created_at DESC);
CREATE INDEX idx_applications_status ON applications (status, created_at DESC);
CREATE INDEX idx_photos_application ON photos (application_id);
CREATE INDEX idx_photos_user_open ON photos (user_id, application_id);
CREATE INDEX idx_users_email ON users (email);
