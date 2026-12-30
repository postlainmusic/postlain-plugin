export type FailureCategory =
  | "syntax"
  | "type"
  | "runtime"
  | "network"
  | "auth"
  | "config"
  | "flaky"
  | "unknown";

export type FailureClassification = {
  category: FailureCategory;
  confidence: number;
  matchedSignals: string[];
};

export type HypothesisInput = {
  id: string;
  statement: string;
  evidence: string[];
  specificity: "low" | "medium" | "high";
  reproducible: boolean;
};

export type RankedHypothesis = HypothesisInput & {
  score: number;
  rank: number;
};

export type DebugPlan = {
  classification: FailureClassification;
  topHypothesis?: RankedHypothesis;
  steps: string[];
  maxSteps: number;
};

const CATEGORY_PATTERNS: Array<{
  category: Exclude<FailureCategory, "unknown">;
  signals: Array<{ label: string; regex: RegExp }>;
}> = [
  {
    category: "syntax",
    signals: [
      { label: "SyntaxError", regex: /\bSyntaxError\b/i },
      { label: "Unexpected token", regex: /unexpected token/i },
      { label: "Unterminated string", regex: /unterminated string/i }
    ]
  },
  {
    category: "type",
    signals: [
      { label: "TypeScript error code", regex: /\bTS\d{4}\b/ },
      { label: "Type mismatch", regex: /is not assignable to type/i },
      { label: "Missing property", regex: /property .+ does not exist on type/i }
    ]
  },
  {
    category: "auth",
    signals: [
      { label: "Unauthorized/401", regex: /\b401\b|unauthorized/i },
      { label: "Forbidden/403", regex: /\b403\b|forbidden/i },
      { label: "Invalid token", regex: /invalid[_ ]token|oauth|access denied/i }
    ]
  },
  {
    category: "network",
    signals: [
      { label: "Connection refused", regex: /ECONNREFUSED|ECONNRESET/i },
      { label: "Timeout", regex: /ETIMEDOUT|timeout|timed out/i },
      { label: "DNS failure", regex: /ENOTFOUND|fetch failed/i }
    ]
  },
  {
    category: "config",
    signals: [
      { label: "Missing env var", regex: /missing (?:env|environment) variable/i },
      { label: "Config error", regex: /invalid configuration|wrangler|misconfigured/i },
      { label: "Not found config", regex: /ENOENT.+?(?:json|toml|yaml|env)/i }
    ]
  },
  {
    category: "flaky",
    signals: [
      { label: "Intermittent", regex: /intermittent|flaky/i },
      { label: "Race condition", regex: /race condition|non-deterministic/i }
    ]
  },
  {
    category: "runtime",
    signals: [
      { label: "ReferenceError", regex: /\bReferenceError\b/i },
      { label: "TypeError", regex: /\bTypeError\b/i },
      { label: "Unhandled exception", regex: /unhandled(?: promise)? rejection|RangeError/i }
    ]
  }
];

const SPECIFICITY_WEIGHT: Record<HypothesisInput["specificity"], number> = {
  low: 10,
  medium: 25,
  high: 40
};

export function classifyFailure(message: string): FailureClassification {
  const text = message.trim();
  if (!text) {
    return { category: "unknown", confidence: 0, matchedSignals: [] };
  }

  let bestCategory: FailureCategory = "unknown";
  let bestSignals: string[] = [];

  for (const entry of CATEGORY_PATTERNS) {
    const matched = entry.signals
      .filter((signal) => signal.regex.test(text))
      .map((signal) => signal.label);
    if (matched.length > bestSignals.length) {
      bestCategory = entry.category;
      bestSignals = matched;
    }
  }

  const confidence =
    bestSignals.length === 0 ? 0.1 : Math.min(0.95, 0.45 + bestSignals.length * 0.2);

  return {
    category: bestCategory,
    confidence: Number(confidence.toFixed(2)),
    matchedSignals: bestSignals
  };
}

export function rankHypotheses(hypotheses: HypothesisInput[]): RankedHypothesis[] {
  const scored = hypotheses.map((hypothesis) => {
    const evidencePoints = Math.min(40, hypothesis.evidence.filter((e) => e.trim()).length * 10);
    const specificityPoints = SPECIFICITY_WEIGHT[hypothesis.specificity];
    const reproduciblePoints = hypothesis.reproducible ? 20 : 0;
    return {
      ...hypothesis,
      score: Math.min(100, evidencePoints + specificityPoints + reproduciblePoints),
      rank: 0
    };
  });

  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return scored.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

export function buildDebugPlan(
  errorMessage: string,
  hypotheses: HypothesisInput[],
  maxSteps = 5
): DebugPlan {
  const boundedMax = Math.max(1, Math.min(10, Math.floor(maxSteps)));
  const classification = classifyFailure(errorMessage);
  const ranked = rankHypotheses(hypotheses);
  const topHypothesis = ranked[0];

  const baseSteps: string[] = [
    `Reproduce the ${classification.category} failure in isolation and capture exact error output.`
  ];

  if (topHypothesis) {
    baseSteps.push(`Test top hypothesis (${topHypothesis.id}): ${topHypothesis.statement}`);
  }

  switch (classification.category) {
    case "syntax":
    case "type":
      baseSteps.push("Run the compiler/typechecker to locate the first failing file and line.");
      break;
    case "auth":
      baseSteps.push("Verify auth headers, token scope, and server-side rejection path without logging secrets.");
      break;
    case "network":
      baseSteps.push("Check endpoint reachability, timeout settings, and upstream status codes.");
      break;
    case "config":
      baseSteps.push("Compare required environment keys and config schema against runtime values (redacted).");
      break;
    case "flaky":
      baseSteps.push("Re-run deterministically to isolate timing, ordering, or shared-state contention.");
      break;
    default:
      baseSteps.push("Inspect the stack trace and add a minimal regression test before patching.");
      break;
  }

  baseSteps.push("Apply the smallest fix addressing the confirmed root cause.");
  baseSteps.push("Re-run the failing test and full regression suite to verify resolution.");

  return {
    classification,
    topHypothesis,
    steps: baseSteps.slice(0, boundedMax),
    maxSteps: boundedMax
  };
}
