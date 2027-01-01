import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyWorkflowActionClaim,
  WORKFLOW_ACTION_LEASE_MS,
  WORKFLOW_ACTION_MAX_ATTEMPTS,
  WORKFLOW_ACTION_FAILURE_UPDATE_SQL
} from "../../src/core/workflow-executor";

test("workflow action claim preflight distinguishes succeeded, exhausted, leased and reclaimable actions", () => {
  const now = 50_000;
  assert.equal(classifyWorkflowActionClaim({ status: "succeeded", attemptCount: 1, leaseExpiresAt: null }, now), "already_succeeded");
  assert.equal(classifyWorkflowActionClaim({ status: "failed", attemptCount: WORKFLOW_ACTION_MAX_ATTEMPTS, leaseExpiresAt: null }, now), "attempts_exhausted");
  assert.equal(classifyWorkflowActionClaim({ status: "running", attemptCount: 1, leaseExpiresAt: now + 1 }, now), "lease_active");
  assert.equal(classifyWorkflowActionClaim({ status: "running", attemptCount: 1, leaseExpiresAt: now }, now), "claimable");
  assert.equal(classifyWorkflowActionClaim({ status: "failed", attemptCount: 2, leaseExpiresAt: null }, now), "claimable");
});

test("workflow action lease duration and retry limit are explicit bounded constants", () => {
  assert.equal(WORKFLOW_ACTION_LEASE_MS, 60_000);
  assert.equal(WORKFLOW_ACTION_MAX_ATTEMPTS, 3);
});

test("workflow claim treats an expired running lease as reclaimable at the exact boundary", () => {
  const expiresAt = 90_000;
  assert.equal(
    classifyWorkflowActionClaim({ status: "running", attemptCount: 2, leaseExpiresAt: expiresAt }, expiresAt - 1),
    "lease_active"
  );
  assert.equal(
    classifyWorkflowActionClaim({ status: "running", attemptCount: 2, leaseExpiresAt: expiresAt }, expiresAt),
    "claimable"
  );
  assert.equal(
    classifyWorkflowActionClaim({ status: "running", attemptCount: WORKFLOW_ACTION_MAX_ATTEMPTS, leaseExpiresAt: expiresAt }, expiresAt),
    "attempts_exhausted"
  );
});

test("failed workflow action update is fenced by a live lease and has seven bindings", () => {
  assert.match(WORKFLOW_ACTION_FAILURE_UPDATE_SQL, /lease_expires_at > \\?/);
  assert.equal((WORKFLOW_ACTION_FAILURE_UPDATE_SQL.match(/\\?/g) ?? []).length, 7);
});
