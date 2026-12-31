-- Align the existing personal Memory schema with the current repository model.
-- The initial database tables predate actor provenance and explicit deletion timestamps.
ALTER TABLE memories ADD COLUMN actor_id TEXT;
ALTER TABLE memories ADD COLUMN deleted_at INTEGER;
