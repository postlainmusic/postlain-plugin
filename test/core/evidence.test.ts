import test from "node:test";
import assert from "node:assert/strict";
import { reviewEvidence } from "../../src/core/evidence";

test("reports missing criteria instead of claiming completion", () => {
  const result = reviewEvidence({
    acceptanceCriteria: ["All tests pass", "No data loss"],
    evidence: [{ criterion: "All tests pass", summary: "CI passed", source: "run:123", method: "automated_test", independent: false }],
    riskLevel: "low"
  });

  assert.equal(result.status, "incomplete");
  assert.deepEqual(result.missingCriteria, ["No data loss"]);
  assert.equal(result.coveragePercent, 50);
});

test("requires independent evidence for every high-risk criterion", () => {
  const result = reviewEvidence({
    acceptanceCriteria: ["Migration is correct"],
    evidence: [{ criterion: "Migration is correct", summary: "Operator checked output", source: "report:1", method: "manual_inspection", independent: false }],
    riskLevel: "high"
  });

  assert.equal(result.status, "incomplete");
  assert.equal(result.weakEvidence.length, 1);
  assert.ok(result.requiredGates.includes("independent_review"));
});

test("marks fully covered low-risk evidence as ready for human review, not as proven true", () => {
  const result = reviewEvidence({
    acceptanceCriteria: ["Build succeeds"],
    evidence: [{ criterion: "Build succeeds", summary: "Build job passed", source: "run:42", method: "automated_test", independent: false }],
    riskLevel: "low"
  });

  assert.equal(result.status, "complete_for_review");
  assert.match(result.limitation, /does not authenticate sources or prove/);
});
