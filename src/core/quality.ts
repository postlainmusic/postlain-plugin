export const DESIGN_DIMENSIONS = [
  "objective_fit",
  "audience_fit",
  "hierarchy",
  "visual_system",
  "interaction",
  "accessibility",
  "performance",
  "originality",
  "implementation_readiness",
  "evidence"
] as const;

export type DesignDimension = (typeof DESIGN_DIMENSIONS)[number];
export type QualityStatus = "pass" | "partial" | "fail" | "unverified";

export type QualityFinding = {
  dimension: DesignDimension;
  status: QualityStatus;
  finding: string;
  evidenceReference?: string;
  severity: "low" | "medium" | "high" | "critical";
};

export type QualityReviewInput = {
  deliverable: string;
  findings: QualityFinding[];
};

export type QualityReview = {
  decision: "release_candidate" | "revision_required" | "insufficient_evidence";
  assessedDimensions: DesignDimension[];
  missingDimensions: DesignDimension[];
  blockers: QualityFinding[];
  warnings: QualityFinding[];
  nextActions: string[];
  limitation: string;
};

const RELEASE_CRITICAL = new Set<DesignDimension>([
  "objective_fit",
  "interaction",
  "accessibility",
  "evidence"
]);

export function reviewQuality(input: QualityReviewInput): QualityReview {
  const byDimension = new Map<DesignDimension, QualityFinding>();
  for (const item of input.findings) {
    if (!byDimension.has(item.dimension)) byDimension.set(item.dimension, item);
  }

  const assessedDimensions = [...byDimension.keys()];
  const missingDimensions = DESIGN_DIMENSIONS.filter((dimension) => !byDimension.has(dimension));
  const blockers: QualityFinding[] = [];
  const warnings: QualityFinding[] = [];
  const nextActions: string[] = [];

  for (const dimension of DESIGN_DIMENSIONS) {
    const item = byDimension.get(dimension);
    if (!item) {
      nextActions.push(`Assess ${dimension} and attach traceable evidence.`);
      continue;
    }

    const hasEvidence = Boolean(item.evidenceReference?.trim());
    if (item.status === "pass" && !hasEvidence) {
      warnings.push({ ...item, status: "unverified", finding: "Marked pass without a traceable evidence reference." });
      nextActions.push(`Attach evidence for ${dimension} or downgrade its status.`);
      continue;
    }

    if (item.status === "fail" || (RELEASE_CRITICAL.has(dimension) && item.status === "partial")) {
      blockers.push(item);
      nextActions.push(`Resolve ${dimension}: ${item.finding}`);
    } else if (item.status === "partial" || item.status === "unverified") {
      warnings.push(item);
      nextActions.push(`Improve or verify ${dimension}: ${item.finding}`);
    }
  }

  const hasUnverified = missingDimensions.length > 0 ||
    warnings.some((item) => item.status === "unverified");

  const decision: QualityReview["decision"] = blockers.length > 0
    ? "revision_required"
    : hasUnverified
      ? "insufficient_evidence"
      : warnings.length > 0
        ? "revision_required"
        : "release_candidate";

  return {
    decision,
    assessedDimensions,
    missingDimensions,
    blockers,
    warnings,
    nextActions,
    limitation: "This gate validates a submitted review record and its evidence references. It does not inspect the original design artifact, authenticate evidence, or replace independent human critique."
  };
}
