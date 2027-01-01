import { D1AgentTaskStore } from "./agent-task-store";
import { callGitHub, callCloudflare, repoCommitBatch, type PlatformEnv } from "./platform-admin";
import {
  D1WorkflowStore,
  type WorkflowAction,
  type WorkflowActionRecord,
  type WorkflowDetail
} from "./workflow-store";

type ActionRow = {
  id: string; owner_id: string; workflow_id: string; ordinal: number;
  action_type: WorkflowAction["type"]; criterion: string; input_json: string;
  input_hash: string; status: "queued" | "running" | "succeeded" | "failed";
  result_json: string | null; attempt_count: number; lease_token: string | null;
  lease_expires_at: number | null; idempotency_key: string; created_at: number; updated_at: number;
};
type ActionReceipt = {
  actionId: string;
  type: WorkflowAction["type"];
  status: "succeeded";
  result: unknown;
};
export type WorkflowExecutionResult = {
  workflow: WorkflowDetail;
  pluginActionsExecuted: boolean;
  externalActionExecuted: boolean;
  receipts: ActionReceipt[];
  failedAction?: { actionId: string; type: WorkflowAction["type"]; error: string };
};

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((part) => part.toString(16).padStart(2, "0")).join("");
}
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function safeError(error: unknown): string {
  const value = error instanceof Error ? error.message : String(error);
  return value.replace(/(token|secret|authorization|password)\s*[:=]\s*\S+/gi, "$1=[redacted]").slice(0, 1000);
}


export const WORKFLOW_ACTION_MAX_ATTEMPTS = 3;
export const WORKFLOW_ACTION_FAILURE_UPDATE_SQL = "UPDATE workflow_actions SET status = 'failed', result_json = ?, lease_token = NULL, lease_expires_at = NULL, updated_at = ? WHERE owner_id = ? AND workflow_id = ? AND id = ? AND status = 'running' AND lease_token = ? AND lease_expires_at > ?";
export const WORKFLOW_ACTION_LEASE_MS = 60_000;

export type WorkflowActionClaimDecision = "already_succeeded" | "attempts_exhausted" | "lease_active" | "claimable";

/** Pure preflight for the atomic D1 lease claim. D1's conditional UPDATE remains authoritative. */
export function classifyWorkflowActionClaim(input: {
  status: ActionRow["status"];
  attemptCount: number;
  leaseExpiresAt: number | null;
}, now: number): WorkflowActionClaimDecision {
  if (input.status === "succeeded") return "already_succeeded";
  if (input.attemptCount >= WORKFLOW_ACTION_MAX_ATTEMPTS) return "attempts_exhausted";
  if (input.status === "running" && input.leaseExpiresAt !== null && input.leaseExpiresAt > now) {
    return "lease_active";
  }
  return "claimable";
}

export class D1WorkflowExecutor {
  constructor(
    private readonly db: D1Database,
    private readonly workflows: D1WorkflowStore,
    private readonly agents: D1AgentTaskStore,
    private readonly platformEnv: PlatformEnv
  ) {}

  private async readAction(ownerId: string, workflowId: string, actionId: string): Promise<ActionRow> {
    const row = await this.db.prepare(
      "SELECT id, owner_id, workflow_id, ordinal, action_type, criterion, input_json, input_hash, status, result_json, attempt_count, lease_token, lease_expires_at, idempotency_key, created_at, updated_at FROM workflow_actions WHERE owner_id = ? AND workflow_id = ? AND id = ? LIMIT 1"
    ).bind(ownerId, workflowId, actionId).first<ActionRow>();
    if (!row) throw new Error("Workflow action was not found for this owner.");
    return row;
  }

  private async perform(ownerId: string, workflowId: string, actionId: string, action: WorkflowAction): Promise<unknown> {
    switch (action.type) {
      case "agent.register": {
        const result = await this.agents.registerAgent(ownerId, {
          id: actionId, name: action.name, role: action.role, capabilities: action.capabilities
        });
        return { agent: result.agent, created: result.created };
      }
      case "agent.set_status": {
        const result = await this.agents.setAgentStatus(ownerId, action.agentId, action.status);
        return { agent: result.agent, changed: result.changed };
      }
      case "task.enqueue": {
        const result = await this.agents.enqueueTask(ownerId, {
          id: actionId,
          title: action.title,
          description: action.description,
          role: action.role,
          assignedAgentId: action.assignedAgentId,
          dependencies: action.dependencies,
          idempotencyKey: `workflow-action:${workflowId}:${actionId}`
        });
        return { task: result.task, created: result.created };
      }
      case "task.cancel": {
        const result = await this.agents.cancelTask(ownerId, action.taskId);
        return { task: result.task, changed: result.changed };
      }
      case "github.api":
        return callGitHub(this.platformEnv, { method: action.method, path: action.path, query: action.query });
      case "cloudflare.api":
        return callCloudflare(this.platformEnv, { method: action.method, path: action.path, query: action.query });
      case "github.repo_commit":
        return repoCommitBatch(this.platformEnv, {
          owner: action.owner,
          repo: action.repo,
          branch: action.branch,
          message: action.message,
          expected_head_sha: action.expectedHeadSha,
          idempotency_key: action.idempotencyKey,
          files: action.files
        });
    }
  }

  private async executeOne(
    ownerId: string,
    workflowId: string,
    action: WorkflowActionRecord
  ): Promise<{ receipt?: ActionReceipt; error?: string }> {
    const current = await this.readAction(ownerId, workflowId, action.id);
    if (current.status === "succeeded" && current.result_json) {
      return {
        receipt: {
          actionId: current.id, type: current.action_type, status: "succeeded",
          result: JSON.parse(current.result_json) as unknown
        }
      };
    }
    const now = Date.now();
    const decision = classifyWorkflowActionClaim({
      status: current.status,
      attemptCount: current.attempt_count,
      leaseExpiresAt: current.lease_expires_at
    }, now);
    if (decision === "attempts_exhausted") {
      return { error: "Action exhausted its three execution attempts." };
    }
    if (decision === "lease_active") {
      return { error: "Action is already leased by another execution." };
    }
    const leaseToken = randomToken();
    const claim = await this.db.prepare(
      "UPDATE workflow_actions SET status = 'running', lease_token = ?, lease_expires_at = ?, attempt_count = attempt_count + 1, updated_at = ? WHERE owner_id = ? AND workflow_id = ? AND id = ? AND attempt_count < ? AND (status IN ('queued', 'failed') OR (status = 'running' AND lease_expires_at <= ?))"
    ).bind(leaseToken, now + WORKFLOW_ACTION_LEASE_MS, now, ownerId, workflowId, action.id, WORKFLOW_ACTION_MAX_ATTEMPTS, now).run();
    if (Number(claim.meta.changes ?? 0) === 0) {
      const latest = await this.readAction(ownerId, workflowId, action.id);
      if (latest.status === "succeeded" && latest.result_json) {
        return {
          receipt: {
            actionId: latest.id, type: latest.action_type, status: "succeeded",
            result: JSON.parse(latest.result_json) as unknown
          }
        };
      }
      return {
        error: latest.status === "running"
          ? "Action is already leased by another execution."
          : "Action could not be claimed; retry or inspect its attempt limit."
      };
    }

    const input = JSON.parse(current.input_json) as WorkflowAction;
    try {
      const result = await this.perform(ownerId, workflowId, action.id, input);
      const resultJson = JSON.stringify(result);
      const resultHash = await sha256(resultJson);
      const committedAt = Date.now();
      const completed = await this.db.batch([
        this.db.prepare(
          "UPDATE workflow_actions SET status = 'succeeded', result_json = ?, lease_token = NULL, lease_expires_at = NULL, updated_at = ? WHERE owner_id = ? AND workflow_id = ? AND id = ? AND status = 'running' AND lease_token = ? AND lease_expires_at > ?"
        ).bind(resultJson, committedAt, ownerId, workflowId, action.id, leaseToken, committedAt),
        this.db.prepare(
          "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) SELECT ?, ?, 'workflow.action.succeeded', 'workflow_action', ?, ?, 'success', ? WHERE changes() > 0"
        ).bind(crypto.randomUUID(), ownerId, action.id, resultHash, committedAt)
      ]);
      if (Number(completed[0]?.meta?.changes ?? 0) === 0) {
        return { error: "Action lease was lost before its receipt could be committed." };
      }
      return { receipt: { actionId: action.id, type: input.type, status: "succeeded", result } };
    } catch (error) {
      const message = safeError(error);
      const errorJson = JSON.stringify({ error: message });
      const errorHash = await sha256(errorJson);
      const failedAt = Date.now();
      await this.db.batch([
        this.db.prepare(
          WORKFLOW_ACTION_FAILURE_UPDATE_SQL
        ).bind(errorJson, failedAt, ownerId, workflowId, action.id, leaseToken, failedAt),
        this.db.prepare(
          "INSERT INTO audit_events (id, actor_id, action, resource_type, resource_id, input_hash, outcome, created_at) SELECT ?, ?, 'workflow.action.failed', 'workflow_action', ?, ?, 'failure', ? WHERE changes() > 0"
        ).bind(crypto.randomUUID(), ownerId, action.id, errorHash, failedAt)
      ]);
      return { error: message };
    }
  }

  private async attachActionEvidence(ownerId: string, workflowId: string, detail: WorkflowDetail): Promise<void> {
    for (const action of detail.actions) {
      if (action.status !== "succeeded") continue;
      await this.workflows.addEvidence(ownerId, {
        workflowId,
        criterion: action.criterion,
        summary: `Plugin-native action ${action.input.type} succeeded; a durable execution receipt is stored.`,
        sourceReference: `workflow-action://${action.id}`,
        method: "plugin_action_receipt",
        independent: false,
        idempotencyKey: `plugin-action-evidence:${action.id}`
      });
    }
  }

  async execute(ownerId: string, workflowId: string): Promise<WorkflowExecutionResult> {
    let detail = await this.workflows.get(ownerId, workflowId);
    if (detail.actions.length === 0) throw new Error("Workflow has no Plugin-native actions to execute.");
    if (detail.workflow.status === "completed") {
      return {
        workflow: detail, pluginActionsExecuted: detail.actions.some((item) => item.status === "succeeded" && (item.input.type.startsWith("agent.") || item.input.type.startsWith("task."))), externalActionExecuted: detail.actions.some((item) => item.status === "succeeded" && (item.input.type.startsWith("github.") || item.input.type.startsWith("cloudflare."))),
        receipts: detail.actions.filter((action) => action.status === "succeeded").map((action) => ({
          actionId: action.id, type: action.input.type, status: "succeeded" as const, result: action.result
        }))
      };
    }
    if (detail.workflow.riskLevel === "high" || detail.workflow.riskLevel === "critical") {
      const approved = detail.approvals.some((approval) =>
        approval.workflowVersion === detail.workflow.version && approval.decision === "approved"
      );
      if (!approved) throw new Error("High/critical workflow requires an approved one-time human approval link.");
    }
    if (detail.workflow.status === "approved") {
      detail = (await this.workflows.transition(ownerId, {
        workflowId,
        expectedVersion: detail.workflow.version,
        targetStatus: "executing",
        reason: "Approved Plugin-native workflow execution started.",
        idempotencyKey: "plugin-execution-start-v1"
      })).workflow;
    } else if (detail.workflow.status !== "executing" && detail.workflow.status !== "verifying") {
      throw new Error(`Workflow must be approved before execution; current status is ${detail.workflow.status}.`);
    }

    if (detail.workflow.status === "executing") {
      for (const action of detail.actions) {
        const outcome = await this.executeOne(ownerId, workflowId, action);
        if (outcome.error) {
          const latest = await this.workflows.get(ownerId, workflowId);
          return {
            workflow: latest,
            pluginActionsExecuted: latest.actions.some((item) => item.status === "succeeded" && (item.input.type.startsWith("agent.") || item.input.type.startsWith("task."))),
            externalActionExecuted: latest.actions.some((item) => item.status === "succeeded" && (item.input.type.startsWith("github.") || item.input.type.startsWith("cloudflare."))),
            receipts: latest.actions.filter((item) => item.status === "succeeded").map((item) => ({
              actionId: item.id, type: item.input.type, status: "succeeded" as const, result: item.result
            })),
            failedAction: { actionId: action.id, type: action.input.type, error: outcome.error }
          };
        }
      }
      detail = (await this.workflows.transition(ownerId, {
        workflowId,
        expectedVersion: detail.workflow.version,
        targetStatus: "verifying",
        reason: "All Plugin-native actions completed and receipts are ready for verification.",
        evidenceReference: `workflow-execution://${workflowId}`,
        idempotencyKey: "plugin-execution-finished-v1"
      })).workflow;
    }

    await this.attachActionEvidence(ownerId, workflowId, detail);
    detail = await this.workflows.get(ownerId, workflowId);
    return {
      workflow: detail,
      pluginActionsExecuted: detail.actions.some((item) => item.status === "succeeded" && (item.input.type.startsWith("agent.") || item.input.type.startsWith("task."))),
      externalActionExecuted: detail.actions.some((item) => item.status === "succeeded" && (item.input.type.startsWith("github.") || item.input.type.startsWith("cloudflare."))),
      receipts: detail.actions.filter((action) => action.status === "succeeded").map((action) => ({
        actionId: action.id, type: action.input.type, status: "succeeded" as const, result: action.result
      }))
    };
  }
}
