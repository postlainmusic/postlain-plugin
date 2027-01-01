-- Owner-scoped registry and durable queue. These records do not authorize agent execution.
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  capabilities_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('registered','disabled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, name)
);
CREATE INDEX IF NOT EXISTS idx_agents_owner_status ON agents(owner_id, status, created_at);

CREATE TABLE IF NOT EXISTS agent_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  role TEXT NOT NULL,
  assigned_agent_id TEXT REFERENCES agents(id),
  status TEXT NOT NULL CHECK(status IN ('queued','blocked','cancelled')),
  dependencies_json TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_owner_status ON agent_tasks(owner_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_assigned ON agent_tasks(owner_id, assigned_agent_id, status);
