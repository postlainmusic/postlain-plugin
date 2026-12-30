import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRecoveryPlan,
  computeBackoffMs,
  evaluateCircuitBreaker
} from "../../src/core/reliability";

test("computeBackoffMs grows exponentially and respects max cap", () => {
  assert.equal(computeBackoffMs(0, 200, 1000), 200);
  assert.equal(computeBackoffMs(1, 200, 1000), 400);
  assert.equal(computeBackoffMs(3, 200, 1000), 1000);
  assert.equal(computeBackoffMs(-2, 200, 1000), 200);
});

test("evaluateCircuitBreaker transitions closed -> open -> half_open", () => {
  const closed = evaluateCircuitBreaker({
    consecutiveFailures: 2,
    failureThreshold: 3,
    lastFailureAtMs: 1000,
    nowMs: 1500,
    cooldownMs: 5000
  });
  assert.equal(closed.state, "closed");
  assert.equal(closed.allowRequest, true);

  const open = evaluateCircuitBreaker({
    consecutiveFailures: 3,
    failureThreshold: 3,
    lastFailureAtMs: 1000,
    nowMs: 3000,
    cooldownMs: 5000
  });
  assert.equal(open.state, "open");
  assert.equal(open.allowRequest, false);
  assert.equal(open.retryAfterMs, 3000);

  const halfOpen = evaluateCircuitBreaker({
    consecutiveFailures: 3,
    failureThreshold: 3,
    lastFailureAtMs: 1000,
    nowMs: 7000,
    cooldownMs: 5000
  });
  assert.equal(halfOpen.state, "half_open");
  assert.equal(halfOpen.allowRequest, true);
});

test("buildRecoveryPlan returns approval-gated rollback for corruption", () => {
  const transient = buildRecoveryPlan("transient");
  assert.equal(transient.steps[0].action, "retry");

  const corruption = buildRecoveryPlan("corruption");
  assert.equal(corruption.steps[0].action, "rollback");
  assert.equal(corruption.steps[0].requiresApproval, true);
});
