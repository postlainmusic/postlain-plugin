export type ObjectiveSubtask = {
  id: string;
  description: string;
  category: "analysis" | "design" | "implementation" | "verification" | "handoff";
  dependsOn: string[];
};

export type OptionCandidate = {
  id: string;
  label: string;
  scores: Record<string, number>;
  violatedHardConstraints?: string[];
};

export type RankedOption = {
  id: string;
  label: string;
  weightedScore: number;
  eligible: boolean;
  violations: string[];
};

export type ConstraintCheck = {
  id: string;
  description: string;
  required: boolean;
  satisfied: boolean;
};

export type ConstraintSatisfactionResult = {
  satisfied: boolean;
  failedRequired: string[];
  failedOptional: string[];
};

export function decomposeObjective(objective: string): ObjectiveSubtask[] {
  const cleaned = objective.trim();
  if (!cleaned) {
    return [];
  }

  return [
    {
      id: "step-1-analyze",
      description: `Analyze requirements, scope, and constraints for: ${cleaned}`,
      category: "analysis",
      dependsOn: []
    },
    {
      id: "step-2-design",
      description: `Design minimal contract-first approach for: ${cleaned}`,
      category: "design",
      dependsOn: ["step-1-analyze"]
    },
    {
      id: "step-3-implement",
      description: `Implement scoped changes for: ${cleaned}`,
      category: "implementation",
      dependsOn: ["step-2-design"]
    },
    {
      id: "step-4-verify",
      description: `Verify correctness and regression safety for: ${cleaned}`,
      category: "verification",
      dependsOn: ["step-3-implement"]
    },
    {
      id: "step-5-handoff",
      description: `Summarize evidence, limitations, and handoff for: ${cleaned}`,
      category: "handoff",
      dependsOn: ["step-4-verify"]
    }
  ];
}

export function rankOptions(
  options: OptionCandidate[],
  weights: Record<string, number>
): RankedOption[] {
  const ranked: RankedOption[] = options.map((option) => {
    const violations = [...(option.violatedHardConstraints ?? [])];
    let weightedSum = 0;
    let weightTotal = 0;

    for (const [criterion, weight] of Object.entries(weights)) {
      if (weight <= 0) {
        continue;
      }
      const rawScore = option.scores[criterion] ?? 0;
      const clamped = Math.max(0, Math.min(10, rawScore));
      weightedSum += clamped * weight;
      weightTotal += weight;
    }

    const weightedScore =
      weightTotal > 0 ? Math.round((weightedSum / weightTotal) * 100) / 100 : 0;

    return {
      id: option.id,
      label: option.label,
      weightedScore,
      eligible: violations.length === 0,
      violations
    };
  });

  return ranked.sort((a, b) => {
    if (a.eligible !== b.eligible) {
      return a.eligible ? -1 : 1;
    }
    if (b.weightedScore !== a.weightedScore) {
      return b.weightedScore - a.weightedScore;
    }
    return a.id.localeCompare(b.id);
  });
}

export function validateConstraintSatisfaction(
  constraints: ConstraintCheck[]
): ConstraintSatisfactionResult {
  const failedRequired = constraints
    .filter((c) => c.required && !c.satisfied)
    .map((c) => c.id)
    .sort((a, b) => a.localeCompare(b));

  const failedOptional = constraints
    .filter((c) => !c.required && !c.satisfied)
    .map((c) => c.id)
    .sort((a, b) => a.localeCompare(b));

  return {
    satisfied: failedRequired.length === 0,
    failedRequired,
    failedOptional
  };
}
