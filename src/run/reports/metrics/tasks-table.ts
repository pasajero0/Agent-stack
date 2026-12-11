/**
 * The `tasks.csv` table (0.6.10): one row per task record of each run. It measures nothing new: the values come from
 * the run file, the call files and `progress.log`, linked as `steps.csv` links them. Read-only.
 */
import { join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { isBlocking } from "../../core/rules/schemas.js";
import { parseReview } from "../../core/rules/schemas-parse.js";
import type { CountedCall } from "../stats/calls.js";
import type { RunStats } from "../stats/collect.js";
import { runDir } from "../../core/run-file/store.js";
import { hasTaskCommit, isFixId, isReservedId } from "../../core/rules/task-ids.js";
import type { CycleRecord, RunFile } from "../../core/types/types.js";
import { flagValue, readRecord } from "./calls-table.js";
import { type Cell, costCell, METRICS_FORMAT } from "./csv.js";
import { entrySeconds, readCallValues, type StepLinks, stepLinks, stepTask } from "./steps-table.js";

export const TASKS_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "task",
  "kind",
  "attempts",
  "first_pass",
  "committed",
  "work_sec",
  "checks_sec",
  "cost_usd",
  "cost_implement_usd",
  "cost_review_usd",
  "cost_other_usd",
  "models",
  "check_reruns",
  "review_blocks",
];

/** The driver's own ids are `task-1` (old `Q1`) and the fixes; every other id is a sub-task of a plan. */
const kindOf = (id: string): string => (isFixId(id) ? "fix" : isReservedId(id) ? "task" : "subtask");

/** What the run folder holds about the calls: the head-line links and the counted call files by number. */
interface RunLog {
  dir: string;
  links: StepLinks;
  files: Map<number, CountedCall[]>;
}

/** Seconds of the ended entries among `indexes`; a task step is never a gate, so all of it is work. */
function seconds(run: RunFile, indexes: readonly number[]): number {
  return indexes.reduce((sum, i) => {
    const s = run.steps[i];
    return sum + (s === undefined ? 0 : (entrySeconds(run, s) ?? 0));
  }, 0);
}

/**
 * True when the review answer of this call blocked. A sub-task without criteria is not blocked by `verifyProves`
 * alone, and the run file does not keep the criteria: then the related or commit entry right after the review tells it.
 */
function blocked(path: string, next: string | undefined, id: string): boolean {
  const result = readRecord(path)?.["result"];
  const review = parseReview(isRecord(result) ? result["structured_output"] : undefined);
  if (typeof review === "string") return false;
  const passed = next === `related:${id}` || next === `commit:${id}`;
  return isBlocking(review, false) || (isBlocking(review, true) && !passed);
}

/** A step that runs a task's checks: the checks step, or the related step after the review. */
const isChecks = (step: string | undefined, id: string): boolean => step === `checks:${id}` || step === `related:${id}`;

const add = (sum: number | null, v: number | null): number | null => (sum === null || v === null ? null : sum + v);

/** The cells from `cost_usd` to `review_blocks`. A call with no single readable file makes its values unknown. */
function callCells(run: RunFile, log: RunLog, indexes: readonly number[], id: string): Cell[] {
  const cost: Record<"implement" | "review" | "other", number | null> = { implement: 0, review: 0, other: 0 };
  const models = new Map<string, number>(); // model -> the first call number that used it
  let blocks: number | null = 0;
  for (const i of indexes) {
    for (const n of log.links.linked[i] ?? []) {
      const files = log.files.get(n) ?? [];
      const call = files.length === 1 ? files[0] : undefined;
      if (call === undefined) {
        // The role is not known, so no cost cell and no block count is.
        cost.implement = cost.review = cost.other = null;
        blocks = null;
        continue;
      }
      const path = join(log.dir, "calls", call.name);
      const role = call.role === "implement" || call.role === "review" ? call.role : "other";
      cost[role] = add(cost[role], readCallValues(path).cost);
      const model = flagValue(readRecord(path)?.["argv"], "--model");
      if (model !== null) models.set(model, Math.min(n, models.get(model) ?? n));
      if (call.role !== "review") continue;
      if (call.kind === "unreadable") blocks = null;
      else if (call.kind === "ok" && blocks !== null && blocked(path, run.steps[i + 1]?.step, id)) blocks++;
    }
  }
  const cell = (v: number | null): Cell => (v === null ? null : costCell(v));
  // A checks entry with no check line is from a driver that did not log its checks: the reruns are not known.
  const checks = indexes.filter((i) => isChecks(run.steps[i]?.step, id));
  const logged = checks.length === 0 || checks.some((i) => (log.links.checks[i] ?? 0) > 0);
  return [
    cell(add(add(cost.implement, cost.review), cost.other)),
    cell(cost.implement),
    cell(cost.review),
    cell(cost.other),
    [...models].sort((a, b) => a[1] - b[1]).map(([m]) => m).join("+") || null,
    logged ? checks.reduce((s, i) => s + (log.links.reruns[i] ?? 0), 0) : null,
    blocks,
  ];
}

/** The cells `callCells` gives, all unknown: no progress log, or no step entry to link a call to. */
const NO_CALL_CELLS: readonly Cell[] = [null, null, null, null, null, null, null];

function taskRow(run: RunFile, log: RunLog | null, t: CycleRecord): Cell[] {
  const steps = run.steps ?? [];
  const indexes = steps.flatMap((s, i) => (stepTask(s.step) === t.id ? [i] : []));
  const committed = hasTaskCommit(t);
  const none = steps.length === 0;
  return [
    METRICS_FORMAT,
    run.id,
    t.id,
    kindOf(t.id),
    t.attempts,
    committed && t.attempts === 1 ? 1 : 0,
    committed ? 1 : 0,
    none ? null : seconds(run, indexes),
    none ? null : seconds(run, indexes.filter((i) => isChecks(steps[i]?.step, t.id))),
    ...(log === null || none ? NO_CALL_CELLS : callCells(run, log, indexes, t.id)),
  ];
}

function runRows(projectDir: string, r: RunStats): Cell[][] {
  const run = r.run;
  const dir = runDir(projectDir, run.id);
  const links = stepLinks(dir, run.steps ?? []);
  const files = new Map<number, CountedCall[]>();
  for (const c of r.calls.files) files.set(c.n, [...(files.get(c.n) ?? []), c]);
  const log = links === null ? null : { dir, links, files };
  return run.tasks.map((t) => taskRow(run, log, t));
}

/** One row per task of each run, sorted by run id, then in the order of the run file. */
export function tasksRows(projectDir: string, stats: readonly RunStats[]): Cell[][] {
  return [...stats]
    .sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0))
    .flatMap((r) => runRows(projectDir, r));
}
