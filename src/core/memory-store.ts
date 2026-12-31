import {
  assembleContext,
  validateMemoryEntry,
  type AssembleContextOptions,
  type MemoryEntry,
  type MemoryScope,
  type MemorySensitivity,
  type MemorySourceType
} from "./memory";

type MemoryRow = {
  id: string;
  scope_type: MemoryScope;
  scope_id: string;
  memory_key: string;
  content: string;
  source_type: MemorySourceType;
  source_reference: string | null;
  actor_id: string | null;
  confidence: number;
  sensitivity: MemorySensitivity;
  status: "active" | "superseded" | "deleted";
  created_at: number;
  updated_at: number;
  expires_at: number | null;
  deleted_at: number | null;
  supersedes_id: string | null;
};

export type PutMemoryInput = {
  ownerId: string;
  entry: MemoryEntry;
};

function rowToEntry(row: MemoryRow): MemoryEntry {
  return {
    id: row.id,
    scope: row.scope_type,
    scopeId: row.scope_id,
    key: row.memory_key,
    value: row.content,
    provenance: {
      sourceType: row.source_type,
      ...(row.source_reference ? { sourceReference: row.source_reference } : {}),
      ...(row.actor_id ? { actorId: row.actor_id } : {})
    },
    createdAt: row.created_at,
    ...(row.expires_at !== null ? { expiresAt: row.expires_at } : {}),
    ...(row.deleted_at !== null ? { deletedAt: row.deleted_at } : {}),
    confidence: row.confidence,
    sensitivity: row.sensitivity,
    ...(row.supersedes_id ? { supersedesId: row.supersedes_id } : {})
  };
}

export class D1MemoryStore {
  constructor(private readonly db: D1Database) {}

  async put(input: PutMemoryInput): Promise<MemoryEntry> {
    if (!input.ownerId.trim()) throw new Error("Memory owner is required.");
    const validation = validateMemoryEntry(input.entry);
    if (!validation.valid) throw new Error(validation.errors.join(" "));
    const entry = input.entry;
    if (entry.scope === "owner" && entry.scopeId !== input.ownerId) {
      throw new Error("Owner-scope memory must use the authenticated owner id as its scope id.");
    }
    const now = Date.now();

    if (entry.supersedesId) {
      const previous = await this.db.prepare(
        "SELECT id, scope_type, scope_id, memory_key FROM memories WHERE owner_id = ? AND id = ? AND status = 'active' LIMIT 1"
      ).bind(input.ownerId, entry.supersedesId).first<{
        id: string;
        scope_type: MemoryScope;
        scope_id: string;
        memory_key: string;
      }>();
      if (!previous) throw new Error("The memory being superseded does not exist for this owner.");
      if (
        previous.scope_type !== entry.scope ||
        previous.scope_id !== entry.scopeId ||
        previous.memory_key.trim().toLowerCase() !== entry.key.trim().toLowerCase()
      ) {
        throw new Error("A memory can only supersede an active entry with the same owner, scope, scope id, and key.");
      }
    }

    const insert = this.db.prepare(
      `INSERT INTO memories (
        id, owner_id, scope_type, scope_id, memory_key, content, source_type,
        source_reference, actor_id, confidence, sensitivity, status,
        created_at, updated_at, expires_at, deleted_at, supersedes_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, NULL, ?)`
    ).bind(
      entry.id, input.ownerId, entry.scope, entry.scopeId, entry.key.trim(),
      entry.value, entry.provenance.sourceType, entry.provenance.sourceReference ?? null,
      entry.provenance.actorId ?? null, entry.confidence, entry.sensitivity ?? "ordinary",
      entry.createdAt, now, entry.expiresAt ?? null, entry.supersedesId ?? null
    );
    const statements = [insert];
    if (entry.supersedesId) {
      statements.push(this.db.prepare(
        "UPDATE memories SET status = 'superseded', updated_at = ? WHERE owner_id = ? AND id = ? AND status = 'active'"
      ).bind(now, input.ownerId, entry.supersedesId));
    }
    await this.db.batch(statements);
    return entry;
  }

  async list(ownerId: string, options: AssembleContextOptions): Promise<ReturnType<typeof assembleContext>> {
    if (!ownerId.trim()) throw new Error("Memory owner is required.");
    const result = await this.db.prepare(
      `SELECT id, scope_type, scope_id, memory_key, content, source_type,
        source_reference, actor_id, confidence, sensitivity, status,
        created_at, updated_at, expires_at, deleted_at, supersedes_id
       FROM memories
       WHERE owner_id = ? AND status = 'active'
         AND (expires_at IS NULL OR expires_at > ?)
       ORDER BY updated_at DESC
       LIMIT 500`
    ).bind(ownerId, options.now).all<MemoryRow>();
    const entries = (result.results ?? []).map(rowToEntry);
    return assembleContext(entries, options);
  }

  async forget(ownerId: string, id: string): Promise<boolean> {
    if (!ownerId.trim() || !id.trim()) throw new Error("Memory owner and entry id are required.");
    const now = Date.now();
    const exists = await this.db.prepare(
      "SELECT id FROM memories WHERE owner_id = ? AND id = ? LIMIT 1"
    ).bind(ownerId, id).first<{ id: string }>();
    if (!exists) return false;
    await this.db.batch([
      this.db.prepare(
        "UPDATE memories SET supersedes_id = NULL WHERE owner_id = ? AND supersedes_id = ?"
      ).bind(ownerId, id),
      this.db.prepare(
        "DELETE FROM memories WHERE owner_id = ? AND id = ?"
      ).bind(ownerId, id),
      this.db.prepare(
        "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) VALUES (?, ?, 'memory.forget', 'memory', ?, NULL, 'success', ?)"
      ).bind(crypto.randomUUID(), ownerId, id, now)
    ]);
    return true;
  }
}
