export type CodeChangePlanInput = {
  objective: string;
  targetFiles: string[];
  exclusions: string[];
  acceptanceCriteria: string[];
  rollbackPlan?: string;
  riskLevel: "low" | "medium" | "high" | "critical";
};

export type CodeChangePlan = {
  status: "ready" | "blocked";
  blockers: string[];
  warnings: string[];
  steps: string[];
  targetFiles: string[];
  exclusions: string[];
  requiresRollbackPlan: boolean;
};

export type PatchFile = {
  path: string;
  diff: string;
};

export type PatchValidationInput = {
  files: PatchFile[];
  allowedPaths: string[];
  excludedPaths: string[];
  forbiddenPathPatterns?: string[];
};

export type PatchValidationResult = {
  valid: boolean;
  violations: string[];
  warnings: string[];
  flaggedFiles: string[];
};

const DEFAULT_FORBIDDEN_PATTERNS = [
  ".env",
  "id_rsa",
  ".pem",
  "secrets/",
  "credentials"
];

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "OpenAI-style API key", regex: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { label: "GitHub token", regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "Private key header", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "Generic secret assignment", regex: /\b(?:api_key|secret_key|private_key|password)\s*[:=]\s*["'][^"']{8,}["']/i }
];

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/\/+/g, "/");
}

function matchesPrefixOrExact(filePath: string, rule: string): boolean {
  const normalizedRule = normalizePath(rule).replace(/\*+$/, "");
  if (!normalizedRule) return false;
  return (
    filePath === normalizedRule ||
    filePath.startsWith(normalizedRule.endsWith("/") ? normalizedRule : `${normalizedRule}/`)
  );
}

export function planCodeChange(input: CodeChangePlanInput): CodeChangePlan {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const targetFiles = [...new Set(input.targetFiles.map(normalizePath).filter(Boolean))];
  const exclusions = [...new Set(input.exclusions.map(normalizePath).filter(Boolean))];
  const requiresRollbackPlan = input.riskLevel === "high" || input.riskLevel === "critical";

  if (!input.objective.trim()) {
    blockers.push("A non-empty objective is required.");
  }
  if (targetFiles.length === 0) {
    blockers.push("At least one target file is required.");
  }
  if (input.acceptanceCriteria.length === 0 || input.acceptanceCriteria.every((c) => !c.trim())) {
    blockers.push("At least one acceptance criterion is required.");
  }
  if (requiresRollbackPlan && !input.rollbackPlan?.trim()) {
    blockers.push(`A rollback plan is required for ${input.riskLevel}-risk code changes.`);
  }
  if (exclusions.length === 0) {
    warnings.push("No explicit exclusions provided; confirm untouched areas.");
  }

  for (const target of targetFiles) {
    if (exclusions.some((ex) => matchesPrefixOrExact(target, ex))) {
      blockers.push(`Target file "${target}" conflicts with an explicit exclusion.`);
    }
  }

  const steps =
    blockers.length > 0
      ? []
      : [
          "Inspect current implementation of all target files.",
          `Apply minimal edits limited to: ${targetFiles.join(", ")}.`,
          "Run typecheck and targeted tests.",
          "Verify acceptance criteria and patch boundaries before completion."
        ];

  return {
    status: blockers.length === 0 ? "ready" : "blocked",
    blockers,
    warnings,
    steps,
    targetFiles,
    exclusions,
    requiresRollbackPlan
  };
}

export function validatePatchBoundaries(input: PatchValidationInput): PatchValidationResult {
  const violations: string[] = [];
  const warnings: string[] = [];
  const flaggedFiles = new Set<string>();

  const allowed = input.allowedPaths.map(normalizePath).filter(Boolean);
  const excluded = input.excludedPaths.map(normalizePath).filter(Boolean);
  const forbidden = (input.forbiddenPathPatterns ?? DEFAULT_FORBIDDEN_PATTERNS)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);

  for (const file of input.files) {
    const filePath = normalizePath(file.path);
    const lowerPath = filePath.toLowerCase();

    if (!filePath) {
      violations.push("Patch contains an empty file path.");
      continue;
    }

    if (forbidden.some((pattern) => lowerPath.includes(pattern))) {
      violations.push(`Forbidden path modified: "${filePath}".`);
      flaggedFiles.add(filePath);
    }

    if (excluded.some((rule) => matchesPrefixOrExact(filePath, rule))) {
      violations.push(`Excluded path modified: "${filePath}".`);
      flaggedFiles.add(filePath);
    }

    if (allowed.length > 0 && !allowed.some((rule) => matchesPrefixOrExact(filePath, rule))) {
      violations.push(`Out-of-scope path modified: "${filePath}".`);
      flaggedFiles.add(filePath);
    }

    for (const secret of SECRET_PATTERNS) {
      if (secret.regex.test(file.diff)) {
        violations.push(`Potential secret detected (${secret.label}) in "${filePath}".`);
        flaggedFiles.add(filePath);
      }
    }

    if (file.diff.length > 50_000) {
      warnings.push(`Large diff detected in "${filePath}" (${file.diff.length} chars).`);
    }
  }

  return {
    valid: violations.length === 0,
    violations,
    warnings,
    flaggedFiles: [...flaggedFiles].sort((a, b) => a.localeCompare(b))
  };
}
