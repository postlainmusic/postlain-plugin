export type ModelTier = "fast" | "balanced" | "reasoning";

export type ModelTierInput = {
  complexity: "low" | "medium" | "high";
  riskLevel: "low" | "medium" | "high" | "critical";
  requiresDeepReasoning?: boolean;
};

export type ModelOutput = {
  modelId: string;
  answer: string;
  confidence?: number;
};

export type ReconciliationResult = {
  status: "consensus" | "dissent" | "empty";
  normalizedAnswers: Record<string, string[]>;
  majorityAnswer: string | null;
  dissentingModels: string[];
  independentVerificationRequired: true;
  note: string;
};

export function selectModelTier(input: ModelTierInput): ModelTier {
  if (
    input.requiresDeepReasoning ||
    input.complexity === "high" ||
    input.riskLevel === "high" ||
    input.riskLevel === "critical"
  ) {
    return "reasoning";
  }

  if (input.complexity === "medium" || input.riskLevel === "medium") {
    return "balanced";
  }

  return "fast";
}

function normalizeAnswer(answer: string): string {
  return answer.trim().toLowerCase().replace(/\s+/g, " ");
}

export function reconcileModelOutputs(outputs: ModelOutput[]): ReconciliationResult {
  const note =
    "Multi-model consensus is not independent verification (per AGENTS.md harness invariants).";

  if (outputs.length === 0) {
    return {
      status: "empty",
      normalizedAnswers: {},
      majorityAnswer: null,
      dissentingModels: [],
      independentVerificationRequired: true,
      note
    };
  }

  const groups = new Map<string, string[]>();
  for (const output of outputs) {
    const key = normalizeAnswer(output.answer);
    const models = groups.get(key) ?? [];
    models.push(output.modelId);
    groups.set(key, models);
  }

  const normalizedAnswers: Record<string, string[]> = {};
  let majorityAnswer: string | null = null;
  let majorityCount = -1;

  for (const [answer, models] of groups.entries()) {
    const sorted = [...models].sort((a, b) => a.localeCompare(b));
    normalizedAnswers[answer] = sorted;
    if (sorted.length > majorityCount) {
      majorityCount = sorted.length;
      majorityAnswer = answer;
    }
  }

  if (groups.size === 1) {
    return {
      status: "consensus",
      normalizedAnswers,
      majorityAnswer,
      dissentingModels: [],
      independentVerificationRequired: true,
      note
    };
  }

  const dissentingModels = outputs
    .filter((o) => normalizeAnswer(o.answer) !== majorityAnswer)
    .map((o) => o.modelId)
    .sort((a, b) => a.localeCompare(b));

  return {
    status: "dissent",
    normalizedAnswers,
    majorityAnswer,
    dissentingModels,
    independentVerificationRequired: true,
    note
  };
}
