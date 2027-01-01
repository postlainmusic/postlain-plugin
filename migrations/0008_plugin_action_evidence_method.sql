-- Extend workflow evidence methods for durable Plugin action receipts.
-- Rebuild the constrained table while preserving every existing evidence row.
PRAGMA defer_foreign_keys = ON;

CREATE TABLE evidence_records_new (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  workflow_id TEXT REFERENCES workflows(id) ON DELETE CASCADE,
  criterion TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_reference TEXT NOT NULL,
  method TEXT NOT NULL CHECK(method IN (
    'automated_test',
    'manual_inspection',
    'external_confirmation',
    'plugin_action_receipt',
    'other'
  )),
  independent INTEGER NOT NULL DEFAULT 0 CHECK(independent IN (0,1)),
  submitted_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  idempotency_key TEXT,
  request_hash TEXT
);

INSERT INTO evidence_records_new (
  id, owner_id, workflow_id, criterion, summary, source_reference,
  method, independent, submitted_by, created_at, idempotency_key, request_hash
)
SELECT
  id, owner_id, workflow_id, criterion, summary, source_reference,
  method, independent, submitted_by, created_at, idempotency_key, request_hash
FROM evidence_records;

DROP TABLE evidence_records;
ALTER TABLE evidence_records_new RENAME TO evidence_records;

CREATE INDEX idx_evidence_owner_workflow
  ON evidence_records(owner_id, workflow_id, created_at);
CREATE UNIQUE INDEX idx_evidence_owner_idempotency
  ON evidence_records(owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
