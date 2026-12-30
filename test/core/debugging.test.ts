import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyFailure,
  rankHypotheses,
  buildDebugPlan
} from "../../src/core/debugging";

test("classifies common failure categories", () => {
  assert.equal(classifyFailure("error TS2322: Type 'string' is not assignable to type 'number'").category, "type");
  assert.equal(classifyFailure("401 Unauthorized: invalid_token").category, "auth");
  assert.equal(classifyFailure("ECONNREFUSED timed out").category, "network");
  assert.equal(classifyFailure("SyntaxError: Unexpected token '}'").category, "syntax");
});

test("ranks hypotheses by evidence, specificity, and reproducibility", () => {
  const ranked = rankHypotheses([
    {
      id: "h-low",
      statement: "Maybe a cosmic ray",
      evidence: [],
      specificity: "low",
      reproducible: false
    },
    {
      id: "h-high",
      statement: "Missing OAuth route prefix",
      evidence: ["404 on POST /mcp", "Logs show path mismatch"],
      specificity: "high",
      reproducible: true
    }
  ]);

  assert.equal(ranked[0].id, "h-high");
  assert.equal(ranked[0].rank, 1);
  assert.ok(ranked[0].score > ranked[1].score);
});

test("builds bounded diagnostic plan with top hypothesis", () => {
  const plan = buildDebugPlan(
    "403 Forbidden: access denied",
    [
      {
        id: "h1",
        statement: "Token scope missing read permission",
        evidence: ["JWT scope list omits read"],
        specificity: "high",
        reproducible: true
      }
    ],
    3
  );

  assert.equal(plan.classification.category, "auth");
  assert.equal(plan.topHypothesis?.id, "h1");
  assert.equal(plan.steps.length, 3);
});
