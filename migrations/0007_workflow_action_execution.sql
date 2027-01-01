-- Persist idempotent, leased Plugin-native workflow actions and receipts.
CREATE TABLE workflow_actions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('agent.register', 'agent.set_status', 'task.enqueue', 'task.cancel')),
  criterion TEXT NOT NULL,
  input_json TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  result_json TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  lease_expires_at INTEGER,
  idempotency_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (owner_id, workflow_id, idempotency_key),
  UNIQUE (owner_id, workflow_id, ordinal)
);
CREATE INDEX idx_workflow_actions_owner_status ON workflow_actions(owner_id, status, updated_at);
CREATE INDEX idx_workflow_actions_workflow_status ON workflow_actions(workflow_id, status, ordinal);
