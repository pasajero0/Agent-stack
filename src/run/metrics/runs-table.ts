/** The `runs.csv` table (spec metrics1, AC-2). Built only from `collectStats` output. */
import { hasTaskCommit } from "../engine/end-texts.js";
import { times } from "../engine/timing.js";
import { callTotal } from "../stats/calls.js";
import type { RunStats } from "../stats/collect.js";
import { STOP_REASONS } from "../stats/count.js";
import { type Cell, costCell, METRICS_FORMAT } from "./csv.js";
import { MEASURE_COLUMNS, measureCells } from "./runs-measures.js";

export const RUNS_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "date",
  "mode",
  "stage",
  "status",
  "tasks",
  "first_pass",
  "attempts",
  "gate_answers",
  ...STOP_REASONS.map((r) => `stops_${r.replace(/-/g, "_")}`),
  "quiet_stops",
  "deferred",
  "calls",
  "work_sec",
  "wait_sec",
  "cost_usd",
  "cost_unknown_calls",
  // metrics2 AC-9: added last, so the metrics1 columns keep their places.
  "cleanup_off",
  "size",
  "plan_estimate_sec",
  "commits",
  ...MEASURE_COLUMNS, // Q1: measures, added last
];

function runRow(r: RunStats, projectDir?: string): Cell[] {
  const run = r.run;
  const steps = run.steps ?? [];
  // D6: only ended entries count; an open entry adds nothing.
  const ended = times({ ...run, steps: steps.filter((s) => s.end !== null) });
  const none = steps.length === 0;
  return [
    METRICS_FORMAT,
    run.id,
    steps[0]?.start ?? null,
    run.mode,
    run.stage,
    r.status,
    r.count.started,
    r.count.firstPass,
    r.count.iterations,
    run.gates.length,
    ...STOP_REASONS.map((s) => r.count.stopsByReason[s]),
    run.quietStops?.length ?? 0,
    r.count.deferred.total,
    callTotal(r.calls),
    none ? null : ended.workSec,
    none ? null : ended.waitSec,
    costCell(run.costUsd),
    run.costUnknownCalls,
    run.gates.filter((g) => g.gate === "gate:cleanup-off").length, // D4 counts every decision, 0 when none
    run.size ?? null,
    run.estimateSec ?? null, // an old run file may have no key
    run.tasks.filter(hasTaskCommit).length, // D3
    ...measureCells(projectDir, run, none ? null : ended.workSec),
  ];
}

/** One row per run, sorted by run id. Without `projectDir` the git measure `changed_lines` is empty. */
export function runsRows(stats: readonly RunStats[], projectDir?: string): Cell[][] {
  return [...stats]
    .sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0))
    .map((r) => runRow(r, projectDir));
}
