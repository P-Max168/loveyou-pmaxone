-- Records which version of the pre-order notice (/policy) each order agreed to, and when.
-- Both columns stay null on rows created before this migration.

ALTER TABLE applications ADD COLUMN policy_version TEXT;
ALTER TABLE applications ADD COLUMN policy_agreed_at TEXT;
