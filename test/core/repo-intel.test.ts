import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDependencyGraph,
  detectDependencyCycles,
  findImpactedModules,
  checkBoundaryRules
} from "../../src/core/repo-intel";

test("builds normalized dependency graph and detects transitive impact", () => {
  const graph = buildDependencyGraph([
    { path: "src/index.ts", imports: ["src/core/workflow.ts"], layer: "transport" },
    { path: "src/core/workflow.ts", imports: ["src/core/harness.ts"], layer: "core" },
    { path: "src/core/harness.ts", imports: [], layer: "core" }
  ]);

  assert.deepEqual(graph.nodes, [
    "src/core/harness.ts",
    "src/core/workflow.ts",
    "src/index.ts"
  ]);
  const impact = findImpactedModules(graph, ["src/core/harness.ts"]);
  assert.deepEqual(impact.direct, ["src/core/harness.ts"]);
  assert.deepEqual(impact.transitive, ["src/core/workflow.ts", "src/index.ts"]);
});

test("detects dependency cycles deterministically", () => {
  const graph = buildDependencyGraph([
    { path: "a.ts", imports: ["b.ts"] },
    { path: "b.ts", imports: ["c.ts"] },
    { path: "c.ts", imports: ["a.ts"] }
  ]);

  const cycles = detectDependencyCycles(graph);
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0], ["a.ts", "b.ts", "c.ts", "a.ts"]);
});

test("flags layer boundary violations", () => {
  const graph = buildDependencyGraph([
    { path: "src/core/bad.ts", imports: ["src/index.ts"], layer: "core" },
    { path: "src/index.ts", imports: [], layer: "transport" }
  ]);

  const violations = checkBoundaryRules(graph, [
    { fromLayer: "core", forbiddenTargets: ["transport"] }
  ]);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].from, "src/core/bad.ts");
  assert.equal(violations[0].to, "src/index.ts");
});
