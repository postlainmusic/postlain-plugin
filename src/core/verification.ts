export type VerificationEvidence = {
  kind: "build" | "test" | "typecheck" | "lint" | "manual_check" | "independent_review";
  summary: string;
  reference: string;
};

export type VerificationGateInput = {
  riskLevel: "low" | "medium" | "high" | "critical";
  buildExitCode: number;
  testExitCode: number;
  baselinePassedTests: string[];
  currentPassedTests: string[];
  evidence: VerificationEvidence[];
  independentVerificationPresent: boolean;
};

export type VerificationGateResult = {
  passed: boolean;
  decision: "approved_to_complete" | "blocked";
  blockers: string[];
  warnings: string[];
  regressions: string[];
};

export function evaluateVerificationGate(
  input: VerificationGateInput
): VerificationGateResult {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (input.buildExitCode !== 0) {
    blockers.push(`Build failed with exit code ${input.buildExitCode}.`);
  }

  if (input.testExitCode !== 0) {
    blockers.push(`Tests failed with exit code ${input.testExitCode}.`);
  }

  const currentSet = new Set(input.currentPassedTests.map((t) => t.trim()).filter(Boolean));
  const regressions = [
    ...new Set(
      input.baselinePassedTests
        .map((t) => t.trim())
        .filter((t) => t && !currentSet.has(t))
    )
  ].sort((a, b) => a.localeCompare(b));

  if (regressions.length > 0) {
    blockers.push(`Regressed tests detected: ${regressions.join(", ")}.`);
  }

  const validEvidence = input.evidence.filter(
    (item) => item.summary.trim().length > 0 && item.reference.trim().length > 0
  );
  if (validEvidence.length === 0) {
    blockers.push("At least one explicit verification evidence attachment is required.");
  }

  const requiresIndependent =
    input.riskLevel === "high" || input.riskLevel === "critical";
  if (requiresIndependent && !input.independentVerificationPresent) {
    blockers.push(
      `Independent verification is required for ${input.riskLevel}-risk changes.`
    );
  }

  if (
    input.baselinePassedTests.length > 0 &&
    input.currentPassedTests.length === input.baselinePassedTests.length
  ) {
    warnings.push("Test count unchanged from baseline; confirm new behavior has coverage.");
  }

  const passed = blockers.length === 0;
  return {
    passed,
    decision: passed ? "approved_to_complete" : "blocked",
    blockers,
    warnings,
    regressions
  };
}
