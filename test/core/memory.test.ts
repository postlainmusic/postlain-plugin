import test from "node:test";
import assert from "node:assert/strict";
import {
  assembleContext,
  detectMemoryConflicts,
  isMemoryFresh,
  markMemoryDeleted,
  validateMemoryEntry,
  type MemoryEntry
} from "../../src/core/memory";

const NOW = 1_700_000_000_000;

function makeEntry(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id: "m1",
    scope: "project",
    scopeId: "postlain-plugin",
    key: "branch_policy",
    value: "main only",
    provenance: { sourceType: "user_instruction", sourceReference: "AGENTS.md" },
    createdAt: NOW - 10_000,
    confidence: 0.95,
    ...overrides
  };
}

test("validateMemoryEntry accepts valid entry and rejects invalid fields", () => {
  assert.deepEqual(validateMemoryEntry(makeEntry()), { valid: true, errors: [] });

  const invalid = validateMemoryEntry(
    makeEntry({
      id: "",
      key: " ",
      value: "",
      confidence: 1.5,
      expiresAt: NOW - 20_000
    })
  );
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 4);
});

test("isMemoryFresh filters expired and deleted entries", () => {
  assert.equal(isMemoryFresh(makeEntry(), NOW), true);
  assert.equal(isMemoryFresh(makeEntry({ expiresAt: NOW - 1 }), NOW), false);
  assert.equal(isMemoryFresh(makeEntry({ deletedAt: NOW - 1 }), NOW), false);
});

test("markMemoryDeleted returns a new immutable record", () => {
  const original = makeEntry();
  const deleted = markMemoryDeleted(original, NOW);

  assert.equal(original.deletedAt, undefined);
  assert.equal(deleted.deletedAt, NOW);
  assert.notEqual(deleted, original);
  assert.equal(isMemoryFresh(deleted, NOW), false);
});

test("detectMemoryConflicts flags conflicting active entries and ignores superseded ones", () => {
  const conflicting = [
    makeEntry({ id: "m1", value: "main only" }),
    makeEntry({ id: "m2", value: "feature branches allowed" })
  ];
  const conflicts = detectMemoryConflicts(conflicting, NOW);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].entryIds, ["m1", "m2"]);

  const resolved = [
    makeEntry({ id: "m1", value: "main only" }),
    makeEntry({ id: "m2", value: "main only with PR", supersedesId: "m1" })
  ];
  assert.equal(detectMemoryConflicts(resolved, NOW).length, 0);
});

test("assembleContext enforces scope precedence, restricted filter, expiry, and budgets", () => {
  const entries: MemoryEntry[] = [
    makeEntry({ id: "owner-1", scope: "owner", scopeId: "o1", key: "tone", value: "concise" }),
    makeEntry({ id: "session-1", scope: "session", scopeId: "s1", key: "tone", value: "detailed" }),
    makeEntry({ id: "expired-1", key: "old", value: "stale", expiresAt: NOW - 5 }),
    makeEntry({ id: "secret-1", key: "private_note", value: "restricted", sensitivity: "restricted" }),
    makeEntry({ id: "task-1", scope: "task", scopeId: "t1", key: "goal", value: "finish phase 1" })
  ];

  const ctx = assembleContext(entries, {
    now: NOW,
    maxItems: 2,
    maxChars: 100
  });

  assert.equal(ctx.entries.length, 2);
  assert.equal(ctx.entries[0].id, "session-1");
  assert.equal(ctx.entries[1].id, "task-1");
  assert.equal(ctx.omittedExpiredOrDeleted, 1);
  assert.equal(ctx.omittedByScope, 1);
  assert.equal(ctx.totalChars, "tone".length + "detailed".length + "goal".length + "finish phase 1".length);
});
