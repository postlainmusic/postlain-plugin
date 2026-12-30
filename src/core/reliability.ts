export type CircuitBreakerState = "closed" | "open" | "half_open";

export type CircuitBreakerInput = {
  consecutiveFailures: number;
  failureThreshold: number;
  lastFailureAtMs: number;
  nowMs: number;
  cooldownMs: number;
};

export type CircuitBreakerEvaluation = {
  state: CircuitBreakerState;
  allowRequest: boolean;
  retryAfterMs: number;
};

export type RecoveryStep = {
  order: number;
  action: "retry" | "rollback" | "fallback" | "escalate";
  description: string;
  requiresApproval: boolean;
};

export type RecoveryPlan = {
  failureClass: "transient" | "configuration" | "authorization" | "corruption" | "unknown";
  steps: RecoveryStep[];
};

export function computeBackoffMs(
  attempt: number,
  baseDelayMs = 250,
  maxDelayMs = 10_000
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const raw = baseDelayMs * 2 ** safeAttempt;
  return Math.min(maxDelayMs, Math.max(0, Math.round(raw)));
}

export function evaluateCircuitBreaker(
  input: CircuitBreakerInput
): CircuitBreakerEvaluation {
  if (input.consecutiveFailures < input.failureThreshold) {
    return {
      state: "closed",
      allowRequest: true,
      retryAfterMs: 0
    };
  }

  const elapsed = Math.max(0, input.nowMs - input.lastFailureAtMs);
  if (elapsed >= input.cooldownMs) {
    return {
      state: "half_open",
      allowRequest: true,
      retryAfterMs: 0
    };
  }

  return {
    state: "open",
    allowRequest: false,
    retryAfterMs: input.cooldownMs - elapsed
  };
}

export function buildRecoveryPlan(
  failureClass: RecoveryPlan["failureClass"]
): RecoveryPlan {
  switch (failureClass) {
    case "transient":
      return {
        failureClass,
        steps: [
          {
            order: 1,
            action: "retry",
            description: "Retry operation with bounded exponential backoff.",
            requiresApproval: false
          },
          {
            order: 2,
            action: "fallback",
            description: "Return cached or degraded read-only response if retries exhaust.",
            requiresApproval: false
          }
        ]
      };
    case "configuration":
      return {
        failureClass,
        steps: [
          {
            order: 1,
            action: "rollback",
            description: "Revert to last known good configuration.",
            requiresApproval: true
          },
          {
            order: 2,
            action: "escalate",
            description: "Report missing or invalid configuration to human owner.",
            requiresApproval: false
          }
        ]
      };
    case "authorization":
      return {
        failureClass,
        steps: [
          {
            order: 1,
            action: "escalate",
            description: "Fail closed and request explicit human re-authorization.",
            requiresApproval: false
          }
        ]
      };
    case "corruption":
      return {
        failureClass,
        steps: [
          {
            order: 1,
            action: "rollback",
            description: "Halt writes and restore from verified backup snapshot.",
            requiresApproval: true
          },
          {
            order: 2,
            action: "escalate",
            description: "Trigger incident review before resuming mutations.",
            requiresApproval: false
          }
        ]
      };
    default:
      return {
        failureClass: "unknown",
        steps: [
          {
            order: 1,
            action: "escalate",
            description: "Preserve diagnostics and escalate to human owner for triage.",
            requiresApproval: false
          }
        ]
      };
  }
}
