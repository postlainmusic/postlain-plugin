import test from "node:test";
import assert from "node:assert/strict";
import { planCodeChange, validatePatchBoundaries } from "../../src/core/coding";

test("blocks high-risk code change without rollback plan", () => {
  const plan = planCodeChange({
    objective: "Refactor auth guard",
    targetFiles: ["src/auth/owner.ts"],
    exclusions: ["migrations/"],
    acceptanceCriteria: ["All auth tests pass"],
    riskLevel: "high"
  });

  assert.equal(plan.status, "blocked");
  assert.ok(plan.blockers.some((b) => b.includes("rollback plan")));
});

test("blocks target file that conflicts with exclusion", () => {
  const plan = planCodeChange({
    objective: "Update schema",
    targetFiles: ["migrations/0001_plugin_core.sql"],
    exclusions: ["migrations/"],
    acceptanceCriteria: ["Schema valid"],
    riskLevel: "low"
  });

  assert.equal(plan.status, "blocked");
  assert.ok(plan.blockers.some((b) => b.includes("conflicts with an explicit exclusion")));
});

test("rejects out-of-scope edits, forbidden paths, and secrets in patches", () => {
  const result = validatePatchBoundaries({
    files: [
      { path: "src/core/ok.ts", diff: "+export const ok = true;" },
      { path: "src/index.ts", diff: "+const leaked = 'sk-1234567890abcdefghij';" },
      { path: ".env", diff: "+API_KEY=something" }
    ],
    allowedPaths: ["src/core/"],
    excludedPaths: ["src/index.ts"]
  });

  assert.equal(result.valid, false);
  assert.ok(result.violations.some((v) => v.includes("Excluded path")));
  assert.ok(result.violations.some((v) => v.includes("Out-of-scope path")));
  assert.ok(result.violations.some((v) => v.includes("Forbidden path")));
  assert.ok(result.violations.some((v) => v.includes("Potential secret")));
});
