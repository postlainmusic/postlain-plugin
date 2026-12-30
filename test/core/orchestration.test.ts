import test from "node:test";
import assert from "node:assert/strict";
import {
  detectAgentDeadlock,
  enforceWriteOwnership,
  planDelegation
} from "../../src/core/orchestration";

test("planDelegation orders waves by dependencies and reports conflicts", () => {
  const plan = planDelegation([
    { id: "t1", role: "implementer", ownedPaths: ["src/core"], dependencies: [] },
    { id: "t2", role: "qa", ownedPaths: ["test/core"], dependencies: ["t1"] },
    { id: "t3", role: "implementer", ownedPaths: ["src/core/a.ts"], dependencies: [] }
  ]);

  assert.deepEqual(plan.waves, [["t1", "t3"], ["t2"]]);
  assert.deepEqual(plan.blockedTaskIds, []);
  assert.ok(plan.conflicts.length > 0);
});

test("enforceWriteOwnership allows disjoint paths and flags overlaps", () => {
  const ok = enforceWriteOwnership([
    { id: "a", ownedPaths: ["src/a.ts"] },
    { id: "b", ownedPaths: ["src/b.ts"] }
  ]);
  assert.equal(ok.valid, true);

  const overlap = enforceWriteOwnership([
    { id: "a", ownedPaths: ["src/core"] },
    { id: "b", ownedPaths: ["src/core/orchestration.ts"] }
  ]);
  assert.equal(overlap.valid, false);
  assert.ok(overlap.violations.length >= 1);
});

test("detectAgentDeadlock detects cycles and accepts acyclic wait graphs", () => {
  const acyclic = detectAgentDeadlock([
    { agentId: "a", waitingOnAgentId: "b" },
    { agentId: "b", waitingOnAgentId: "c" }
  ]);
  assert.equal(acyclic.hasDeadlock, false);
  assert.deepEqual(acyclic.cycles, []);

  const cyclic = detectAgentDeadlock([
    { agentId: "a", waitingOnAgentId: "b" },
    { agentId: "b", waitingOnAgentId: "a" }
  ]);
  assert.equal(cyclic.hasDeadlock, true);
  assert.equal(cyclic.cycles.length, 1);
});
