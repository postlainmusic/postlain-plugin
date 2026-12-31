import type { D1Database } from "@cloudflare/workers-types";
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
    const now = Date.now();

    await this.db.prepare(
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
    ).run();

    if (entry.supersedesId) {
      await this.db.prepare(
        "UPDATE memories SET status = 'superseded', updated_at = ? WHERE owner_id = ? AND id = ? AND status = 'active'"
      ).bind(now, input.ownerId, entry.supersedesId).run();
    }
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
    const result = await this.db.prepare(
      "UPDATE memories SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE owner_id = ? AND id = ? AND status IN ('active','superseded')"
    ).bind(now, now, ownerId, id).run();
    return (result.meta?.changes ?? 0) > 0;
  }
}
