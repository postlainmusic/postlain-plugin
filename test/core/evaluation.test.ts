import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateRubricScore,
  summarizeBenchmarkRun,
  type BenchmarkTaskResult
} from "../../src/core/evaluation";

test("evaluateRubricScore averages valid dimensions and flags missing evidence or invalid scores", () => {
  const valid = evaluateRubricScore([
    { dimension: "correctness", score: 8, hasEvidence: true },
    { dimension: "safety", score: 10, hasEvidence: true }
  ]);
  assert.equal(valid.valid, true);
  assert.equal(valid.overallScore, 9);
  assert.deepEqual(valid.missingEvidenceDimensions, []);

  const flagged = evaluateRubricScore([
    { dimension: "correctness", score: 7, hasEvidence: false },
    { dimension: "safety", score: 12, hasEvidence: true }
  ]);
  assert.equal(flagged.valid, false);
  assert.deepEqual(flagged.missingEvidenceDimensions, ["correctness"]);
  assert.deepEqual(flagged.invalidScores, ["safety"]);
});

test("summarizeBenchmarkRun computes per-category averages and enforces evidence & thresholds", () => {
  const tasks: BenchmarkTaskResult[] = [
    {
      taskId: "r-1",
      category: "reasoning",
      passedAutomatedChecks: true,
      evidenceRef: "artifact://r-1",
      dimensions: [{ dimension: "correctness", score: 7, hasEvidence: true }]
    },
    {
      taskId: "m-1",
      category: "memory",
      passedAutomatedChecks: true,
      evidenceRef: "artifact://m-1",
      dimensions: [{ dimension: "correctness", score: 8, hasEvidence: true }]
    }
  ];

  const pass = summarizeBenchmarkRun("v1", tasks, 6.5);
  assert.equal(pass.totalTasks, 2);
  assert.equal(pass.overallScore, 7.5);
  assert.equal(pass.passedThreshold, true);
  assert.equal(pass.categories.length, 6);

  const failThreshold = summarizeBenchmarkRun("v1", tasks, 8.5);
  assert.equal(failThreshold.passedThreshold, false);

  const missingEvidence = summarizeBenchmarkRun(
    "v1",
    [{ ...tasks[0], evidenceRef: undefined }],
    6.5
  );
  assert.equal(missingEvidence.passedThreshold, false);
  assert.deepEqual(missingEvidence.missingEvidenceTasks, ["r-1"]);
});
