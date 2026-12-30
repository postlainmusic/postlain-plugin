import test from "node:test";
import assert from "node:assert/strict";
import {
  decomposeObjective,
  rankOptions,
  validateConstraintSatisfaction
} from "../../src/core/problem-solving";

test("decomposeObjective returns ordered 5-step plan for non-empty input", () => {
  assert.deepEqual(decomposeObjective("   "), []);

  const steps = decomposeObjective("Add benchmark harness");
  assert.equal(steps.length, 5);
  assert.equal(steps[0].category, "analysis");
  assert.equal(steps[4].category, "handoff");
  assert.deepEqual(steps[1].dependsOn, ["step-1-analyze"]);
});

test("rankOptions prioritizes eligible options and sorts by weighted score", () => {
  const ranked = rankOptions(
    [
      {
        id: "opt-disqualified",
        label: "Disqualified high score",
        scores: { safety: 10, speed: 10 },
        violatedHardConstraints: ["no-secrets"]
      },
      {
        id: "opt-a",
        label: "Balanced",
        scores: { safety: 9, speed: 6 }
      },
      {
        id: "opt-b",
        label: "Safer",
        scores: { safety: 10, speed: 4 }
      }
    ],
    { safety: 3, speed: 1 }
  );

  assert.equal(ranked[0].id, "opt-b");
  assert.equal(ranked[1].id, "opt-a");
  assert.equal(ranked[2].id, "opt-disqualified");
  assert.equal(ranked[2].eligible, false);
});

test("validateConstraintSatisfaction fails only when required constraints fail", () => {
  const ok = validateConstraintSatisfaction([
    { id: "c1", description: "Required", required: true, satisfied: true },
    { id: "c2", description: "Optional", required: false, satisfied: false }
  ]);
  assert.equal(ok.satisfied, true);
  assert.deepEqual(ok.failedRequired, []);
  assert.deepEqual(ok.failedOptional, ["c2"]);

  const failed = validateConstraintSatisfaction([
    { id: "c1", description: "Required", required: true, satisfied: false }
  ]);
  assert.equal(failed.satisfied, false);
  assert.deepEqual(failed.failedRequired, ["c1"]);
});
