export type EvidenceRiskLevel = "low" | "medium" | "high" | "critical";

export type EvidenceItem = {
  criterion: string;
  summary: string;
  source: string;
  method: "automated_test" | "manual_inspection" | "external_confirmation" | "other";
  independent: boolean;
};

export type EvidenceReviewInput = {
  acceptanceCriteria: string[];
  evidence: EvidenceItem[];
  riskLevel: EvidenceRiskLevel;
};

export type EvidenceReview = {
  status: "complete_for_review" | "incomplete";
  coveragePercent: number;
  coveredCriteria: string[];
  missingCriteria: string[];
  weakEvidence: Array<{ criterion: string; reason: string }>;
  requiredGates: string[];
  limitation: string;
};

export function reviewEvidence(input: EvidenceReviewInput): EvidenceReview {
  const criteria = [...new Set(input.acceptanceCriteria.map((item) => item.trim()).filter(Boolean))];
  const evidence = input.evidence.map((item) => ({
    ...item,
    criterion: item.criterion.trim(),
    summary: item.summary.trim(),
    source: item.source.trim()
  }));

  const coveredCriteria: string[] = [];
  const missingCriteria: string[] = [];
  const weakEvidence: EvidenceReview["weakEvidence"] = [];

  for (const criterion of criteria) {
    const matching = evidence.filter((item) => item.criterion === criterion);
    if (matching.length === 0) {
      missingCriteria.push(criterion);
      continue;
    }

    const usable = matching.filter((item) => item.summary.length > 0 && item.source.length > 0);
    if (usable.length === 0) {
      weakEvidence.push({ criterion, reason: "Evidence needs both a meaningful summary and a traceable source." });
      continue;
    }

    if ((input.riskLevel === "high" || input.riskLevel === "critical") && !usable.some((item) => item.independent)) {
      weakEvidence.push({ criterion, reason: "High-risk work needs at least one independently obtained evidence item for this criterion." });
      continue;
    }

    coveredCriteria.push(criterion);
  }

  const coveragePercent = criteria.length === 0
    ? 0
    : Math.round((coveredCriteria.length / criteria.length) * 100);

  const requiredGates = input.riskLevel === "critical"
    ? ["human_approval", "independent_review", "owner_review"]
    : input.riskLevel === "high"
      ? ["human_approval", "independent_review"]
      : [];

  return {
    status: criteria.length > 0 && missingCriteria.length === 0 && weakEvidence.length === 0
      ? "complete_for_review"
      : "incomplete",
    coveragePercent,
    coveredCriteria,
    missingCriteria,
    weakEvidence,
    requiredGates,
    limitation: "This checks evidence coverage and traceability metadata only. It does not authenticate sources or prove that evidence is true; a human or independent verifier must inspect the underlying evidence."
  };
}
