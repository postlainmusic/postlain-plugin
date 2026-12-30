import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkflow } from "../../src/core/workflow";

test("creates the required seven workflow stages in order", () => {
  const steps = buildWorkflow({
    objective: "Build a reliable service",
    deliverable: "A tested service",
    constraints: ["Do not modify unrelated systems"],
    acceptanceCriteria: ["All tests pass"],
    riskLevel: "medium"
  });

  assert.deepEqual(
    steps.map((step) => step.stage),
    [
      "input",
      "plan",
      "draft",
      "human_approval",
      "execution",
      "verification",
      "completion"
    ]
  );
});

test("marks execution and verification as high-risk gates", () => {
  const steps = buildWorkflow({
    objective: "Perform a production migration",
    deliverable: "Migrated production system",
    constraints: [],
    acceptanceCriteria: ["Migration verified"],
    riskLevel: "critical"
  });

  assert.equal(steps.find((step) => step.stage === "execution")?.humanGate, true);
  assert.equal(steps.find((step) => step.stage === "verification")?.humanGate, true);
});
