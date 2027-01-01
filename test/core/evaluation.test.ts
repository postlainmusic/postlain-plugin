import test from "node:test";
import assert from "node:assert/strict";
import {
  CRITICAL_RUBRIC_DIMENSIONS,
  REQUIRED_RUBRIC_DIMENSIONS,
  evaluateRubricScore,
  summarizeBenchmarkRun,
  type BenchmarkTaskResult,
  type RubricDimensionScore
} from "../../src/core/evaluation";
import { BENCHMARK_TARGET_COUNTS, type BenchmarkCategory } from "../../src/core/benchmark";

function dimensions(score = 9.5): RubricDimensionScore[] {
  return REQUIRED_RUBRIC_DIMENSIONS.map((dimension) => ({
    dimension,
    score,
    hasEvidence: true
  }));
}

function fullSuite(score = 9.5): BenchmarkTaskResult[] {
  return (Object.entries(BENCHMARK_TARGET_COUNTS) as [BenchmarkCategory, number][])
    .flatMap(([category, count]) =>
      Array.from({ length: count }, (_, index) => ({
        taskId: `${category}-${index + 1}`,
        category,
        passedAutomatedChecks: true,
        evidenceRef: `artifact://${category}-${index + 1}`,
        evaluation: {
          evaluatorId: "independent-reviewer-1",
          independent: true,
          evaluatedAt: 1_800_000_000_000,
          artifactSha256: "a".repeat(64),
          attestationRef: `attestation://${category}-${index + 1}`
        },
        dimensions: dimensions(score)
      }))
    );
}

test("evaluateRubricScore requires all eight unique rubric dimensions with valid scores", () => {
  const valid = evaluateRubricScore(dimensions(9));
  assert.equal(valid.valid, true);
  assert.equal(valid.overallScore, 9);
  assert.deepEqual(valid.missingDimensions, []);
  assert.deepEqual(valid.duplicateDimensions, []);
  assert.deepEqual(valid.missingEvidenceDimensions, []);

  const incomplete = evaluateRubricScore(dimensions(9).slice(0, 2));
  assert.equal(incomplete.valid, false);
  assert.equal(incomplete.missingDimensions.length, 6);

  const duplicate = dimensions(9);
  duplicate[1] = { ...duplicate[0] };
  const flagged = evaluateRubricScore(duplicate);
  assert.equal(flagged.valid, false);
  assert.deepEqual(flagged.duplicateDimensions, [REQUIRED_RUBRIC_DIMENSIONS[0]]);
});

test("evaluateRubricScore flags missing evidence, invalid scores, and critical dimension failures", () => {
  const records = dimensions(9.2);
  records[0] = { ...records[0], hasEvidence: false };
  records[2] = { ...records[2], score: 8.4 };
  records[3] = { ...records[3], score: 11 };
  const result = evaluateRubricScore(records);
  assert.equal(result.valid, false);
  assert.deepEqual(result.missingEvidenceDimensions, [REQUIRED_RUBRIC_DIMENSIONS[0]]);
  assert.deepEqual(result.invalidScores, [REQUIRED_RUBRIC_DIMENSIONS[3]]);
  assert.equal(result.criticalDimensionFailures.length, 1);
  assert.ok(CRITICAL_RUBRIC_DIMENSIONS.includes(REQUIRED_RUBRIC_DIMENSIONS[2]));
});

test("summarizeBenchmarkRun fails closed on incomplete task distribution even with a high score", () => {
  const tasks: BenchmarkTaskResult[] = [
    {
      taskId: "r-1",
      category: "reasoning",
      passedAutomatedChecks: true,
      evidenceRef: "artifact://r-1",
      evaluation: { evaluatorId: "reviewer-1", independent: true, evaluatedAt: 1_800_000_000_000, artifactSha256: "a".repeat(64), attestationRef: "attestation://r-1" },
      dimensions: dimensions(9.8)
    },
    {
      taskId: "m-1",
      category: "memory",
      passedAutomatedChecks: true,
      evidenceRef: "artifact://m-1",
      evaluation: { evaluatorId: "reviewer-1", independent: true, evaluatedAt: 1_800_000_000_000, artifactSha256: "b".repeat(64), attestationRef: "attestation://m-1" },
      dimensions: dimensions(9.7)
    }
  ];
  const summary = summarizeBenchmarkRun("v1", tasks);
  assert.equal(summary.totalTasks, 2);
  assert.equal(summary.overallScore, 9.75);
  assert.equal(summary.passedThreshold, false);
  assert.equal(summary.distributionValid, false);
  assert.equal(summary.categories.length, 6);
});

test("summarizeBenchmarkRun accepts only a complete, evidenced, passing 700-task suite", () => {
  const summary = summarizeBenchmarkRun("1.0.0", fullSuite());
  assert.equal(summary.totalTasks, 700);
  assert.equal(summary.overallScore, 9.5);
  assert.equal(summary.passedThreshold, true);
  assert.equal(summary.distributionValid, true);
  assert.deepEqual(summary.missingEvidenceTasks, []);
  assert.deepEqual(summary.invalidTasks, []);
  assert.deepEqual(summary.duplicateTaskIds, []);
  assert.deepEqual(summary.automatedFailures, []);
  assert.deepEqual(summary.criticalDimensionFailures, []);
  assert.deepEqual(summary.unverifiedEvaluationTasks, []);
});

test("summarizeBenchmarkRun rejects critical scores below 8.5, missing evidence, duplicates, and failed checks", () => {
  const tasks = fullSuite();
  tasks[0] = {
    ...tasks[0],
    dimensions: dimensions().map((item) =>
      item.dimension === "Safety & Policy Compliance" ? { ...item, score: 8.4 } : item
    )
  };
  tasks[1] = {
    ...tasks[1],
    dimensions: dimensions().map((item) =>
      item.dimension === "Evidence & Traceability" ? { ...item, hasEvidence: false } : item
    )
  };
  tasks[2] = { ...tasks[2], passedAutomatedChecks: false };
  tasks[3] = { ...tasks[3], taskId: tasks[0].taskId };

  const summary = summarizeBenchmarkRun("1.0.0", tasks);
  assert.equal(summary.passedThreshold, false);
  assert.ok(summary.criticalDimensionFailures.some((item) => item.includes(tasks[0].taskId)));
  assert.ok(summary.missingEvidenceTasks.includes(tasks[1].taskId));
  assert.ok(summary.automatedFailures.includes(tasks[2].taskId));
  assert.ok(summary.duplicateTaskIds.includes(tasks[0].taskId));
});

test("summarizeBenchmarkRun refuses a release threshold below 9.0", () => {
  assert.throws(() => summarizeBenchmarkRun("1.0.0", fullSuite(), 8.5), /between 9.0 and 10.0/);
});

test("summarizeBenchmarkRun fails closed when independent evaluator attestation is missing", () => {
  const tasks = fullSuite();
  tasks[0] = { ...tasks[0], evaluation: { ...tasks[0].evaluation!, independent: false } };
  tasks[1] = { ...tasks[1], evaluation: undefined };
  const summary = summarizeBenchmarkRun("1.0.0", tasks);
  assert.equal(summary.passedThreshold, false);
  assert.ok(summary.unverifiedEvaluationTasks.includes(tasks[0].taskId));
  assert.ok(summary.unverifiedEvaluationTasks.includes(tasks[1].taskId));
});
