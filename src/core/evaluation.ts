export type BenchmarkCategory =
  | "reasoning"
  | "coding_debugging"
  | "research"
  | "memory"
  | "workflow_agent"
  | "security_recovery";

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
};

export type EvaluatedRubricScore = {
  overallScore: number;
  missingEvidenceDimensions: string[];
  invalidScores: string[];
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
  categories: CategorySummary[];
  missingEvidenceTasks: string[];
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
  const missingEvidenceDimensions: string[] = [];
  const invalidScores: string[] = [];
  let sum = 0;

  for (const dim of dimensions) {
    if (
      typeof dim.score !== "number" ||
      !Number.isFinite(dim.score) ||
      dim.score < 0 ||
      dim.score > 10
    ) {
      invalidScores.push(dim.dimension);
      continue;
    }
    if (!dim.hasEvidence) {
      missingEvidenceDimensions.push(dim.dimension);
    }
    sum += dim.score;
  }

  const validCount = dimensions.length - invalidScores.length;
  const overallScore =
    validCount === 0 ? 0 : Number((sum / validCount).toFixed(2));

  return {
    overallScore,
    missingEvidenceDimensions,
    invalidScores,
    valid: dimensions.length > 0 && invalidScores.length === 0
  };
}

export function summarizeBenchmarkRun(
  suiteVersion: string,
  tasks: BenchmarkTaskResult[],
  threshold: number = 6.5
): BenchmarkRunSummary {
  const grouped = new Map<BenchmarkCategory, BenchmarkTaskResult[]>();
  for (const category of ALL_CATEGORIES) {
    grouped.set(category, []);
  }
  for (const task of tasks) {
    grouped.get(task.category)?.push(task);
  }

  const missingEvidenceTasks: string[] = [];
  const taskScores: number[] = [];
  const categories: CategorySummary[] = [];

  for (const category of ALL_CATEGORIES) {
    const bucket = grouped.get(category) ?? [];
    if (bucket.length === 0) {
      categories.push({
        category,
        taskCount: 0,
        averageScore: 0,
        passRate: 0,
        missingEvidenceCount: 0
      });
      continue;
    }

    let scoreSum = 0;
    let passedCount = 0;
    let missingEvidenceCount = 0;

    for (const task of bucket) {
      const evaluated = evaluateRubricScore(task.dimensions);
      scoreSum += evaluated.overallScore;
      taskScores.push(evaluated.overallScore);
      if (task.passedAutomatedChecks) {
        passedCount += 1;
      }
      const hasTaskEvidence =
        Boolean(task.evidenceRef && task.evidenceRef.trim().length > 0) &&
        evaluated.missingEvidenceDimensions.length === 0;
      if (!hasTaskEvidence) {
        missingEvidenceCount += 1;
        missingEvidenceTasks.push(task.taskId);
      }
    }

    categories.push({
      category,
      taskCount: bucket.length,
      averageScore: Number((scoreSum / bucket.length).toFixed(2)),
      passRate: Number((passedCount / bucket.length).toFixed(2)),
      missingEvidenceCount
    });
  }

  const overallScore =
    taskScores.length === 0
      ? 0
      : Number((taskScores.reduce((sum, score) => sum + score, 0) / taskScores.length).toFixed(2));

  return {
    suiteVersion,
    threshold,
    totalTasks: tasks.length,
    overallScore,
    passedThreshold: tasks.length > 0 && overallScore >= threshold && missingEvidenceTasks.length === 0,
    categories,
    missingEvidenceTasks
  };
}
