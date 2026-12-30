-- Owner authorization abuse controls. IP addresses are stored only as keyed HMAC digests.
CREATE TABLE IF NOT EXISTS owner_auth_attempts (
  subject_hash TEXT PRIMARY KEY NOT NULL,
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  blocked_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_owner_auth_attempts_blocked ON owner_auth_attempts(blocked_until);
