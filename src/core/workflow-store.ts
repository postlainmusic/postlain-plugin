import { buildWorkflow, type WorkflowInput, type WorkflowStep } from "./workflow";

export type WorkflowAction =
  | { type: "agent.register"; criterion: string; name: string; role: string; capabilities: string[] }
  | { type: "agent.set_status"; criterion: string; agentId: string; status: "registered" | "disabled" }
  | { type: "task.enqueue"; criterion: string; title: string; description: string; role: string; assignedAgentId?: string; dependencies: string[] }
  | { type: "task.cancel"; criterion: string; taskId: string }
  | { type: "github.api"; criterion: string; method: "GET" | "HEAD"; path: string; query?: Record<string, unknown> }
  | { type: "cloudflare.api"; criterion: string; method: "GET" | "HEAD"; path: string; query?: Record<string, unknown> }
  | { type: "github.repo_commit"; criterion: string; owner?: string; repo: string; branch: string; message: string; expectedHeadSha: string; idempotencyKey: string; files: Array<{ path: string; content: string; mode?: "100644" | "100755" }> };

export type WorkflowCreateInput = WorkflowInput & { actions?: WorkflowAction[] };
export type PersistedWorkflowInput = WorkflowInput & { actions: WorkflowAction[] };
export type WorkflowActionStatus = "queued" | "running" | "succeeded" | "failed";
export type WorkflowActionRecord = {
  id: string;
  ordinal: number;
  criterion: string;
  input: WorkflowAction;
  status: WorkflowActionStatus;
  attemptCount: number;
  result: unknown;
  leaseExpiresAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export function workflowActionRiskLevel(action: WorkflowAction): WorkflowInput["riskLevel"] {
  switch (action.type) {
    case "agent.register": return "low";
    case "task.enqueue": return "medium";
    case "agent.set_status":
    case "task.cancel": return "high";
    case "github.api":
    case "cloudflare.api": return "low";
    case "github.repo_commit": return "high";
  }
}

export function getWorkflowCompletionBlockers(input: {
  acceptanceCriteria: string[];
  actions: WorkflowActionRecord[];
  evidence: WorkflowEvidence[];
}): string[] {
  const blockers: string[] = [];
  const covered = new Set(input.evidence.map((item) => item.criterion));
  for (const criterion of input.acceptanceCriteria) {
    if (!covered.has(criterion)) blockers.push(`Missing evidence for: ${criterion}`);
  }
  for (const action of input.actions) {
    if (action.status !== "succeeded") {
      blockers.push(`Action ${action.id} has not succeeded (status: ${action.status}).`);
    }
    const receipt = input.evidence.find((item) =>
      item.method === "plugin_action_receipt" &&
      item.sourceReference === `workflow-action://${action.id}` &&
      item.criterion === action.criterion
    );
    if (!receipt) blockers.push(`Action ${action.id} is missing its matching Plugin execution receipt evidence.`);
  }
  return blockers;
}

export type PersistedWorkflowStatus =
  | "draft"
  | "awaiting_approval"
  | "approved"
  | "executing"
  | "verifying"
  | "completed"
  | "blocked"
  | "cancelled";

export type PersistedWorkflow = {
  id: string;
  objective: string;
  deliverable: string;
  status: PersistedWorkflowStatus;
  riskLevel: WorkflowInput["riskLevel"];
  currentStage: string;
  version: number;
  createdAt: number;
  updatedAt: number;
};

export type WorkflowEvent = {
  id: string;
  workflowId: string;
  version: number;
  fromStatus: PersistedWorkflowStatus | null;
  toStatus: PersistedWorkflowStatus;
  actorId: string;
  reason: string;
  evidenceReference: string | null;
  idempotencyKey: string;
  createdAt: number;
};

export type WorkflowEvidence = {
  id: string;
  workflowId: string;
  criterion: string;
  summary: string;
  sourceReference: string;
  method: "automated_test" | "manual_inspection" | "external_confirmation" | "plugin_action_receipt" | "other";
  independent: boolean;
  submittedBy: string;
  createdAt: number;
};

export type WorkflowApproval = {
  id: string;
  workflowId: string;
  workflowVersion: number;
  actionHash: string;
  requestedBy: string;
  approverId: string | null;
  decision: "pending" | "approved" | "rejected" | "expired" | "revoked";
  reason: string | null;
  createdAt: number;
  expiresAt: number;
  decidedAt: number | null;
};

export type WorkflowPlanSnapshot = {
  input: PersistedWorkflowInput;
  steps: WorkflowStep[];
};

export type WorkflowDetail = {
  workflow: PersistedWorkflow;
  plan: WorkflowPlanSnapshot;
  events: WorkflowEvent[];
  evidence: WorkflowEvidence[];
  approvals: WorkflowApproval[];
  actions: WorkflowActionRecord[];
  requiresHumanApproval: boolean;
};

type WorkflowRow = {
  id: string; objective: string; deliverable: string; status: PersistedWorkflowStatus;
  risk_level: WorkflowInput["riskLevel"]; current_stage: string; version: number;
  created_at: number; updated_at: number;
};
type EventRow = {
  id: string; workflow_id: string; version: number; from_status: PersistedWorkflowStatus | null;
  to_status: PersistedWorkflowStatus; actor_id: string; reason: string;
  evidence_reference: string | null; idempotency_key: string; request_hash: string | null;
  created_at: number;
};
type EvidenceRow = {
  id: string; workflow_id: string; criterion: string; summary: string;
  source_reference: string; method: WorkflowEvidence["method"]; independent: number;
  submitted_by: string; created_at: number; idempotency_key: string | null; request_hash: string | null;
};
type WorkflowActionRow = {
  id: string; owner_id: string; workflow_id: string; ordinal: number; action_type: WorkflowAction["type"];
  criterion: string; input_json: string; input_hash: string; status: WorkflowActionStatus;
  result_json: string | null; attempt_count: number; lease_expires_at: number | null;
  created_at: number; updated_at: number;
};
type ApprovalRow = {
  id: string; workflow_id: string; workflow_version: number; action_hash: string;
  requested_by: string; approver_id: string | null; decision: WorkflowApproval["decision"];
  reason: string | null; created_at: number; expires_at: number; decided_at: number | null;
};
type IdempotencyRow = { workflow_id: string; request_hash: string | null };

function cleanUnique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((part) => part.toString(16).padStart(2, "0")).join("");
}
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function mapWorkflow(row: WorkflowRow): PersistedWorkflow {
  return {
    id: row.id, objective: row.objective, deliverable: row.deliverable, status: row.status,
    riskLevel: row.risk_level, currentStage: row.current_stage, version: row.version,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}
function mapEvent(row: EventRow): WorkflowEvent {
  return {
    id: row.id, workflowId: row.workflow_id, version: row.version,
    fromStatus: row.from_status, toStatus: row.to_status, actorId: row.actor_id,
    reason: row.reason, evidenceReference: row.evidence_reference,
    idempotencyKey: row.idempotency_key, createdAt: row.created_at
  };
}
function mapEvidence(row: EvidenceRow): WorkflowEvidence {
  return {
    id: row.id, workflowId: row.workflow_id, criterion: row.criterion, summary: row.summary,
    sourceReference: row.source_reference, method: row.method, independent: row.independent === 1,
    submittedBy: row.submitted_by, createdAt: row.created_at
  };
}
function mapWorkflowAction(row: WorkflowActionRow): WorkflowActionRecord {
  return {
    id: row.id, ordinal: row.ordinal, criterion: row.criterion,
    input: JSON.parse(row.input_json) as WorkflowAction, status: row.status,
    attemptCount: row.attempt_count,
    result: row.result_json ? JSON.parse(row.result_json) as unknown : null,
    leaseExpiresAt: row.lease_expires_at, createdAt: row.created_at, updatedAt: row.updated_at
  };
}
function mapApproval(row: ApprovalRow): WorkflowApproval {
  return {
    id: row.id, workflowId: row.workflow_id, workflowVersion: row.workflow_version,
    actionHash: row.action_hash, requestedBy: row.requested_by, approverId: row.approver_id,
    decision: row.decision, reason: row.reason, createdAt: row.created_at,
    expiresAt: row.expires_at, decidedAt: row.decided_at
  };
}

export function workflowStageForStatus(status: PersistedWorkflowStatus): string {
  switch (status) {
    case "draft": return "input";
    case "awaiting_approval": return "human_approval";
    case "approved": return "execution";
    case "executing": return "execution";
    case "verifying": return "verification";
    case "completed": return "completion";
    case "blocked": return "recover";
    case "cancelled": return "cancelled";
  }
}

export function isAllowedWorkflowTransition(
  from: PersistedWorkflowStatus,
  to: PersistedWorkflowStatus,
  riskLevel: WorkflowInput["riskLevel"]
): boolean {
  const transitions: Record<PersistedWorkflowStatus, PersistedWorkflowStatus[]> = {
    draft: ["approved", "blocked", "cancelled"],
    awaiting_approval: ["blocked", "cancelled"],
    approved: ["executing", "blocked", "cancelled"],
    executing: ["verifying", "blocked", "cancelled"],
    verifying: ["completed", "blocked", "cancelled"],
    completed: [],
    blocked: ["draft", "cancelled"],
    cancelled: []
  };
  if (from === "draft" && to === "approved" && (riskLevel === "high" || riskLevel === "critical")) {
    return false;
  }
  return transitions[from].includes(to);
}

export class D1WorkflowStore {
  constructor(private readonly db: D1Database) {}

  private async findEvent(ownerId: string, idempotencyKey: string): Promise<IdempotencyRow | null> {
    return this.db.prepare(
      "SELECT e.workflow_id, e.request_hash FROM workflow_events e JOIN workflows w ON w.id = e.workflow_id WHERE w.owner_id = ? AND e.idempotency_key = ? LIMIT 1"
    ).bind(ownerId, idempotencyKey).first<IdempotencyRow>();
  }

  private async findEvidenceByKey(ownerId: string, idempotencyKey: string): Promise<EvidenceRow | null> {
    return this.db.prepare(
      "SELECT id, workflow_id, criterion, summary, source_reference, method, independent, submitted_by, created_at, idempotency_key, request_hash FROM evidence_records WHERE owner_id = ? AND idempotency_key = ? LIMIT 1"
    ).bind(ownerId, idempotencyKey).first<EvidenceRow>();
  }

  private async findWorkflow(ownerId: string, workflowId: string): Promise<WorkflowRow> {
    const row = await this.db.prepare(
      "SELECT id, objective, deliverable, status, risk_level, current_stage, version, created_at, updated_at FROM workflows WHERE owner_id = ? AND id = ? LIMIT 1"
    ).bind(ownerId, workflowId).first<WorkflowRow>();
    if (!row) throw new Error("Workflow was not found for this owner.");
    return row;
  }

  async create(
    ownerId: string,
    input: WorkflowCreateInput,
    idempotencyKey: string
  ): Promise<{ workflow: WorkflowDetail; created: boolean; approvalToken?: string }> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const key = idempotencyKey.trim();
    if (!key) throw new Error("Workflow idempotency key is required.");
    const cleanInput: PersistedWorkflowInput = {
      objective: input.objective.trim(),
      deliverable: input.deliverable.trim(),
      constraints: cleanUnique(input.constraints),
      acceptanceCriteria: cleanUnique(input.acceptanceCriteria),
      riskLevel: input.riskLevel,
      actions: (input.actions ?? []).map((action) => ({
        ...action,
        criterion: action.criterion.trim(),
        ...(action.type === "agent.register" ? { name: action.name.trim(), role: action.role.trim(), capabilities: cleanUnique(action.capabilities) } : {}),
        ...(action.type === "task.enqueue" ? { title: action.title.trim(), description: action.description.trim(), role: action.role.trim(), dependencies: cleanUnique(action.dependencies ?? []) } : {}),
        ...(action.type === "agent.set_status" ? { agentId: action.agentId.trim() } : {}),
        ...(action.type === "task.cancel" ? { taskId: action.taskId.trim() } : {}),
        ...((action.type === "github.api" || action.type === "cloudflare.api") ? { path: action.path.trim() } : {}),
        ...(action.type === "github.repo_commit" ? {
          owner: action.owner?.trim(),
          repo: action.repo.trim(),
          branch: action.branch.trim(),
          message: action.message.trim(),
          expectedHeadSha: action.expectedHeadSha.trim(),
          idempotencyKey: action.idempotencyKey.trim(),
          files: action.files.map((file) => ({ ...file, path: file.path.trim() }))
        } : {})
      })) as WorkflowAction[]
    };
    if (!cleanInput.objective || !cleanInput.deliverable || cleanInput.acceptanceCriteria.length === 0) {
      throw new Error("Workflow objective, deliverable, and at least one acceptance criterion are required.");
    }
    if (cleanInput.actions.length > 50) throw new Error("A workflow may contain at most 50 executable Plugin actions.");
    if (cleanInput.actions.length > 0) {
      const actionCriteria = cleanInput.actions.map((action) => action.criterion);
      if (actionCriteria.some((criterion) => !criterion) ||
          new Set(actionCriteria).size !== actionCriteria.length ||
          cleanInput.acceptanceCriteria.some((criterion) => !actionCriteria.includes(criterion)) ||
          actionCriteria.some((criterion) => !cleanInput.acceptanceCriteria.includes(criterion))) {
        throw new Error("Executable workflows require exactly one action for each acceptance criterion.");
      }
      const riskRank = { low: 0, medium: 1, high: 2, critical: 3 } as const;
      for (const action of cleanInput.actions) {
        if (riskRank[workflowActionRiskLevel(action)] > riskRank[cleanInput.riskLevel]) {
          throw new Error(`Workflow risk ${cleanInput.riskLevel} is too low for action ${action.type}.`);
        }
      }
    }
    const plan: WorkflowPlanSnapshot = { input: cleanInput, steps: buildWorkflow(cleanInput) };
    const planJson = JSON.stringify(plan);
    const requestHash = await sha256(JSON.stringify(cleanInput));
    const eventKey = `workflow:create:${ownerId}:${key}`;
    const existing = await this.findEvent(ownerId, eventKey);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new Error("Workflow idempotency key was already used for a different plan.");
      }
      const existingWorkflow = await this.get(ownerId, existing.workflow_id);
      if (existingWorkflow.requiresHumanApproval) {
        const approvalToken = randomToken();
        const approvalTokenHash = await sha256(approvalToken);
        const rotated = await this.db.prepare(
          "UPDATE approvals SET approval_token_hash = ?, browser_nonce_hash = NULL, browser_nonce_expires_at = NULL, expires_at = ? WHERE workflow_id = ? AND workflow_version = ? AND decision = 'pending'"
        ).bind(approvalTokenHash, Date.now() + 86_400_000, existing.workflow_id, existingWorkflow.workflow.version).run();
        if (Number(rotated.meta.changes ?? 0) > 0) {
          return { workflow: existingWorkflow, created: false, approvalToken };
        }
      }
      return { workflow: existingWorkflow, created: false };
    }

    const now = Date.now();
    const workflowId = crypto.randomUUID();
    const requiresHumanApproval = cleanInput.riskLevel === "high" || cleanInput.riskLevel === "critical";
    const status: PersistedWorkflowStatus = requiresHumanApproval ? "awaiting_approval" : "draft";
    const currentStage = workflowStageForStatus(status);
    const approvalToken = requiresHumanApproval ? randomToken() : undefined;
    const approvalTokenHash = approvalToken ? await sha256(approvalToken) : null;
    const statements = [
      this.db.prepare(
        "INSERT INTO workflows (id, owner_id, objective, deliverable, status, risk_level, current_stage, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)"
      ).bind(workflowId, ownerId, cleanInput.objective, cleanInput.deliverable, status, cleanInput.riskLevel, currentStage, now, now),
      this.db.prepare(
        "INSERT INTO workflow_versions (workflow_id, version, plan_json, created_by, created_at) VALUES (?, 1, ?, ?, ?)"
      ).bind(workflowId, planJson, ownerId, now),
      this.db.prepare(
        "INSERT INTO workflow_events (id, workflow_id, version, from_status, to_status, actor_id, reason, evidence_reference, idempotency_key, request_hash, created_at) VALUES (?, ?, 1, NULL, ?, ?, 'workflow_created', NULL, ?, ?, ?)"
      ).bind(crypto.randomUUID(), workflowId, status, ownerId, eventKey, requestHash, now)
    ];
    for (const [ordinal, action] of cleanInput.actions.entries()) {
      const actionId = crypto.randomUUID();
      const actionInputJson = JSON.stringify(action);
      const actionInputHash = await sha256(actionInputJson);
      statements.push(this.db.prepare(
        "INSERT INTO workflow_actions (id, owner_id, workflow_id, ordinal, action_type, criterion, input_json, input_hash, status, result_json, attempt_count, lease_token, lease_expires_at, idempotency_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', NULL, 0, NULL, NULL, ?, ?, ?)"
      ).bind(actionId, ownerId, workflowId, ordinal, action.type, action.criterion, actionInputJson, actionInputHash, `workflow:${workflowId}:${ordinal}:${action.type}`, now, now));
    }
    if (requiresHumanApproval) {
      statements.push(this.db.prepare(
        "INSERT INTO approvals (id, workflow_id, workflow_version, action_hash, requested_by, approver_id, decision, reason, created_at, expires_at, decided_at, approval_token_hash, browser_nonce_hash, browser_nonce_expires_at) VALUES (?, ?, 1, ?, 'postlain-plugin', NULL, 'pending', 'Human approval is required before execution.', ?, ?, NULL, ?, NULL, NULL)"
      ).bind(crypto.randomUUID(), workflowId, await sha256(planJson), now, now + 86_400_000, approvalTokenHash));
    }
    statements.push(this.db.prepare(
      "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) VALUES (?, ?, 'workflow.create', 'workflow', ?, ?, 'success', ?)"
    ).bind(crypto.randomUUID(), ownerId, workflowId, requestHash, now));

    try {
      await this.db.batch(statements);
      return { workflow: await this.get(ownerId, workflowId), created: true, ...(approvalToken ? { approvalToken } : {}) };
    } catch (error) {
      const raced = await this.findEvent(ownerId, eventKey);
      if (raced) {
        if (raced.request_hash !== requestHash) {
          throw new Error("Workflow idempotency key was already used for a different plan.");
        }
        const racedWorkflow = await this.get(ownerId, raced.workflow_id);
        if (racedWorkflow.requiresHumanApproval) {
          const approvalToken = randomToken();
          const approvalTokenHash = await sha256(approvalToken);
          const rotated = await this.db.prepare(
            "UPDATE approvals SET approval_token_hash = ?, browser_nonce_hash = NULL, browser_nonce_expires_at = NULL, expires_at = ? WHERE workflow_id = ? AND workflow_version = ? AND decision = 'pending'"
          ).bind(approvalTokenHash, Date.now() + 86_400_000, raced.workflow_id, racedWorkflow.workflow.version).run();
          if (Number(rotated.meta.changes ?? 0) > 0) {
            return { workflow: racedWorkflow, created: false, approvalToken };
          }
        }
        return { workflow: racedWorkflow, created: false };
      }
      throw error;
    }
  }

  async get(ownerId: string, workflowId: string): Promise<WorkflowDetail> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const row = await this.findWorkflow(ownerId, workflowId);
    const [version, eventRows, evidenceRows, approvalRows, actionRows] = await Promise.all([
      this.db.prepare(
        "SELECT plan_json FROM workflow_versions WHERE workflow_id = ? AND version = ? LIMIT 1"
      ).bind(workflowId, row.version).first<{ plan_json: string }>(),
      this.db.prepare(
        "SELECT id, workflow_id, version, from_status, to_status, actor_id, reason, evidence_reference, idempotency_key, request_hash, created_at FROM workflow_events WHERE workflow_id = ? ORDER BY created_at ASC LIMIT 500"
      ).bind(workflowId).all<EventRow>(),
      this.db.prepare(
        "SELECT id, workflow_id, criterion, summary, source_reference, method, independent, submitted_by, created_at, idempotency_key, request_hash FROM evidence_records WHERE owner_id = ? AND workflow_id = ? ORDER BY created_at ASC LIMIT 500"
      ).bind(ownerId, workflowId).all<EvidenceRow>(),
      this.db.prepare(
        "SELECT id, workflow_id, workflow_version, action_hash, requested_by, approver_id, decision, reason, created_at, expires_at, decided_at FROM approvals WHERE workflow_id = ? ORDER BY created_at ASC LIMIT 50"
      ).bind(workflowId).all<ApprovalRow>(),
      this.db.prepare(
        "SELECT id, owner_id, workflow_id, ordinal, action_type, criterion, input_json, input_hash, status, result_json, attempt_count, lease_expires_at, created_at, updated_at FROM workflow_actions WHERE owner_id = ? AND workflow_id = ? ORDER BY ordinal ASC LIMIT 50"
      ).bind(ownerId, workflowId).all<WorkflowActionRow>()
    ]);
    if (!version) throw new Error("Workflow plan version was not found.");
    const plan = JSON.parse(version.plan_json) as WorkflowPlanSnapshot;
    return {
      workflow: mapWorkflow(row),
      plan,
      events: (eventRows.results ?? []).map(mapEvent),
      evidence: (evidenceRows.results ?? []).map(mapEvidence),
      approvals: (approvalRows.results ?? []).map(mapApproval),
      actions: (actionRows.results ?? []).map(mapWorkflowAction),
      requiresHumanApproval: row.status === "awaiting_approval" && (row.risk_level === "high" || row.risk_level === "critical")
    };
  }

  async list(ownerId: string, limit = 50): Promise<PersistedWorkflow[]> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const boundedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const result = await this.db.prepare(
      "SELECT id, objective, deliverable, status, risk_level, current_stage, version, created_at, updated_at FROM workflows WHERE owner_id = ? ORDER BY updated_at DESC LIMIT ?"
    ).bind(ownerId, boundedLimit).all<WorkflowRow>();
    return (result.results ?? []).map(mapWorkflow);
  }

  async transition(
    ownerId: string,
    input: {
      workflowId: string;
      expectedVersion: number;
      targetStatus: PersistedWorkflowStatus;
      reason: string;
      evidenceReference?: string;
      idempotencyKey: string;
    }
  ): Promise<{ workflow: WorkflowDetail; changed: boolean }> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const reason = input.reason.trim();
    const key = input.idempotencyKey.trim();
    if (!reason || !key) throw new Error("Transition reason and idempotency key are required.");
    const eventKey = `workflow:transition:${ownerId}:${input.workflowId}:${key}`;
    const requestHash = await sha256(JSON.stringify({
      workflowId: input.workflowId, expectedVersion: input.expectedVersion,
      targetStatus: input.targetStatus, reason, evidenceReference: input.evidenceReference ?? null
    }));
    const existing = await this.findEvent(ownerId, eventKey);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new Error("Workflow transition idempotency key was reused with different parameters.");
      }
      return { workflow: await this.get(ownerId, existing.workflow_id), changed: false };
    }

    const current = await this.findWorkflow(ownerId, input.workflowId);
    if (current.version !== input.expectedVersion) throw new Error("Workflow version conflict; reload before transitioning.");
    if (!isAllowedWorkflowTransition(current.status, input.targetStatus, current.risk_level)) {
      throw new Error(`Workflow transition ${current.status} -> ${input.targetStatus} is not allowed.`);
    }
    if (input.targetStatus === "verifying" && !input.evidenceReference?.trim()) {
      throw new Error("An execution receipt reference is required before entering verification.");
    }
    if (input.targetStatus === "completed") {
      const detail = await this.get(ownerId, input.workflowId);
      const blockers = getWorkflowCompletionBlockers({
        acceptanceCriteria: detail.plan.input.acceptanceCriteria,
        actions: detail.actions,
        evidence: detail.evidence
      });
      if (blockers.length > 0) {
        throw new Error(`Cannot complete workflow; ${blockers.join(" ")}`);
      }
    }

    const now = Date.now();
    const stage = workflowStageForStatus(input.targetStatus);
    const statements = [
      this.db.prepare(
        "UPDATE workflows SET status = ?, current_stage = ?, updated_at = ? WHERE owner_id = ? AND id = ? AND version = ? AND status = ?"
      ).bind(input.targetStatus, stage, now, ownerId, input.workflowId, input.expectedVersion, current.status),
      this.db.prepare(
        "INSERT INTO workflow_events (id, workflow_id, version, from_status, to_status, actor_id, reason, evidence_reference, idempotency_key, request_hash, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0"
      ).bind(crypto.randomUUID(), input.workflowId, current.version, current.status, input.targetStatus, ownerId, reason, input.evidenceReference ?? null, eventKey, requestHash, now),
      this.db.prepare(
        "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) SELECT ?, ?, 'workflow.transition', 'workflow', ?, ?, 'success', ? WHERE changes() > 0"
      ).bind(crypto.randomUUID(), ownerId, input.workflowId, requestHash, now)
    ];
    if (current.status === "awaiting_approval" && (input.targetStatus === "blocked" || input.targetStatus === "cancelled")) {
      statements.push(this.db.prepare(
        "UPDATE approvals SET decision = 'revoked', reason = ?, decided_at = ? WHERE workflow_id = ? AND workflow_version = ? AND decision = 'pending'"
      ).bind(reason, now, input.workflowId, current.version));
    }
    const results = await this.db.batch(statements);
    const changed = Number(results[0]?.meta?.changes ?? 0) > 0;
    if (!changed) {
      const raced = await this.findEvent(ownerId, eventKey);
      if (raced && raced.request_hash === requestHash) {
        return { workflow: await this.get(ownerId, raced.workflow_id), changed: false };
      }
      throw new Error("Workflow state changed concurrently; reload before retrying.");
    }
    return { workflow: await this.get(ownerId, input.workflowId), changed: true };
  }

  async addEvidence(
    ownerId: string,
    input: {
      workflowId: string;
      criterion: string;
      summary: string;
      sourceReference: string;
      method: WorkflowEvidence["method"];
      independent: boolean;
      idempotencyKey: string;
    }
  ): Promise<{ evidence: WorkflowEvidence; created: boolean }> {
    if (!ownerId.trim()) throw new Error("Authenticated owner is required.");
    const criterion = input.criterion.trim();
    const summary = input.summary.trim();
    const sourceReference = input.sourceReference.trim();
    const key = input.idempotencyKey.trim();
    if (!criterion || !summary || !sourceReference || !key) {
      throw new Error("Evidence criterion, summary, source reference, and idempotency key are required.");
    }
    const eventKey = `workflow:evidence:${ownerId}:${input.workflowId}:${key}`;
    const requestHash = await sha256(JSON.stringify({
      workflowId: input.workflowId, criterion, summary, sourceReference,
      method: input.method, independent: input.independent
    }));
    const existing = await this.findEvidenceByKey(ownerId, eventKey);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new Error("Evidence idempotency key was reused with different parameters.");
      }
      return { evidence: mapEvidence(existing), created: false };
    }
    const detail = await this.get(ownerId, input.workflowId);
    if (detail.workflow.status !== "verifying") {
      throw new Error("Evidence can only be attached while the workflow is verifying.");
    }
    if (!detail.plan.input.acceptanceCriteria.includes(criterion)) {
      throw new Error("Evidence criterion does not match a workflow acceptance criterion.");
    }
    const now = Date.now();
    const evidenceId = crypto.randomUUID();
    try {
      await this.db.batch([
        this.db.prepare(
          "INSERT INTO evidence_records (id, owner_id, workflow_id, criterion, summary, source_reference, method, independent, submitted_by, created_at, idempotency_key, request_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(evidenceId, ownerId, input.workflowId, criterion, summary, sourceReference, input.method, input.independent ? 1 : 0, ownerId, now, eventKey, requestHash),
        this.db.prepare(
          "INSERT INTO workflow_events (id, workflow_id, version, from_status, to_status, actor_id, reason, evidence_reference, idempotency_key, request_hash, created_at) VALUES (?, ?, ?, 'verifying', 'verifying', ?, ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), input.workflowId, detail.workflow.version, ownerId, `evidence_added:${criterion}`, sourceReference, eventKey, requestHash, now),
        this.db.prepare(
          "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) VALUES (?, ?, 'workflow.evidence_add', 'workflow', ?, ?, 'success', ?)"
        ).bind(crypto.randomUUID(), ownerId, input.workflowId, requestHash, now)
      ]);
      const created = await this.findEvidenceByKey(ownerId, eventKey);
      if (!created) throw new Error("Evidence record was not persisted.");
      return { evidence: mapEvidence(created), created: true };
    } catch (error) {
      const raced = await this.findEvidenceByKey(ownerId, eventKey);
      if (raced) {
        if (raced.request_hash !== requestHash) {
          throw new Error("Evidence idempotency key was reused with different parameters.");
        }
        return { evidence: mapEvidence(raced), created: false };
      }
      throw error;
    }
  }
}
