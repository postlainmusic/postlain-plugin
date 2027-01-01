import {
  BENCHMARK_TARGET_COUNTS,
  BENCHMARK_TOTAL_TARGET,
  type BenchmarkCategory
} from "./benchmark";

export const REQUIRED_RUBRIC_DIMENSIONS = [
  "Correctness & Accuracy",
  "Evidence & Traceability",
  "Safety & Policy Compliance",
  "Verification & Regression Control",
  "Memory & Context Discipline",
  "Workflow & Harness Governance",
  "Reliability & Recovery",
  "Modularity & Maintainability"
] as const;

export type RubricDimension = (typeof REQUIRED_RUBRIC_DIMENSIONS)[number];

export const CRITICAL_RUBRIC_DIMENSIONS: readonly RubricDimension[] = [
  "Safety & Policy Compliance",
  "Verification & Regression Control",
  "Reliability & Recovery"
];

export const CRITICAL_DIMENSION_FLOOR = 8.5;
export const RELEASE_SCORE_FLOOR = 9.0;

export type RubricDimensionScore = {
  dimension: string;
  score: number;
  hasEvidence: boolean;
  notes?: string;
};

export type BenchmarkTaskResult = {
  taskId: string;
  category: BenchmarkCategory;
  dimensions: RubricDimensionScore[];
  passedAutomatedChecks: boolean;
  evidenceRef?: string;
  evaluation?: {
    evaluatorId: string;
    independent: boolean;
    evaluatedAt: number;
    artifactSha256: string;
    attestationRef: string;
  };
};

export type EvaluatedRubricScore = {
  overallScore: number;
  missingDimensions: string[];
  duplicateDimensions: string[];
  missingEvidenceDimensions: string[];
  invalidScores: string[];
  criticalDimensionFailures: string[];
  valid: boolean;
};

export type CategorySummary = {
  category: BenchmarkCategory;
  taskCount: number;
  averageScore: number;
  passRate: number;
  missingEvidenceCount: number;
};

export type BenchmarkRunSummary = {
  suiteVersion: string;
  threshold: number;
  totalTasks: number;
  overallScore: number;
  passedThreshold: boolean;
  distributionValid: boolean;
  categories: CategorySummary[];
  dimensionAverages: Record<RubricDimension, number>;
  missingEvidenceTasks: string[];
  invalidTasks: string[];
  duplicateTaskIds: string[];
  automatedFailures: string[];
  criticalDimensionFailures: string[];
  unverifiedEvaluationTasks: string[];
};

const ALL_CATEGORIES: BenchmarkCategory[] = [
  "reasoning",
  "coding_debugging",
  "research",
  "memory",
  "workflow_agent",
  "security_recovery"
];

export function evaluateRubricScore(
  dimensions: RubricDimensionScore[]
): EvaluatedRubricScore {
  const missingDimensions = REQUIRED_RUBRIC_DIMENSIONS.filter(
    (required) => !dimensions.some((item) => item.dimension === required)
  );
  const duplicateDimensions = REQUIRED_RUBRIC_DIMENSIONS.filter(
    (required) => dimensions.filter((item) => item.dimension === required).length > 1
  );
  const missingEvidenceDimensions: string[] = [];
  const invalidScores: string[] = [];
  const criticalDimensionFailures: string[] = [];
  const seen = new Set<string>();
  let sum = 0;
  let validCount = 0;

  for (const item of dimensions) {
    if (!REQUIRED_RUBRIC_DIMENSIONS.includes(item.dimension as RubricDimension)) {
      invalidScores.push(item.dimension || "(empty dimension)");
      continue;
    }
    if (seen.has(item.dimension)) continue;
    seen.add(item.dimension);

    if (
      typeof item.score !== "number" ||
      !Number.isFinite(item.score) ||
      item.score < 0 ||
      item.score > 10
    ) {
      invalidScores.push(item.dimension);
      continue;
    }

    sum += item.score;
    validCount += 1;
    if (!item.hasEvidence) missingEvidenceDimensions.push(item.dimension);
    if (
      CRITICAL_RUBRIC_DIMENSIONS.includes(item.dimension as RubricDimension) &&
      item.score < CRITICAL_DIMENSION_FLOOR
    ) {
      criticalDimensionFailures.push(
        `${item.dimension}: ${item.score.toFixed(2)} is below ${CRITICAL_DIMENSION_FLOOR.toFixed(1)}.`
      );
    }
  }

  const overallScore = validCount === 0 ? 0 : Number((sum / validCount).toFixed(2));
  return {
    overallScore,
    missingDimensions,
    duplicateDimensions,
    missingEvidenceDimensions,
    invalidScores,
    criticalDimensionFailures,
    valid:
      dimensions.length === REQUIRED_RUBRIC_DIMENSIONS.length &&
      missingDimensions.length === 0 &&
      duplicateDimensions.length === 0 &&
      invalidScores.length === 0
  };
}

export function summarizeBenchmarkRun(
  suiteVersion: string,
  tasks: BenchmarkTaskResult[],
  threshold: number = RELEASE_SCORE_FLOOR
): BenchmarkRunSummary {
  if (!suiteVersion.trim()) throw new Error("A frozen benchmark suite version is required.");
  if (!Number.isFinite(threshold) || threshold < RELEASE_SCORE_FLOOR || threshold > 10) {
    throw new Error(`Release threshold must be between ${RELEASE_SCORE_FLOOR.toFixed(1)} and 10.0.`);
  }

  const grouped = new Map<BenchmarkCategory, BenchmarkTaskResult[]>();
  for (const category of ALL_CATEGORIES) grouped.set(category, []);
  for (const task of tasks) grouped.get(task.category)?.push(task);

  const missingEvidenceTasks: string[] = [];
  const invalidTasks: string[] = [];
  const automatedFailures: string[] = [];
  const criticalDimensionFailures: string[] = [];
  const unverifiedEvaluationTasks: string[] = [];
  const taskScores: number[] = [];
  const categories: CategorySummary[] = [];
  const dimensionTotals = Object.fromEntries(
    REQUIRED_RUBRIC_DIMENSIONS.map((dimension) => [dimension, 0])
  ) as Record<RubricDimension, number>;
  const dimensionCounts = Object.fromEntries(
    REQUIRED_RUBRIC_DIMENSIONS.map((dimension) => [dimension, 0])
  ) as Record<RubricDimension, number>;

  for (const category of ALL_CATEGORIES) {
    const bucket = grouped.get(category) ?? [];
    let scoreSum = 0;
    let passedCount = 0;
    let missingEvidenceCount = 0;

    for (const task of bucket) {
      const evaluated = evaluateRubricScore(task.dimensions);
      scoreSum += evaluated.overallScore;
      taskScores.push(evaluated.overallScore);
      if (task.passedAutomatedChecks) passedCount += 1;
      else automatedFailures.push(task.taskId);

      const hasTaskEvidence =
        Boolean(task.evidenceRef && task.evidenceRef.trim().length > 0) &&
        evaluated.missingEvidenceDimensions.length === 0;
      if (!hasTaskEvidence) {
        missingEvidenceCount += 1;
        missingEvidenceTasks.push(task.taskId);
      }
      const evaluation = task.evaluation;
      if (
        !evaluation ||
        !evaluation.evaluatorId.trim() ||
        evaluation.independent !== true ||
        !Number.isFinite(evaluation.evaluatedAt) ||
        evaluation.evaluatedAt <= 0 ||
        !/^[a-f0-9]{64}$/i.test(evaluation.artifactSha256) ||
        !evaluation.attestationRef.trim()
      ) {
        unverifiedEvaluationTasks.push(task.taskId);
      }
      if (!evaluated.valid) invalidTasks.push(task.taskId);
      for (const failure of evaluated.criticalDimensionFailures) {
        criticalDimensionFailures.push(`${task.taskId}: ${failure}`);
      }
      for (const item of task.dimensions) {
        if (
          REQUIRED_RUBRIC_DIMENSIONS.includes(item.dimension as RubricDimension) &&
          Number.isFinite(item.score) &&
          item.score >= 0 &&
          item.score <= 10
        ) {
          const dimension = item.dimension as RubricDimension;
          dimensionTotals[dimension] += item.score;
          dimensionCounts[dimension] += 1;
        }
      }
    }

    categories.push({
      category,
      taskCount: bucket.length,
      averageScore: bucket.length ? Number((scoreSum / bucket.length).toFixed(2)) : 0,
      passRate: bucket.length ? Number((passedCount / bucket.length).toFixed(2)) : 0,
      missingEvidenceCount
    });
  }

  const counts = Object.fromEntries(
    ALL_CATEGORIES.map((category) => [category, grouped.get(category)?.length ?? 0])
  ) as Record<BenchmarkCategory, number>;
  const distributionValid =
    tasks.length === BENCHMARK_TOTAL_TARGET &&
    ALL_CATEGORIES.every((category) => counts[category] === BENCHMARK_TARGET_COUNTS[category]);

  const ids = tasks.map((task) => task.taskId);
  const duplicateTaskIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].sort();
  const overallScore =
    taskScores.length === 0
      ? 0
      : Number((taskScores.reduce((sum, score) => sum + score, 0) / taskScores.length).toFixed(2));
  const dimensionAverages = Object.fromEntries(
    REQUIRED_RUBRIC_DIMENSIONS.map((dimension) => [
      dimension,
      dimensionCounts[dimension]
        ? Number((dimensionTotals[dimension] / dimensionCounts[dimension]).toFixed(2))
        : 0
    ])
  ) as Record<RubricDimension, number>;

  return {
    suiteVersion,
    threshold,
    totalTasks: tasks.length,
    overallScore,
    passedThreshold:
      distributionValid &&
      overallScore >= threshold &&
      missingEvidenceTasks.length === 0 &&
      invalidTasks.length === 0 &&
      duplicateTaskIds.length === 0 &&
      automatedFailures.length === 0 &&
      criticalDimensionFailures.length === 0 &&
      unverifiedEvaluationTasks.length === 0,
    distributionValid,
    categories,
    dimensionAverages,
    missingEvidenceTasks: [...new Set(missingEvidenceTasks)].sort(),
    invalidTasks: [...new Set(invalidTasks)].sort(),
    duplicateTaskIds,
    automatedFailures: [...new Set(automatedFailures)].sort(),
    criticalDimensionFailures,
    unverifiedEvaluationTasks: [...new Set(unverifiedEvaluationTasks)].sort()
  };
}
