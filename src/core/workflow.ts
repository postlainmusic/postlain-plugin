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
