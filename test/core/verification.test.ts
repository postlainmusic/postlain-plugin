import test from "node:test";
import assert from "node:assert/strict";
import { evaluateVerificationGate } from "../../src/core/verification";

test("approves low-risk change with passing build, tests, and evidence", () => {
  const result = evaluateVerificationGate({
    riskLevel: "low",
    buildExitCode: 0,
    testExitCode: 0,
    baselinePassedTests: ["a", "b"],
    currentPassedTests: ["a", "b", "c"],
    evidence: [{ kind: "test", summary: "npm test passed", reference: "local" }],
    independentVerificationPresent: false
  });

  assert.equal(result.passed, true);
  assert.equal(result.decision, "approved_to_complete");
  assert.deepEqual(result.regressions, []);
});

test("blocks on regression, failed exit code, and missing independent review", () => {
  const result = evaluateVerificationGate({
    riskLevel: "high",
    buildExitCode: 0,
    testExitCode: 1,
    baselinePassedTests: ["a", "b"],
    currentPassedTests: ["a"],
    evidence: [],
    independentVerificationPresent: false
  });

  assert.equal(result.passed, false);
  assert.equal(result.decision, "blocked");
  assert.deepEqual(result.regressions, ["b"]);
  assert.ok(result.blockers.some((b) => b.includes("exit code 1")));
  assert.ok(result.blockers.some((b) => b.includes("evidence attachment")));
  assert.ok(result.blockers.some((b) => b.includes("Independent verification")));
});
