export type MemoryScope = "owner" | "project" | "task" | "agent" | "session";

export type MemorySourceType =
  | "user_instruction"
  | "conversation"
  | "file"
  | "tool"
  | "external_source";

export type MemorySensitivity = "ordinary" | "private" | "restricted";

export type MemoryProvenance = {
  sourceType: MemorySourceType;
  sourceReference?: string;
  actorId?: string;
};

export type MemoryEntry = {
  id: string;
  scope: MemoryScope;
  scopeId: string;
  key: string;
  value: string;
  provenance: MemoryProvenance;
  createdAt: number;
  expiresAt?: number;
  deletedAt?: number;
  confidence: number;
  sensitivity?: MemorySensitivity;
  supersedesId?: string;
};

export type MemoryValidationResult = {
  valid: boolean;
  errors: string[];
};

export type MemoryConflict = {
  key: string;
  scope: MemoryScope;
  scopeId: string;
  entryIds: string[];
  values: string[];
  reason: string;
};

export type AssembleContextOptions = {
  now: number;
  maxItems: number;
  maxChars: number;
  allowedScopes?: MemoryScope[];
  includeRestricted?: boolean;
  scopeIds?: Partial<Record<MemoryScope, string>>;
};

export type AssembledContext = {
  entries: MemoryEntry[];
  conflicts: MemoryConflict[];
  omittedExpiredOrDeleted: number;
  omittedByScope: number;
  omittedByBudget: number;
  totalChars: number;
};

const VALID_SCOPES: ReadonlySet<MemoryScope> = new Set([
  "owner",
  "project",
  "task",
  "agent",
  "session"
]);

const VALID_SOURCE_TYPES: ReadonlySet<MemorySourceType> = new Set([
  "user_instruction",
  "conversation",
  "file",
  "tool",
  "external_source"
]);

// Higher number = higher precedence when keys match across scopes.
const SCOPE_PRECEDENCE: Record<MemoryScope, number> = {
  owner: 1,
  project: 2,
  agent: 3,
  task: 4,
  session: 5
};

export function validateMemoryEntry(entry: MemoryEntry): MemoryValidationResult {
  const errors: string[] = [];

  if (!entry.id || entry.id.trim().length === 0) {
    errors.push("Memory entry id is required.");
  }
  if (!VALID_SCOPES.has(entry.scope)) {
    errors.push(`Invalid memory scope: ${String(entry.scope)}.`);
  }
  if (!entry.scopeId || entry.scopeId.trim().length === 0) {
    errors.push("Memory scopeId is required.");
  }
  if (!entry.key || entry.key.trim().length === 0) {
    errors.push("Memory key is required.");
  }
  if (typeof entry.value !== "string" || entry.value.trim().length === 0) {
    errors.push("Memory value must be a non-empty string.");
  }
  if (!entry.provenance || !VALID_SOURCE_TYPES.has(entry.provenance.sourceType)) {
    errors.push("Memory provenance.sourceType is invalid or missing.");
  }
  if (typeof entry.createdAt !== "number" || !Number.isFinite(entry.createdAt)) {
    errors.push("Memory createdAt must be a finite timestamp.");
  }
  if (
    entry.expiresAt !== undefined &&
    (typeof entry.expiresAt !== "number" || !Number.isFinite(entry.expiresAt) || entry.expiresAt < entry.createdAt)
  ) {
    errors.push("Memory expiresAt must be a finite timestamp >= createdAt.");
  }
  if (
    entry.deletedAt !== undefined &&
    (typeof entry.deletedAt !== "number" || !Number.isFinite(entry.deletedAt))
  ) {
    errors.push("Memory deletedAt must be a finite timestamp.");
  }
  if (typeof entry.confidence !== "number" || !Number.isFinite(entry.confidence) || entry.confidence < 0 || entry.confidence > 1) {
    errors.push("Memory confidence must be a number between 0 and 1.");
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export function isMemoryFresh(entry: MemoryEntry, now: number): boolean {
  if (entry.deletedAt !== undefined) {
    return false;
  }
  if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
    return false;
  }
  return true;
}

export function markMemoryDeleted(entry: MemoryEntry, deletedAt: number): MemoryEntry {
  return {
    ...entry,
    provenance: { ...entry.provenance },
    deletedAt
  };
}

export function detectMemoryConflicts(entries: MemoryEntry[], now: number): MemoryConflict[] {
  const active = entries.filter((entry) => isMemoryFresh(entry, now));
  const grouped = new Map<string, MemoryEntry[]>();

  for (const entry of active) {
    const groupKey = `${entry.scope}::${entry.scopeId}::${entry.key.trim().toLowerCase()}`;
    const existing = grouped.get(groupKey);
    if (existing) {
      existing.push(entry);
    } else {
      grouped.set(groupKey, [entry]);
    }
  }

  const conflicts: MemoryConflict[] = [];
  for (const group of grouped.values()) {
    if (group.length < 2) {
      continue;
    }
    const supersededIds = new Set(
      group.map((entry) => entry.supersedesId).filter((id): id is string => Boolean(id))
    );
    const live = group.filter((entry) => !supersededIds.has(entry.id));
    const distinctValues = Array.from(new Set(live.map((entry) => entry.value.trim())));
    if (distinctValues.length > 1) {
      const sample = live[0];
      conflicts.push({
        key: sample.key,
        scope: sample.scope,
        scopeId: sample.scopeId,
        entryIds: live.map((entry) => entry.id),
        values: distinctValues,
        reason: `Multiple active values exist for key "${sample.key}" in scope "${sample.scope}:${sample.scopeId}".`
      });
    }
  }

  return conflicts;
}

export function assembleContext(
  entries: MemoryEntry[],
  options: AssembleContextOptions
): AssembledContext {
  const allowedScopes = options.allowedScopes
    ? new Set(options.allowedScopes)
    : VALID_SCOPES;
  const includeRestricted = options.includeRestricted ?? false;

  let omittedExpiredOrDeleted = 0;
  let omittedByScope = 0;
  let omittedByBudget = 0;

  const eligible: MemoryEntry[] = [];
  for (const entry of entries) {
    if (!isMemoryFresh(entry, options.now)) {
      omittedExpiredOrDeleted += 1;
      continue;
    }
    if (!allowedScopes.has(entry.scope)) {
      omittedByScope += 1;
      continue;
    }
    const expectedScopeId = options.scopeIds?.[entry.scope];
    if (expectedScopeId !== undefined && entry.scopeId !== expectedScopeId) {
      omittedByScope += 1;
      continue;
    }
    if (entry.sensitivity === "restricted" && !includeRestricted) {
      omittedByScope += 1;
      continue;
    }
    eligible.push(entry);
  }

  const conflicts = detectMemoryConflicts(eligible, options.now);

  // Resolve cross-scope precedence: higher scope wins for same key, then newer createdAt, then higher confidence.
  const bestByKey = new Map<string, MemoryEntry>();
  const sorted = [...eligible].sort((a, b) => {
    const scopeDiff = SCOPE_PRECEDENCE[b.scope] - SCOPE_PRECEDENCE[a.scope];
    if (scopeDiff !== 0) return scopeDiff;
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return b.confidence - a.confidence;
  });

  for (const entry of sorted) {
    const normalizedKey = entry.key.trim().toLowerCase();
    if (!bestByKey.has(normalizedKey)) {
      bestByKey.set(normalizedKey, entry);
    }
  }

  const selected: MemoryEntry[] = [];
  let totalChars = 0;

  for (const entry of bestByKey.values()) {
    if (selected.length >= options.maxItems) {
      omittedByBudget += 1;
      continue;
    }
    const entryChars = entry.key.length + entry.value.length;
    if (totalChars + entryChars > options.maxChars) {
      omittedByBudget += 1;
      continue;
    }
    selected.push(entry);
    totalChars += entryChars;
  }

  return {
    entries: selected,
    conflicts,
    omittedExpiredOrDeleted,
    omittedByScope,
    omittedByBudget,
    totalChars
  };
}
