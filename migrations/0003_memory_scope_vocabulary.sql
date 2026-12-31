-- Rebuild the legacy memories table with the current scope vocabulary.
-- Existing "user" scope rows are retained as "owner"; all other supported scopes remain unchanged.
PRAGMA defer_foreign_keys = ON;

CREATE TABLE memories_v3 (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  scope_type TEXT NOT NULL CHECK(scope_type IN ('owner','project','task','agent','session')),
  scope_id TEXT NOT NULL,
  memory_key TEXT NOT NULL,
  content TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK(source_type IN ('user_instruction','conversation','file','tool','external_source')),
  source_reference TEXT,
  actor_id TEXT,
  confidence REAL NOT NULL CHECK(confidence >= 0 AND confidence <= 1),
  sensitivity TEXT NOT NULL CHECK(sensitivity IN ('ordinary','private','restricted')),
  status TEXT NOT NULL CHECK(status IN ('active','superseded','deleted')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER,
  deleted_at INTEGER,
  supersedes_id TEXT REFERENCES memories_v3(id)
);

INSERT INTO memories_v3 (
  id, owner_id, scope_type, scope_id, memory_key, content,
  source_type, source_reference, actor_id, confidence, sensitivity,
  status, created_at, updated_at, expires_at, deleted_at, supersedes_id
)
SELECT
  id, owner_id,
  CASE scope_type WHEN 'user' THEN 'owner' ELSE scope_type END,
  scope_id, memory_key, content, source_type, source_reference, actor_id,
  confidence, sensitivity, status, created_at, updated_at, expires_at,
  deleted_at, supersedes_id
FROM memories;

DROP TABLE memories;
ALTER TABLE memories_v3 RENAME TO memories;

CREATE INDEX idx_memories_owner_scope ON memories(owner_id, scope_type, scope_id, status);
CREATE INDEX idx_memories_owner_key ON memories(owner_id, memory_key, status);
CREATE INDEX idx_memories_expiry ON memories(expires_at);
