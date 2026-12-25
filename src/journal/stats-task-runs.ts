/** The line `task runs:` of `agent-stack stats`: the work minutes and the code passes of the task runs. */
import type { RunSummary } from "./stats-count.js";
import { stopKindOf } from "./stats-kinds.js";

/** The workflow of a task run. */
const TASK = "task";

const mean = (xs: number[]): number => xs.reduce((n, x) => n + x, 0) / xs.length;

/** The middle value; with an even count, the mean of the two middle values. */
function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The size of the window: the newest task runs that the error budget counts. */
const WINDOW = 20;

/**
 * The line `error budget:`. `errors <n>` under `stops by kind:` counts stops; `error budget: <k>` counts error runs, once per run.
 * An error run has a stop of kind error, or was killed. The window is the 20 greatest run ids among the task runs.
 */
export function errorBudgetLine(summaries: RunSummary[], target: number): string {
  const tasks = summaries.filter((s) => s.workflow === TASK).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(-WINDOW);
  if (tasks.length === 0) return "error budget: no task run";
  const k = tasks.filter((s) => s.killed || s.stops.some((name, i) => stopKindOf(name, s.stopKinds[i] ?? null) === "error")).length;
  return `error budget: ${k} errors in the last ${tasks.length} task runs, target at most ${target}: ${k > target ? "spent" : "within"}`;
}

/** The line from the summaries of the counted runs; only the task runs count. The values are rounded once, at the end. */
export function taskRunsLine(summaries: RunSummary[]): string {
  const tasks = summaries.filter((s) => s.workflow === TASK);
  if (tasks.length === 0) return "task runs: none";
  const minutes = tasks.map((s) => s.work / 60);
  const passes = tasks.map((s) => s.codePasses);
  return `task runs: ${tasks.length}; work per run: mean ${mean(minutes).toFixed(1)} min, median ${median(minutes).toFixed(1)} min; code passes per run: mean ${mean(passes).toFixed(1)}`;
}
