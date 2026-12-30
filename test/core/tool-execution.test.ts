import test from "node:test";
import assert from "node:assert/strict";
import { evaluateToolExecutionPolicy } from "../../src/core/tool-execution";

test("allows read-only tool with bounded timeout and retries", () => {
  const result = evaluateToolExecutionPolicy({
    toolName: "read_status",
    mode: "read",
    parameterHash: "abc123",
    actor: "agent-1",
    timeoutMs: 999_999,
    maxRetries: 10
  });

  assert.equal(result.allowed, true);
  assert.equal(result.decision, "allow");
  assert.equal(result.boundedTimeoutMs, 30_000);
  assert.equal(result.boundedMaxRetries, 3);
});

test("requires approval for write tool without approval binding", () => {
  const result = evaluateToolExecutionPolicy({
    toolName: "update_record",
    mode: "write",
    parameterHash: "hash-1",
    actor: "agent-1",
    timeoutMs: 5000,
    maxRetries: 1
  });

  assert.equal(result.allowed, false);
  assert.equal(result.decision, "require_approval");
  assert.ok(result.reasons.some((r) => r.includes("Idempotency key")));
});

test("denies self-approval and mismatched parameter hash", () => {
  const result = evaluateToolExecutionPolicy({
    toolName: "delete_record",
    mode: "destructive",
    parameterHash: "hash-expected",
    actor: "agent-1",
    idempotencyKey: "idem-1",
    timeoutMs: 5000,
    maxRetries: 0,
    approval: {
      approved: true,
      approver: "agent-1",
      parameterHash: "hash-different"
    }
  });

  assert.equal(result.allowed, false);
  assert.equal(result.decision, "deny");
  assert.ok(result.reasons.some((r) => r.includes("Self-approval")));
  assert.ok(result.reasons.some((r) => r.includes("parameter hash")));
});

test("allows approved write with matching hash and idempotency key", () => {
  const result = evaluateToolExecutionPolicy({
    toolName: "update_record",
    mode: "write",
    parameterHash: "hash-ok",
    actor: "agent-1",
    idempotencyKey: "idem-1",
    timeoutMs: 5000,
    maxRetries: 1,
    approval: {
      approved: true,
      approver: "human-owner",
      parameterHash: "hash-ok"
    }
  });

  assert.equal(result.allowed, true);
  assert.equal(result.decision, "allow");
});
