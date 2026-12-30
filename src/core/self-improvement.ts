export type DeadEndEntry = {
  signature: string;
  reason: string;
  attemptedAt: string;
  context?: string;
};

export type ImprovementProposalInput = {
  id: string;
  title: string;
  hypothesis: string;
  evidenceRefs: string[];
  proposedBy: string;
  approvedBy?: string;
};

export type ImprovementProposalResult = {
  accepted: boolean;
  status: "pending_human_approval" | "rejected";
  reasons: string[];
  proposal: {
    id: string;
    title: string;
    hypothesis: string;
    evidenceRefs: string[];
    proposedBy: string;
    requiresHumanApproval: true;
  };
};

function normalizeSignature(signature: string): string {
  return signature.trim().toLowerCase().replace(/\s+/g, " ");
}

export function recordDeadEnd(
  log: DeadEndEntry[],
  entry: DeadEndEntry
): DeadEndEntry[] {
  const normalized = normalizeSignature(entry.signature);
  if (!normalized) {
    return [...log];
  }
  return [
    ...log,
    {
      ...entry,
      signature: normalized,
      reason: entry.reason.trim()
    }
  ];
}

export function isRepeatedDeadEnd(
  log: DeadEndEntry[],
  candidateSignature: string
): boolean {
  const normalized = normalizeSignature(candidateSignature);
  if (!normalized) {
    return false;
  }
  return log.some((entry) => normalizeSignature(entry.signature) === normalized);
}

export function proposeImprovement(
  input: ImprovementProposalInput
): ImprovementProposalResult {
  const reasons: string[] = [];
  const cleanEvidence = input.evidenceRefs.map((ref) => ref.trim()).filter(Boolean);

  if (cleanEvidence.length === 0) {
    reasons.push("At least one verifiable evidence reference is required.");
  }

  if (!input.hypothesis.trim()) {
    reasons.push("Improvement hypothesis must not be empty.");
  }

  if (
    input.approvedBy &&
    input.approvedBy.trim().toLowerCase() === input.proposedBy.trim().toLowerCase()
  ) {
    reasons.push("Self-approval is forbidden: proposer cannot approve their own improvement.");
  }

  const accepted = reasons.length === 0;
  return {
    accepted,
    status: accepted ? "pending_human_approval" : "rejected",
    reasons,
    proposal: {
      id: input.id.trim(),
      title: input.title.trim(),
      hypothesis: input.hypothesis.trim(),
      evidenceRefs: cleanEvidence,
      proposedBy: input.proposedBy.trim(),
      requiresHumanApproval: true
    }
  };
}
