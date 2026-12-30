import test from "node:test";
import assert from "node:assert/strict";
import { buildHarnessWorkflow, buildWorkflow } from "../../src/core/workflow";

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

test("buildHarnessWorkflow produces the 7 Phase 1 lifecycle stages with gates and recovery metadata", () => {
  const steps = buildHarnessWorkflow({
    objective: "Upgrade intelligence foundation",
    deliverable: "Core engines with tests",
    constraints: ["main only"],
    acceptanceCriteria: ["npm test passes"],
    riskLevel: "high"
  });

  assert.deepEqual(
    steps.map((step) => step.stage),
    ["understand", "plan", "delegate", "execute", "verify", "recover", "complete"]
  );
  assert.equal(steps.find((step) => step.stage === "plan")?.humanGate, true);
  assert.equal(steps.find((step) => step.stage === "execute")?.humanGate, true);
  assert.equal(steps.find((step) => step.stage === "verify")?.humanGate, true);
  assert.equal(steps.find((step) => step.stage === "recover")?.humanGate, true);
  assert.equal(steps.find((step) => step.stage === "complete")?.humanGate, true);
  assert.ok(steps.every((step) => step.recoveryTrigger.length > 0 && step.evidenceRequired.length > 0));
});

