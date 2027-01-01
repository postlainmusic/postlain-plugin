import test from "node:test";
import assert from "node:assert/strict";
import { D1AgentTaskStore } from "../../src/core/agent-task-store";

type RecordCall = { sql: string; values: unknown[] };
class FakeStatement {
  values: unknown[] = [];
  constructor(readonly sql: string, private readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async all<T>() { this.db.calls.push({ sql: this.sql, values: this.values }); return { results: this.db.rows as T[] }; }
  async first<T>() {
    this.db.calls.push({ sql: this.sql, values: this.values });
    return (this.db.firstRows.length ? this.db.firstRows.shift() : this.db.firstRow) as T | null;
  }
}
class FakeD1 {
  calls: RecordCall[] = [];
  batches: RecordCall[][] = [];
  rows: Record<string, unknown>[] = [];
  firstRow: Record<string, unknown> | null = null;
  firstRows: Array<Record<string, unknown> | null> = [];
  batchError?: Error;
  batchResults: Array<{ meta?: { changes?: number } }> = [];
  prepare(sql: string) { return new FakeStatement(sql, this); }
  async batch(statements: FakeStatement[]) {
    this.batches.push(statements.map((s) => ({ sql: s.sql, values: s.values })));
    if (this.batchError) throw this.batchError;
    return this.batchResults as D1Result[];
  }
}

test("registerAgent is owner-scoped, idempotent for an identical identity, and audited", async () => {
  const db = new FakeD1();
  const store = new D1AgentTaskStore(db as unknown as D1Database);
  const created = await store.registerAgent("owner-a", {
    id: "agent-1", name: "Researcher", role: "research", capabilities: ["web-search"]
  });
  assert.equal(created.created, true);
  assert.equal(db.batches[0].length, 2);
  assert.equal(db.batches[0][0].values[1], "owner-a");
  assert.match(db.batches[0][1].sql, /audit_events/);

  db.firstRow = {
    id: "agent-1", name: "Researcher", role: "research",
    capabilities_json: '["web-search"]', status: "registered",
    created_at: 10, updated_at: 10
  };
  const repeated = await store.registerAgent("owner-a", {
    id: "agent-new", name: "Researcher", role: "research", capabilities: ["web-search"]
  });
  assert.equal(repeated.created, false);
  assert.equal(repeated.agent.id, "agent-1");
});

test("registerAgent rejects changing capabilities under an existing name", async () => {
  const db = new FakeD1();
  db.firstRow = {
    id: "agent-1", name: "Researcher", role: "research",
    capabilities_json: '["web-search"]', status: "registered",
    created_at: 10, updated_at: 10
  };
  await assert.rejects(() => new D1AgentTaskStore(db as unknown as D1Database).registerAgent(
    "owner-a", { id: "agent-new", name: "Researcher", role: "research", capabilities: ["deploy"] }
  ), /different role or capabilities/);
  assert.equal(db.batches.length, 0);
});

test("enqueueTask persists a task and audit receipt with an idempotency hash", async () => {
  const db = new FakeD1();
  const result = await new D1AgentTaskStore(db as unknown as D1Database).enqueueTask("owner-a", {
    id: "task-1", title: "Review", description: "Review source evidence", role: "reviewer",
    dependencies: [], idempotencyKey: "request-1"
  });
  assert.equal(result.created, true);
  assert.equal(result.task.status, "queued");
  assert.equal(db.batches[0].length, 2);
  assert.match(db.batches[0][0].sql, /INSERT INTO agent_tasks/);
  assert.match(db.batches[0][1].sql, /audit_events/);
  assert.equal(db.batches[0][0].values[1], "owner-a");
});

test("enqueueTask rejects assignment to an agent outside the owner's registry", async () => {
  const db = new FakeD1();
  db.firstRow = null;
  await assert.rejects(() => new D1AgentTaskStore(db as unknown as D1Database).enqueueTask("owner-a", {
    id: "task-1", title: "Review", description: "Review", role: "reviewer",
    assignedAgentId: "foreign-agent", dependencies: [], idempotencyKey: "request-1"
  }), /not registered and enabled/);
  assert.equal(db.batches.length, 0);
});

test("enqueueTask returns same task for a matching idempotency key and rejects payload changes", async () => {
  const db = new FakeD1();
  db.firstRow = {
    id: "task-1", title: "Review", description: "Review source evidence", role: "reviewer",
    assigned_agent_id: null, status: "queued", dependencies_json: "[]",
    idempotency_key: "request-1",
    request_hash: "PLACEHOLDER",
    created_at: 10, updated_at: 10
  };
  const input = {
    id: "task-new", title: "Review", description: "Review source evidence", role: "reviewer",
    dependencies: [], idempotencyKey: "request-1"
  };
  const store = new D1AgentTaskStore(db as unknown as D1Database);
  const hashBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({
    title: "Review", description: "Review source evidence", role: "reviewer",
    assignedAgentId: null, dependencies: []
  })));
  db.firstRow.request_hash = [...new Uint8Array(hashBytes)].map((part) => part.toString(16).padStart(2, "0")).join("");
  const existing = await store.enqueueTask("owner-a", input);
  assert.equal(existing.created, false);
  assert.equal(existing.task.id, "task-1");
  await assert.rejects(() => store.enqueueTask("owner-a", { ...input, title: "Different" }), /different task payload/);
});


test("registerAgent converges when a concurrent identical registration wins the unique constraint", async () => {
  const db = new FakeD1();
  const racedAgent = {
    id: "agent-winner", name: "Researcher", role: "research",
    capabilities_json: '["web-search"]', status: "registered" as const,
    created_at: 10, updated_at: 10
  };
  db.firstRows = [null, racedAgent];
  db.batchError = new Error("UNIQUE constraint failed: agents.owner_id, agents.name");
  const result = await new D1AgentTaskStore(db as unknown as D1Database).registerAgent(
    "owner-a", { id: "agent-loser", name: "Researcher", role: "research", capabilities: ["web-search"] }
  );
  assert.equal(result.created, false);
  assert.equal(result.agent.id, "agent-winner");
});

test("enqueueTask converges concurrent matching idempotency retries on the committed task", async () => {
  const db = new FakeD1();
  const requestHash = [...new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify({
      title: "Review", description: "Review source evidence", role: "reviewer",
      assignedAgentId: null, dependencies: []
    }))
  ))].map((part) => part.toString(16).padStart(2, "0")).join("");
  const racedTask = {
    id: "task-winner", title: "Review", description: "Review source evidence", role: "reviewer",
    assigned_agent_id: null, status: "queued" as const, dependencies_json: "[]",
    idempotency_key: "request-race", request_hash: requestHash,
    created_at: 10, updated_at: 10
  };
  db.firstRows = [null, racedTask];
  db.batchError = new Error("UNIQUE constraint failed: agent_tasks.owner_id, agent_tasks.idempotency_key");
  const result = await new D1AgentTaskStore(db as unknown as D1Database).enqueueTask("owner-a", {
    id: "task-loser", title: "Review", description: "Review source evidence", role: "reviewer",
    dependencies: [], idempotencyKey: "request-race"
  });
  assert.equal(result.created, false);
  assert.equal(result.task.id, "task-winner");
});


test("registerAgent treats capability order as an equivalent definition", async () => {
  const db = new FakeD1();
  db.firstRow = {
    id: "agent-1", name: "Researcher", role: "research",
    capabilities_json: '["web-search","citation-review"]', status: "registered",
    created_at: 10, updated_at: 10
  };
  const result = await new D1AgentTaskStore(db as unknown as D1Database).registerAgent(
    "owner-a", { id: "agent-new", name: "Researcher", role: "research", capabilities: ["citation-review", "web-search"] }
  );
  assert.equal(result.created, false);
  assert.equal(result.agent.id, "agent-1");
});

test("setAgentStatus is owner-scoped and writes an audit event only for a state change", async () => {
  const db = new FakeD1();
  const registered = {
    id: "agent-1", name: "Researcher", role: "research",
    capabilities_json: '["web-search"]', status: "registered" as const,
    created_at: 10, updated_at: 10
  };
  const disabled = { ...registered, status: "disabled" as const, updated_at: 20 };
  db.firstRows = [registered, disabled];
  db.batchResults = [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
  const result = await new D1AgentTaskStore(db as unknown as D1Database).setAgentStatus("owner-a", "agent-1", "disabled");
  assert.equal(result.changed, true);
  assert.equal(result.agent.status, "disabled");
  assert.match(db.batches[0][0].sql, /owner_id = \? AND id = \?/);
  assert.match(db.batches[0][1].sql, /WHERE changes\(\) > 0/);
});

test("cancelTask is owner-scoped, conditional, and audited", async () => {
  const db = new FakeD1();
  const queued = {
    id: "task-1", title: "Review", description: "Review", role: "reviewer",
    assigned_agent_id: null, status: "queued" as const, dependencies_json: "[]",
    idempotency_key: "request-1", created_at: 10, updated_at: 10
  };
  const cancelled = { ...queued, status: "cancelled" as const, updated_at: 20 };
  db.firstRows = [queued, cancelled];
  db.batchResults = [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
  const result = await new D1AgentTaskStore(db as unknown as D1Database).cancelTask("owner-a", "task-1");
  assert.equal(result.changed, true);
  assert.equal(result.task.status, "cancelled");
  assert.match(db.batches[0][0].sql, /status IN \('queued', 'blocked'\)/);
  assert.match(db.batches[0][1].sql, /WHERE changes\(\) > 0/);
});

test("listTasks filters by authenticated owner", async () => {
  const db = new FakeD1();
  db.rows = [{
    id: "task-1", title: "Review", description: "Review", role: "reviewer",
    assigned_agent_id: null, status: "queued", dependencies_json: "[]",
    idempotency_key: "request-1", created_at: 10, updated_at: 10
  }];
  const rows = await new D1AgentTaskStore(db as unknown as D1Database).listTasks("owner-a");
  assert.equal(rows.length, 1);
  assert.match(db.calls[0].sql, /owner_id = \?/);
  assert.equal(db.calls[0].values[0], "owner-a");
});

test("enqueueTask keeps dependent tasks blocked until a scheduler resolves dependencies", async () => {
  const db = new FakeD1();
  const result = await new D1AgentTaskStore(db as unknown as D1Database).enqueueTask("owner-a", {
    id: "task-dependent", title: "Verify", description: "Wait for research",
    role: "reviewer", dependencies: ["research-task"], idempotencyKey: "request-dependent"
  });
  assert.equal(result.task.status, "blocked");
  assert.equal(db.batches[0][0].values[6], "blocked");
});
