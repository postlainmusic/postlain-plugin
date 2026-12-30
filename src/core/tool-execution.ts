export type ToolActionMode = "read" | "write" | "destructive" | "external_api";

export type ToolApprovalBinding = {
  approved: boolean;
  approver: string;
  parameterHash: string;
};

export type ToolExecutionRequest = {
  toolName: string;
  mode: ToolActionMode;
  parameterHash: string;
  actor: string;
  idempotencyKey?: string;
  timeoutMs: number;
  maxRetries: number;
  approval?: ToolApprovalBinding;
  allowSelfApproval?: boolean;
};

export type ToolExecutionDecision = {
  allowed: boolean;
  decision: "allow" | "deny" | "require_approval";
  reasons: string[];
  boundedTimeoutMs: number;
  boundedMaxRetries: number;
};

const MAX_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 100;
const MAX_RETRIES = 3;

export function evaluateToolExecutionPolicy(
  request: ToolExecutionRequest
): ToolExecutionDecision {
  const reasons: string[] = [];
  const boundedTimeoutMs = Math.max(
    MIN_TIMEOUT_MS,
    Math.min(MAX_TIMEOUT_MS, Math.floor(request.timeoutMs || 0))
  );
  const boundedMaxRetries = Math.max(
    0,
    Math.min(MAX_RETRIES, Math.floor(request.maxRetries || 0))
  );

  if (!request.toolName.trim()) {
    return {
      allowed: false,
      decision: "deny",
      reasons: ["Tool name is required."],
      boundedTimeoutMs,
      boundedMaxRetries
    };
  }

  if (!request.parameterHash.trim()) {
    return {
      allowed: false,
      decision: "deny",
      reasons: ["Parameter hash is required to bind policy decisions."],
      boundedTimeoutMs,
      boundedMaxRetries
    };
  }

  if (request.mode === "read") {
    return {
      allowed: true,
      decision: "allow",
      reasons: ["Read-only tool invocation allowed by default policy."],
      boundedTimeoutMs,
      boundedMaxRetries
    };
  }

  if (request.mode === "write" || request.mode === "destructive") {
    if (!request.idempotencyKey?.trim()) {
      reasons.push(`Idempotency key is required for ${request.mode} tool invocations.`);
    }
  }

  if (!request.approval || !request.approval.approved) {
    reasons.push(`Explicit human approval is required for ${request.mode} tool "${request.toolName}".`);
    return {
      allowed: false,
      decision: "require_approval",
      reasons,
      boundedTimeoutMs,
      boundedMaxRetries
    };
  }

  if (
    !request.allowSelfApproval &&
    request.approval.approver.trim() === request.actor.trim()
  ) {
    reasons.push("Self-approval is not allowed for gated tool invocations.");
  }

  if (request.approval.parameterHash !== request.parameterHash) {
    reasons.push("Approval parameter hash does not match the requested invocation parameters.");
  }

  if (reasons.length > 0) {
    return {
      allowed: false,
      decision: "deny",
      reasons,
      boundedTimeoutMs,
      boundedMaxRetries
    };
  }

  return {
    allowed: true,
    decision: "allow",
    reasons: [`Approved ${request.mode} invocation with matching parameter binding.`],
    boundedTimeoutMs,
    boundedMaxRetries
  };
}
