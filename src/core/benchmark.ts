export type BenchmarkCategory =
  | "reasoning"
  | "coding_debugging"
  | "research"
  | "memory"
  | "workflow_agent"
  | "security_recovery";

export const BENCHMARK_TARGET_COUNTS: Record<BenchmarkCategory, number> = {
  reasoning: 100,
  coding_debugging: 200,
  research: 100,
  memory: 100,
  workflow_agent: 100,
  security_recovery: 100
};

export const BENCHMARK_TOTAL_TARGET = 700;

export type BenchmarkTaskRecord = {
  id: string;
  category: BenchmarkCategory;
  passed: boolean;
  score?: number;
};

export type BenchmarkDistributionValidation = {
  valid: boolean;
  totalTasks: number;
  expectedTotal: number;
  actualCounts: Record<BenchmarkCategory, number>;
  mismatches: string[];
};

export type BenchmarkSummary = {
  totalTasks: number;
  passedTasks: number;
  failedTasks: number;
  passRate: number;
  averageScore: number | null;
  distributionValid: boolean;
  byCategory: Record<
    BenchmarkCategory,
    { total: number; passed: number; failed: number; target: number }
  >;
};

const CATEGORIES: BenchmarkCategory[] = [
  "reasoning",
  "coding_debugging",
  "research",
  "memory",
  "workflow_agent",
  "security_recovery"
];

export function validateBenchmarkDistribution(
  counts: Partial<Record<BenchmarkCategory, number>>
): BenchmarkDistributionValidation {
  const actualCounts: Record<BenchmarkCategory, number> = {
    reasoning: 0,
    coding_debugging: 0,
    research: 0,
    memory: 0,
    workflow_agent: 0,
    security_recovery: 0
  };
  const mismatches: string[] = [];
  let totalTasks = 0;

  for (const category of CATEGORIES) {
    const actual = counts[category] ?? 0;
    const expected = BENCHMARK_TARGET_COUNTS[category];
    actualCounts[category] = actual;
    totalTasks += actual;

    if (actual !== expected) {
      mismatches.push(`${category}: expected ${expected}, got ${actual}.`);
    }
  }

  return {
    valid: mismatches.length === 0 && totalTasks === BENCHMARK_TOTAL_TARGET,
    totalTasks,
    expectedTotal: BENCHMARK_TOTAL_TARGET,
    actualCounts,
    mismatches
  };
}

export function createBenchmarkSummary(
  records: BenchmarkTaskRecord[]
): BenchmarkSummary {
  const byCategory: BenchmarkSummary["byCategory"] = {
    reasoning: { total: 0, passed: 0, failed: 0, target: BENCHMARK_TARGET_COUNTS.reasoning },
    coding_debugging: {
      total: 0,
      passed: 0,
      failed: 0,
      target: BENCHMARK_TARGET_COUNTS.coding_debugging
    },
    research: { total: 0, passed: 0, failed: 0, target: BENCHMARK_TARGET_COUNTS.research },
    memory: { total: 0, passed: 0, failed: 0, target: BENCHMARK_TARGET_COUNTS.memory },
    workflow_agent: {
      total: 0,
      passed: 0,
      failed: 0,
      target: BENCHMARK_TARGET_COUNTS.workflow_agent
    },
    security_recovery: {
      total: 0,
      passed: 0,
      failed: 0,
      target: BENCHMARK_TARGET_COUNTS.security_recovery
    }
  };

  let passedTasks = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const record of records) {
    const bucket = byCategory[record.category];
    bucket.total += 1;
    if (record.passed) {
      bucket.passed += 1;
      passedTasks += 1;
    } else {
      bucket.failed += 1;
    }
    if (typeof record.score === "number" && Number.isFinite(record.score)) {
      scoreSum += record.score;
      scoreCount += 1;
    }
  }

  const totalTasks = records.length;
  const failedTasks = totalTasks - passedTasks;
  const passRate =
    totalTasks > 0 ? Math.round((passedTasks / totalTasks) * 10000) / 10000 : 0;
  const averageScore =
    scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 100) / 100 : null;

  const distribution = validateBenchmarkDistribution({
    reasoning: byCategory.reasoning.total,
    coding_debugging: byCategory.coding_debugging.total,
    research: byCategory.research.total,
    memory: byCategory.memory.total,
    workflow_agent: byCategory.workflow_agent.total,
    security_recovery: byCategory.security_recovery.total
  });

  return {
    totalTasks,
    passedTasks,
    failedTasks,
    passRate,
    averageScore,
    distributionValid: distribution.valid,
    byCategory
  };
}
