import test from "node:test";
import assert from "node:assert/strict";
import {
  reconcileModelOutputs,
  selectModelTier
} from "../../src/core/cross-model";

test("selectModelTier routes based on complexity, risk, and reasoning flag", () => {
  assert.equal(selectModelTier({ complexity: "low", riskLevel: "low" }), "fast");
  assert.equal(selectModelTier({ complexity: "medium", riskLevel: "low" }), "balanced");
  assert.equal(selectModelTier({ complexity: "low", riskLevel: "high" }), "reasoning");
  assert.equal(
    selectModelTier({ complexity: "low", riskLevel: "low", requiresDeepReasoning: true }),
    "reasoning"
  );
});

test("reconcileModelOutputs flags consensus vs dissent and always requires verification", () => {
  const empty = reconcileModelOutputs([]);
  assert.equal(empty.status, "empty");
  assert.equal(empty.independentVerificationRequired, true);

  const consensus = reconcileModelOutputs([
    { modelId: "m1", answer: "42" },
    { modelId: "m2", answer: " 42 " }
  ]);
  assert.equal(consensus.status, "consensus");
  assert.equal(consensus.majorityAnswer, "42");
  assert.deepEqual(consensus.dissentingModels, []);
  assert.equal(consensus.independentVerificationRequired, true);

  const dissent = reconcileModelOutputs([
    { modelId: "m1", answer: "yes" },
    { modelId: "m2", answer: "yes" },
    { modelId: "m3", answer: "no" }
  ]);
  assert.equal(dissent.status, "dissent");
  assert.equal(dissent.majorityAnswer, "yes");
  assert.deepEqual(dissent.dissentingModels, ["m3"]);
  assert.equal(dissent.independentVerificationRequired, true);
});
