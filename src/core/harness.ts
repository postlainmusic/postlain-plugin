export type RiskLevel = "low" | "medium" | "high" | "critical";

export type HarnessReviewInput = {
  objective: string;
  scope: string[];
  exclusions: string[];
  acceptanceCriteria: string[];
  riskLevel: RiskLevel;
  requestedActions: string[];
  rollbackPlan?: string;
};

export type HarnessReview = {
  decision: "ready_for_draft" | "needs_clarification" | "human_approval_required";
  blockers: string[];
  warnings: string[];
  requiredGates: string[];
  nextStep: string;
};

const HUMAN_GATED_ACTIONS = new Set([
  "production_deploy",
  "destructive_change",
  "external_write",
  "credential_access",
  "financial_action",
  "permission_change",
  "data_export"
]);

export function reviewHarness(input: HarnessReviewInput): HarnessReview {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const requiredGates: string[] = [];

  if (!input.objective.trim()) blockers.push("A clear objective is required.");
  if (input.scope.length === 0 || input.scope.every((item) => !item.trim())) {
    blockers.push("At least one non-empty in-scope item is required.");
  }
  if (input.acceptanceCriteria.length === 0 || input.acceptanceCriteria.every((item) => !item.trim())) {
    blockers.push("At least one testable acceptance criterion is required.");
  }

  if (input.exclusions.length === 0) {
    warnings.push("No explicit exclusions were supplied. Confirm what must remain untouched.");
  }

  const gatedActions = input.requestedActions.filter((action) =>
    HUMAN_GATED_ACTIONS.has(action)
  );

  if (gatedActions.length > 0) {
    requiredGates.push("human_approval");
    warnings.push(
      `Human approval is required before these actions: ${gatedActions.join(", ")}.`
    );
  }

  if (input.riskLevel === "high" || input.riskLevel === "critical") {
    requiredGates.push("human_approval", "independent_review", "verification_evidence");
  }

  if (
    input.requestedActions.includes("destructive_change") &&
    !input.rollbackPlan?.trim()
  ) {
    blockers.push("A recovery or rollback plan is required for destructive changes.");
  }

  if (input.riskLevel === "critical") {
    requiredGates.push("owner_review");
  }

  const hasHumanGate =
    requiredGates.includes("human_approval") || requiredGates.includes("owner_review");

  const decision: HarnessReview["decision"] =
    blockers.length > 0
      ? "needs_clarification"
      : hasHumanGate
        ? "human_approval_required"
        : "ready_for_draft";

  const nextStep =
    decision === "needs_clarification"
      ? "Resolve every blocker before drafting or execution."
      : decision === "human_approval_required"
        ? "Prepare a bounded draft and obtain the required human approval before execution."
        : "Proceed to a draft. This decision does not authorize external execution.";

  return {
    decision,
    blockers,
    warnings: [...new Set(warnings)],
    requiredGates: [...new Set(requiredGates)],
    nextStep
  };
}
