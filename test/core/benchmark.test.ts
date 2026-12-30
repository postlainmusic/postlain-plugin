import test from "node:test";
import assert from "node:assert/strict";
import {
  BENCHMARK_TARGET_COUNTS,
  createBenchmarkSummary,
  validateBenchmarkDistribution
} from "../../src/core/benchmark";

test("validateBenchmarkDistribution accepts exact 700-task target and flags mismatches", () => {
  const valid = validateBenchmarkDistribution(BENCHMARK_TARGET_COUNTS);
  assert.equal(valid.valid, true);
  assert.equal(valid.totalTasks, 700);
  assert.deepEqual(valid.mismatches, []);

  const invalid = validateBenchmarkDistribution({
    ...BENCHMARK_TARGET_COUNTS,
    reasoning: 99,
    coding_debugging: 150
  });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.mismatches.length, 2);
});

test("createBenchmarkSummary aggregates pass rates and category counts", () => {
  const summary = createBenchmarkSummary([
    { id: "r1", category: "reasoning", passed: true, score: 9 },
    { id: "r2", category: "reasoning", passed: false, score: 5 },
    { id: "c1", category: "coding_debugging", passed: true, score: 10 }
  ]);

  assert.equal(summary.totalTasks, 3);
  assert.equal(summary.passedTasks, 2);
  assert.equal(summary.failedTasks, 1);
  assert.equal(summary.passRate, 0.6667);
  assert.equal(summary.averageScore, 8);
  assert.equal(summary.distributionValid, false);
  assert.equal(summary.byCategory.reasoning.total, 2);
  assert.equal(summary.byCategory.coding_debugging.target, 200);
});
