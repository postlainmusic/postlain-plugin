import test from "node:test";
import assert from "node:assert/strict";
import { D1MemoryStore } from "../../src/core/memory-store";

type StatementRecord = { sql: string; values: unknown[] };
class FakeStatement {
  values: unknown[] = [];
  constructor(readonly sql: string, private readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async run() { this.db.runs.push({ sql: this.sql, values: this.values }); return { meta: { changes: 1 } }; }
  async all<T>() { this.db.runs.push({ sql: this.sql, values: this.values }); return { results: this.db.rows as T[] }; }
  async first<T>() { this.db.runs.push({ sql: this.sql, values: this.values }); return this.db.firstRow as T | null; }
}
class FakeD1 {
  runs: StatementRecord[] = [];
  batches: StatementRecord[][] = [];
  rows: Record<string, unknown>[] = [];
  firstRow: Record<string, unknown> | null = null;
  prepare(sql: string) { return new FakeStatement(sql, this); }
  async batch(statements: FakeStatement[]) {
    this.batches.push(statements.map((statement) => ({ sql: statement.sql, values: statement.values })));
    return [];
  }
}

const entry = {
  id: "mem-1",
  scope: "project" as const,
  scopeId: "postlain-plugin",
  key: "branch-policy",
  value: "main only",
  provenance: { sourceType: "user_instruction" as const, sourceReference: "owner instruction", actorId: "postlain-owner" },
  createdAt: 1_800_000_000_000,
  confidence: 0.99,
  sensitivity: "ordinary" as const
};

test("D1MemoryStore.put writes owner-scoped memory and supersedes in one batch", async () => {
  const db = new FakeD1();
  db.firstRow = { id: "mem-old", scope_type: "project", scope_id: "postlain-plugin", memory_key: "branch-policy" };
  const store = new D1MemoryStore(db as unknown as D1Database);
  const saved = await store.put({ ownerId: "owner-a", entry: { ...entry, supersedesId: "mem-old" } });
  assert.equal(saved.id, "mem-1");
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].length, 2);
  assert.match(db.batches[0][0].sql, /INSERT INTO memories/);
  assert.equal(db.batches[0][0].values[1], "owner-a");
  assert.match(db.batches[0][1].sql, /status = 'superseded'/);
});

test("D1MemoryStore.list maps rows and enforces owner filter before context assembly", async () => {
  const db = new FakeD1();
  db.rows = [{
    id: "mem-1", scope_type: "project", scope_id: "postlain-plugin",
    memory_key: "branch-policy", content: "main only", source_type: "user_instruction",
    source_reference: "owner instruction", actor_id: "postlain-owner", confidence: 0.99,
    sensitivity: "ordinary", status: "active", created_at: 1_800_000_000_000,
    updated_at: 1_800_000_000_000, expires_at: null, deleted_at: null, supersedes_id: null
  }];
  const context = await new D1MemoryStore(db as unknown as D1Database).list("owner-a", {
    now: 1_800_000_000_001, maxItems: 10, maxChars: 1000
  });
  assert.equal(context.entries.length, 1);
  assert.equal(context.entries[0].value, "main only");
  assert.match(db.runs[0].sql, /owner_id = \?/);
  assert.equal(db.runs[0].values[0], "owner-a");
});

test("D1MemoryStore.forget physically removes private content and writes an audit event", async () => {
  const db = new FakeD1();
  db.firstRow = { id: "mem-1" };
  const deleted = await new D1MemoryStore(db as unknown as D1Database).forget("owner-a", "mem-1");
  assert.equal(deleted, true);
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].length, 3);
  assert.match(db.batches[0][1].sql, /DELETE FROM memories/);
  assert.match(db.batches[0][2].sql, /INSERT INTO audit_events/);
  assert.equal(db.batches[0][1].values[0], "owner-a");
});

test("D1MemoryStore.forget cannot delete another owner's memory", async () => {
  const db = new FakeD1();
  db.firstRow = null;
  const deleted = await new D1MemoryStore(db as unknown as D1Database).forget("owner-b", "mem-1");
  assert.equal(deleted, false);
  assert.equal(db.batches.length, 0);
});

test("D1MemoryStore refuses cross-owner supersession", async () => {
  const db = new FakeD1();
  db.firstRow = null;
  await assert.rejects(
    () => new D1MemoryStore(db as unknown as D1Database).put({
      ownerId: "owner-a",
      entry: { ...entry, supersedesId: "other-owner-memory" }
    }),
    /does not exist for this owner/
  );
  assert.equal(db.batches.length, 0);
});

test("D1MemoryStore binds owner-scope IDs to the authenticated owner", async () => {
  const db = new FakeD1();
  await assert.rejects(
    () => new D1MemoryStore(db as unknown as D1Database).put({
      ownerId: "owner-a",
      entry: { ...entry, scope: "owner", scopeId: "owner-b" }
    }),
    /authenticated owner id/
  );
  assert.equal(db.batches.length, 0);
});
