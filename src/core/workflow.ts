export type WorkflowInput = {
  objective: string;
  deliverable: string;
  constraints: string[];
  acceptanceCriteria: string[];
  riskLevel: "low" | "medium" | "high" | "critical";
};

export type WorkflowStep = {
  order: number;
  stage: string;
  purpose: string;
  exitCondition: string;
  humanGate: boolean;
};

export function buildWorkflow(input: WorkflowInput): WorkflowStep[] {
  const highRisk = input.riskLevel === "high" || input.riskLevel === "critical";

  return [
    {
      order: 1,
      stage: "input",
      purpose: "Confirm the objective, deliverable, constraints, scope, and exclusions.",
      exitCondition: "The requested outcome and boundaries are explicit.",
      humanGate: false
    },
    {
      order: 2,
      stage: "plan",
      purpose: "Decompose the objective, identify dependencies, risks, tools, and verification methods.",
      exitCondition: "A bounded plan maps work to the requested deliverable.",
      humanGate: false
    },
    {
      order: 3,
      stage: "draft",
      purpose: "Prepare the proposed changes or deliverable without performing gated external actions.",
      exitCondition: "A reviewable draft exists and maps to acceptance criteria.",
      humanGate: false
    },
    {
      order: 4,
      stage: "human_approval",
      purpose: "Determine whether the proposed action requires human approval and record the authorized decision.",
      exitCondition: "Required approvals are recorded; otherwise the workflow records that no human gate applies.",
      humanGate: highRisk
    },
    {
      order: 5,
      stage: "execution",
      purpose: "Execute only approved actions within the authorized scope and permission boundary.",
      exitCondition: "The execution system confirms the operation or reports a bounded failure.",
      humanGate: highRisk
    },
    {
      order: 6,
      stage: "verification",
      purpose: "Check the result against acceptance criteria using independent evidence where risk requires it.",
      exitCondition: "Evidence supports each acceptance criterion or records a failure.",
      humanGate: highRisk
    },
    {
      order: 7,
      stage: "completion",
      purpose: "Report outcome, evidence, limitations, unresolved risks, and recovery status.",
      exitCondition: "Required gates pass and the authorized owner accepts completion.",
      humanGate: true
    }
  ];
}

export type HarnessStage =
  | "understand"
  | "plan"
  | "delegate"
  | "execute"
  | "verify"
  | "recover"
  | "complete";

export type HarnessWorkflowStep = {
  order: number;
  stage: HarnessStage;
  purpose: string;
  exitCondition: string;
  humanGate: boolean;
  recoveryTrigger: string;
  evidenceRequired: string;
};

export function buildHarnessWorkflow(input: WorkflowInput): HarnessWorkflowStep[] {
  const highRisk = input.riskLevel === "high" || input.riskLevel === "critical";

  return [
    {
      order: 1,
      stage: "understand",
      purpose: `Confirm objective ("${input.objective}"), deliverable ("${input.deliverable}"), constraints, and exclusions.`,
      exitCondition: "Objective, constraints, and acceptance criteria are unambiguous.",
      humanGate: false,
      recoveryTrigger: "Missing scope, conflicting constraints, or ambiguous authorization.",
      evidenceRequired: "Normalized task brief with explicit constraints and acceptance criteria."
    },
    {
      order: 2,
      stage: "plan",
      purpose: "Decompose work into bounded, verifiable steps with dependencies, risks, and rollback plan.",
      exitCondition: "Plan maps each step to an acceptance criterion and verification method.",
      humanGate: highRisk,
      recoveryTrigger: "Unresolvable dependency, missing permission, or unacceptable risk.",
      evidenceRequired: "Versioned execution plan with risk classification and verification steps."
    },
    {
      order: 3,
      stage: "delegate",
      purpose: "Assign bounded tasks to authorized roles or tools with narrow scopes and explicit stop conditions.",
      exitCondition: "Each delegated task has an owner, scope boundary, and handoff contract.",
      humanGate: false,
      recoveryTrigger: "Scope overflow, unauthorized tool request, or missing role capability.",
      evidenceRequired: "Delegation record with role boundaries and expected output artifacts."
    },
    {
      order: 4,
      stage: "execute",
      purpose: "Perform only authorized actions within scope, failing closed if policy or identity is uncertain.",
      exitCondition: "Execution completes within bounds or records a deterministic failure.",
      humanGate: highRisk,
      recoveryTrigger: "Runtime error, policy denial, timeout, or unexpected side effect.",
      evidenceRequired: "Tool/command execution output or bounded failure log with redaction."
    },
    {
      order: 5,
      stage: "verify",
      purpose: "Independently check outputs against acceptance criteria and detect regressions.",
      exitCondition: "All required checks pass with reproducible evidence.",
      humanGate: highRisk,
      recoveryTrigger: "Test failure, regression, missing evidence, or contract mismatch.",
      evidenceRequired: "Automated test results, typecheck/build output, or independent audit record."
    },
    {
      order: 6,
      stage: "recover",
      purpose: "Contain failures, roll back partial changes if needed, and decide retry vs escalation.",
      exitCondition: "System is restored to a safe state or escalated with root-cause evidence.",
      humanGate: highRisk,
      recoveryTrigger: "Unresolved verification failure or partial state corruption.",
      evidenceRequired: "Recovery decision, rollback status, and root-cause summary."
    },
    {
      order: 7,
      stage: "complete",
      purpose: "Deliver final outcome, changed artifacts, verification evidence, and known limitations.",
      exitCondition: "Required gates pass and authorized owner accepts completion.",
      humanGate: true,
      recoveryTrigger: "Owner rejects deliverable or new evidence invalidates completion.",
      evidenceRequired: "Complete handoff report referencing verified artifacts and check outputs."
    }
  ];
}

