import test from "node:test";
import assert from "node:assert/strict";
import {
  isRepeatedDeadEnd,
  proposeImprovement,
  recordDeadEnd
} from "../../src/core/self-improvement";

test("recordDeadEnd and isRepeatedDeadEnd normalize signatures", () => {
  const log = recordDeadEnd([], {
    signature: "  Retry  Timeout  Error ",
    reason: "Service unreachable",
    attemptedAt: "2026-12-30T00:00:00Z"
  });

  assert.equal(log.length, 1);
  assert.equal(isRepeatedDeadEnd(log, "retry timeout error"), true);
  assert.equal(isRepeatedDeadEnd(log, "other error"), false);
});

test("proposeImprovement enforces evidence and forbids self-approval", () => {
  const rejected = proposeImprovement({
    id: "imp-1",
    title: "Skip validation",
    hypothesis: "Faster CI",
    evidenceRefs: [],
    proposedBy: "agent-a",
    approvedBy: "agent-a"
  });

  assert.equal(rejected.accepted, false);
  assert.equal(rejected.status, "rejected");
  assert.ok(rejected.reasons.some((r) => r.includes("evidence")));
  assert.ok(rejected.reasons.some((r) => r.includes("Self-approval")));

  const accepted = proposeImprovement({
    id: "imp-2",
    title: "Tighten schema",
    hypothesis: "Reduces malformed inputs",
    evidenceRefs: ["test/core/self-improvement.test.ts"],
    proposedBy: "agent-a"
  });

  assert.equal(accepted.accepted, true);
  assert.equal(accepted.status, "pending_human_approval");
  assert.equal(accepted.proposal.requiresHumanApproval, true);
});
