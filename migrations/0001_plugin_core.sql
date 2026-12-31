-- POSTLAIN Plugin private data store. This migration is applied only to the new postlain-plugin D1 database.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS owner_auth_requests (
  state_hash TEXT PRIMARY KEY NOT NULL,
  request_json TEXT NOT NULL,
  csrf_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_owner_auth_expiry ON owner_auth_requests(expires_at);

CREATE TABLE IF NOT EXISTS memories (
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
  supersedes_id TEXT REFERENCES memories(id)
);
CREATE INDEX IF NOT EXISTS idx_memories_owner_scope ON memories(owner_id, scope_type, scope_id, status);
CREATE INDEX IF NOT EXISTS idx_memories_owner_key ON memories(owner_id, memory_key, status);
CREATE INDEX IF NOT EXISTS idx_memories_expiry ON memories(expires_at);

CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  objective TEXT NOT NULL,
  deliverable TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft','awaiting_approval','approved','executing','verifying','completed','blocked','cancelled')),
  risk_level TEXT NOT NULL CHECK(risk_level IN ('low','medium','high','critical')),
  current_stage TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workflows_owner_status ON workflows(owner_id, status, updated_at);

CREATE TABLE IF NOT EXISTS workflow_versions (
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  plan_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(workflow_id, version)
);

CREATE TABLE IF NOT EXISTS workflow_events (
  id TEXT PRIMARY KEY NOT NULL,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  evidence_reference TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workflow_events_workflow ON workflow_events(workflow_id, created_at);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY NOT NULL,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  workflow_version INTEGER NOT NULL,
  action_hash TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  approver_id TEXT,
  decision TEXT NOT NULL CHECK(decision IN ('pending','approved','rejected','expired','revoked')),
  reason TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_approvals_workflow ON approvals(workflow_id, decision, expires_at);

CREATE TABLE IF NOT EXISTS evidence_records (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  workflow_id TEXT REFERENCES workflows(id) ON DELETE CASCADE,
  criterion TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_reference TEXT NOT NULL,
  method TEXT NOT NULL CHECK(method IN ('automated_test','manual_inspection','external_confirmation','other')),
  independent INTEGER NOT NULL DEFAULT 0 CHECK(independent IN (0,1)),
  submitted_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_owner_workflow ON evidence_records(owner_id, workflow_id, created_at);

CREATE TABLE IF NOT EXISTS research_sources (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  task_id TEXT,
  url TEXT NOT NULL,
  title TEXT,
  publisher TEXT,
  retrieved_at INTEGER NOT NULL,
  published_at INTEGER,
  content_hash TEXT,
  source_type TEXT NOT NULL CHECK(source_type IN ('official','academic','news','community','other')),
  credibility_notes TEXT,
  UNIQUE(owner_id, task_id, url)
);
CREATE INDEX IF NOT EXISTS idx_research_owner_task ON research_sources(owner_id, task_id, retrieved_at);

CREATE TABLE IF NOT EXISTS quality_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  deliverable TEXT NOT NULL,
  rubric_version TEXT NOT NULL,
  decision TEXT NOT NULL CHECK(decision IN ('release_candidate','revision_required','insufficient_evidence')),
  review_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quality_owner_created ON quality_reviews(owner_id, created_at);

CREATE TABLE IF NOT EXISTS benchmark_runs (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  suite_version TEXT NOT NULL,
  task_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('baseline','plugin')),
  model_id TEXT NOT NULL,
  result_json TEXT NOT NULL,
  quality_score REAL,
  elapsed_ms INTEGER,
  estimated_cost_usd REAL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_benchmarks_owner_suite ON benchmark_runs(owner_id, suite_version, task_id, mode);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  input_hash TEXT,
  outcome TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON audit_events(actor_id, created_at);
