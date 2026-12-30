import test from "node:test";
import assert from "node:assert/strict";
import { reviewHarness } from "../../src/core/harness";

test("blocks a task without acceptance criteria", () => {
  const result = reviewHarness({
    objective: "Ship a feature",
    scope: ["Implement the feature"],
    exclusions: ["Do not change billing"],
    acceptanceCriteria: [],
    riskLevel: "low",
    requestedActions: []
  });

  assert.equal(result.decision, "needs_clarification");
  assert.ok(result.blockers.some((item) => item.includes("acceptance criterion")));
});

test("requires human approval for production deployment", () => {
  const result = reviewHarness({
    objective: "Deploy the release",
    scope: ["Deploy version 1.0"],
    exclusions: ["Do not change DNS"],
    acceptanceCriteria: ["Health check returns success"],
    riskLevel: "medium",
    requestedActions: ["production_deploy"]
  });

  assert.equal(result.decision, "human_approval_required");
  assert.ok(result.requiredGates.includes("human_approval"));
});

test("requires recovery plan for destructive changes", () => {
  const result = reviewHarness({
    objective: "Remove obsolete data",
    scope: ["Delete the identified obsolete records"],
    exclusions: ["Keep active customer records"],
    acceptanceCriteria: ["Only approved records are removed"],
    riskLevel: "high",
    requestedActions: ["destructive_change"]
  });

  assert.equal(result.decision, "needs_clarification");
  assert.ok(result.blockers.some((item) => item.includes("rollback plan")));
  assert.ok(result.requiredGates.includes("independent_review"));
});

test("blocks empty scope even when called outside MCP schema validation", () => {
  const result = reviewHarness({
    objective: "Do work",
    scope: [],
    exclusions: [],
    acceptanceCriteria: ["A verifiable outcome exists"],
    riskLevel: "low",
    requestedActions: []
  });

  assert.equal(result.decision, "needs_clarification");
  assert.ok(result.blockers.some((item) => item.includes("in-scope")));
});
