-- Add request hashes to workflow events and evidence idempotency.
ALTER TABLE workflow_events ADD COLUMN request_hash TEXT;
ALTER TABLE evidence_records ADD COLUMN idempotency_key TEXT;
ALTER TABLE evidence_records ADD COLUMN request_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_evidence_idempotency ON evidence_records(idempotency_key) WHERE idempotency_key IS NOT NULL;
