CREATE TABLE IF NOT EXISTS oauth_consent_completions (
  handle_hash TEXT PRIMARY KEY NOT NULL,
  cookie_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'rejected')),
  redirect_to TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_consent_completions_expiry
  ON oauth_consent_completions(expires_at);
