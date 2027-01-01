-- Add one-time, browser-bound approval link state.
ALTER TABLE approvals ADD COLUMN approval_token_hash TEXT;
ALTER TABLE approvals ADD COLUMN browser_nonce_hash TEXT;
ALTER TABLE approvals ADD COLUMN browser_nonce_expires_at INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS idx_approvals_token_hash ON approvals(approval_token_hash) WHERE approval_token_hash IS NOT NULL;
