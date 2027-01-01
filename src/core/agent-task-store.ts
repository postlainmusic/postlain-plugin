export type AgentRecord = {
  id: string;
  name: string;
  role: string;
  capabilities: string[];
  status: "registered" | "disabled";
  createdAt: number;
  updatedAt: number;
};

export type AgentTaskRecord = {
  id: string;
  title: string;
  description: string;
  role: string;
  assignedAgentId: string | null;
  status: "queued" | "blocked" | "cancelled";
  dependencies: string[];
  idempotencyKey: string;
  createdAt: number;
  updatedAt: number;
};

type AgentRow = {
  id: string; name: string; role: string; capabilities_json: string;
  status: "registered" | "disabled"; created_at: number; updated_at: number;
};
type TaskRow = {
  id: string; title: string; description: string; role: string;
  assigned_agent_id: string | null; status: "queued" | "blocked" | "cancelled";
  dependencies_json: string; idempotency_key: string; created_at: number; updated_at: number;
};

function mapAgent(row: AgentRow): AgentRecord {
  return { id: row.id, name: row.name, role: row.role,
    capabilities: JSON.parse(row.capabilities_json) as string[],
    status: row.status, createdAt: row.created_at, updatedAt: row.updated_at };
}
function mapTask(row: TaskRow): AgentTaskRecord {
  return { id: row.id, title: row.title, description: row.description, role: row.role,
    assignedAgentId: row.assigned_agent_id, status: row.status,
    dependencies: JSON.parse(row.dependencies_json) as string[],
    idempotencyKey: row.idempotency_key, createdAt: row.created_at, updatedAt: row.updated_at };
}
async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

export class D1AgentTaskStore {
  constructor(private readonly db: D1Database) {}

  async registerAgent(ownerId: string, input: {
    id: string; name: string; role: string; capabilities: string[];
  }): Promise<{ agent: AgentRecord; created: boolean }> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const now = Date.now();
    const existing = await this.db.prepare(
      "SELECT id, name, role, capabilities_json, status, created_at, updated_at FROM agents WHERE owner_id = ? AND name = ? LIMIT 1"
    ).bind(ownerId, input.name.trim()).first<AgentRow>();
    if (existing) {
      if (existing.role !== input.role.trim() ||
          JSON.stringify(JSON.parse(existing.capabilities_json)) !== JSON.stringify(input.capabilities)) {
        throw new Error("An agent with this name already exists with different role or capabilities.");
      }
      return { agent: mapAgent(existing), created: false };
    }
    const row: AgentRow = {
      id: input.id, name: input.name.trim(), role: input.role.trim(),
      capabilities_json: JSON.stringify(input.capabilities), status: "registered",
      created_at: now, updated_at: now
    };
    try {
      await this.db.batch([
        this.db.prepare(
          "INSERT INTO agents (id, owner_id, name, role, capabilities_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'registered', ?, ?)"
        ).bind(row.id, ownerId, row.name, row.role, row.capabilities_json, now, now),
        this.db.prepare(
          "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) VALUES (?, ?, 'agent.register', 'agent', ?, ?, 'success', ?)"
        ).bind(crypto.randomUUID(), ownerId, row.id, await digest(JSON.stringify(input)), now)
      ]);
      return { agent: mapAgent(row), created: true };
    } catch (error) {
      // A concurrent identical registration may win the owner/name unique constraint.
      // Re-read before failing so safe retries converge on the single persisted identity.
      const raced = await this.db.prepare(
        "SELECT id, name, role, capabilities_json, status, created_at, updated_at FROM agents WHERE owner_id = ? AND name = ? LIMIT 1"
      ).bind(ownerId, row.name).first<AgentRow>();
      if (raced && raced.role === row.role &&
          JSON.stringify(JSON.parse(raced.capabilities_json)) === JSON.stringify(input.capabilities)) {
        return { agent: mapAgent(raced), created: false };
      }
      throw error;
    }
  }

  async listAgents(ownerId: string): Promise<AgentRecord[]> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const result = await this.db.prepare(
      "SELECT id, name, role, capabilities_json, status, created_at, updated_at FROM agents WHERE owner_id = ? ORDER BY created_at ASC LIMIT 200"
    ).bind(ownerId).all<AgentRow>();
    return (result.results ?? []).map(mapAgent);
  }

  async enqueueTask(ownerId: string, input: {
    id: string; title: string; description: string; role: string;
    assignedAgentId?: string; dependencies: string[]; idempotencyKey: string;
  }): Promise<{ task: AgentTaskRecord; created: boolean }> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const requestHash = await digest(JSON.stringify({
      title: input.title.trim(), description: input.description.trim(), role: input.role.trim(),
      assignedAgentId: input.assignedAgentId ?? null, dependencies: [...input.dependencies]
    }));
    const existing = await this.db.prepare(
      "SELECT id, title, description, role, assigned_agent_id, status, dependencies_json, idempotency_key, request_hash, created_at, updated_at FROM agent_tasks WHERE owner_id = ? AND idempotency_key = ? LIMIT 1"
    ).bind(ownerId, input.idempotencyKey).first<TaskRow & { request_hash: string }>();
    if (existing) {
      if (existing.request_hash !== requestHash) throw new Error("Idempotency key was already used for a different task payload.");
      return { task: mapTask(existing), created: false };
    }
    if (input.assignedAgentId) {
      const agent = await this.db.prepare(
        "SELECT id FROM agents WHERE owner_id = ? AND id = ? AND status = 'registered' LIMIT 1"
      ).bind(ownerId, input.assignedAgentId).first<{ id: string }>();
      if (!agent) throw new Error("Assigned agent is not registered and enabled for this owner.");
    }
    const now = Date.now();
    const row: TaskRow = {
      id: input.id, title: input.title.trim(), description: input.description.trim(),
      role: input.role.trim(), assigned_agent_id: input.assignedAgentId ?? null,
      status: input.dependencies.length > 0 ? "blocked" : "queued", dependencies_json: JSON.stringify(input.dependencies),
      idempotency_key: input.idempotencyKey, created_at: now, updated_at: now
    };
    try {
      await this.db.batch([
        this.db.prepare(
          "INSERT INTO agent_tasks (id, owner_id, title, description, role, assigned_agent_id, status, dependencies_json, idempotency_key, request_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(row.id, ownerId, row.title, row.description, row.role, row.assigned_agent_id, row.status,
          row.dependencies_json, row.idempotency_key, requestHash, now, now),
        this.db.prepare(
          "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) VALUES (?, ?, 'agent_task.enqueue', 'agent_task', ?, ?, 'success', ?)"
        ).bind(crypto.randomUUID(), ownerId, row.id, requestHash, now)
      ]);
      return { task: mapTask(row), created: true };
    } catch (error) {
      // D1's unique owner/idempotency-key constraint arbitrates concurrent retries.
      // If another request committed the same payload, return its canonical task.
      const raced = await this.db.prepare(
        "SELECT id, title, description, role, assigned_agent_id, status, dependencies_json, idempotency_key, request_hash, created_at, updated_at FROM agent_tasks WHERE owner_id = ? AND idempotency_key = ? LIMIT 1"
      ).bind(ownerId, input.idempotencyKey).first<TaskRow & { request_hash: string }>();
      if (raced && raced.request_hash === requestHash) {
        return { task: mapTask(raced), created: false };
      }
      throw error;
    }
  }

  async listTasks(ownerId: string, limit = 100): Promise<AgentTaskRecord[]> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const boundedLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const result = await this.db.prepare(
      "SELECT id, title, description, role, assigned_agent_id, status, dependencies_json, idempotency_key, created_at, updated_at FROM agent_tasks WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?"
    ).bind(ownerId, boundedLimit).all<TaskRow>();
    return (result.results ?? []).map(mapTask);
  }
}
