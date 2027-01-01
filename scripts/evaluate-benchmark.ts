import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  BENCHMARK_TARGET_COUNTS,
  BENCHMARK_TOTAL_TARGET,
  type BenchmarkCategory
} from "../src/core/benchmark";
import {
  summarizeBenchmarkRun,
  type BenchmarkTaskResult
} from "../src/core/evaluation";

type DatasetTask = {
  id: string;
  category: BenchmarkCategory;
  prompt: string;
  expectedOutcome: string;
  acceptanceCriteria: string[];
};
type Dataset = { suiteVersion: string; tasks: DatasetTask[] };
type Results = {
  suiteVersion: string;
  datasetSha256: string;
  tasks: BenchmarkTaskResult[];
};

function parseArgs(args: string[]): { datasetPath: string; resultsPath: string } {
  const datasetIndex = args.indexOf("--dataset");
  const resultsIndex = args.indexOf("--results");
  if (datasetIndex < 0 || resultsIndex < 0 || !args[datasetIndex + 1] || !args[resultsIndex + 1]) {
    throw new Error("Usage: npm run benchmark:evaluate -- --dataset <dataset.json> --results <results.json>");
  }
  return { datasetPath: args[datasetIndex + 1], resultsPath: args[resultsIndex + 1] };
}

function assertDataset(dataset: Dataset): void {
  if (!dataset.suiteVersion?.trim()) throw new Error("Dataset suiteVersion is required.");
  if (!Array.isArray(dataset.tasks) || dataset.tasks.length !== BENCHMARK_TOTAL_TARGET) {
    throw new Error(`Dataset must contain exactly ${BENCHMARK_TOTAL_TARGET} real annotated tasks.`);
  }
  const ids = new Set<string>();
  const counts: Record<BenchmarkCategory, number> = {
    reasoning: 0, coding_debugging: 0, research: 0, memory: 0, workflow_agent: 0, security_recovery: 0
  };
  for (const task of dataset.tasks) {
    if (!task.id?.trim() || ids.has(task.id)) throw new Error("Dataset task IDs must be non-empty and unique.");
    ids.add(task.id);
    if (!Object.hasOwn(BENCHMARK_TARGET_COUNTS, task.category)) throw new Error(`Unsupported category for task ${task.id}.`);
    if (!task.prompt?.trim() || !task.expectedOutcome?.trim() ||
        !Array.isArray(task.acceptanceCriteria) || task.acceptanceCriteria.length === 0 ||
        task.acceptanceCriteria.some((item) => !item.trim())) {
      throw new Error(`Task ${task.id} is missing its prompt, expected outcome, or acceptance criteria.`);
    }
    counts[task.category] += 1;
  }
  for (const category of Object.keys(BENCHMARK_TARGET_COUNTS) as BenchmarkCategory[]) {
    if (counts[category] !== BENCHMARK_TARGET_COUNTS[category]) {
      throw new Error(`Dataset category ${category} must contain ${BENCHMARK_TARGET_COUNTS[category]} tasks; got ${counts[category]}.`);
    }
  }
}

async function main(): Promise<void> {
  const { datasetPath, resultsPath } = parseArgs(process.argv.slice(2));
  const datasetBytes = await readFile(datasetPath);
  const datasetSha256 = createHash("sha256").update(datasetBytes).digest("hex");
  const dataset = JSON.parse(datasetBytes.toString("utf8")) as Dataset;
  const results = JSON.parse(await readFile(resultsPath, "utf8")) as Results;
  assertDataset(dataset);
  if (results.suiteVersion !== dataset.suiteVersion) throw new Error("Result suiteVersion does not match the frozen dataset.");
  if (results.datasetSha256 !== datasetSha256) throw new Error("Result datasetSha256 does not match the exact dataset bytes.");

  const expected = new Map(dataset.tasks.map((task) => [task.id, task.category]));
  const seen = new Set<string>();
  for (const result of results.tasks) {
    if (seen.has(result.taskId)) throw new Error(`Duplicate result taskId: ${result.taskId}`);
    seen.add(result.taskId);
    if (expected.get(result.taskId) !== result.category) {
      throw new Error(`Result task/category mismatch or unknown task: ${result.taskId}`);
    }
  }
  if (seen.size !== expected.size) {
    const missing = [...expected.keys()].filter((id) => !seen.has(id));
    throw new Error(`Results must cover every dataset task. Missing ${missing.length} task(s).`);
  }

  const summary = summarizeBenchmarkRun(dataset.suiteVersion, results.tasks);
  const report = { datasetSha256, summary };
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (!summary.passedThreshold) process.exitCode = 1;
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
});
