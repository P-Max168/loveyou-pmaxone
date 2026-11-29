-- Bind each OAuth attempt to the browser that started it.
ALTER TABLE oauth_states ADD COLUMN browser_token_hash TEXT NOT NULL DEFAULT '';
