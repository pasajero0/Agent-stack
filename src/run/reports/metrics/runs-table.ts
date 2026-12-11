/** The `runs.csv` table (spec metrics1, AC-2). Built only from `collectStats` output. */
import { hasTaskCommit } from "../../core/rules/task-ids.js";
import { times } from "../../core/rules/time.js";
import { callTotal } from "../stats/calls.js";
import type { RunStats } from "../stats/collect.js";
import { STOP_REASONS, type StopReason } from "../stats/count.js";
import { type Cell, costCell, METRICS_FORMAT } from "./csv.js";
import { MEASURE_COLUMNS, measureCells } from "./runs-measures.js";

/** Q1: `network` came after the measure columns, so its column is last and no older column moves. */
const LAST_STOPS: readonly StopReason[] = ["network", "load"];
const STOPS_IN_PLACE = STOP_REASONS.filter((r) => !LAST_STOPS.includes(r));
const stopColumn = (r: StopReason): string => `stops_${r.replace(/-/g, "_")}`;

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
  ...STOPS_IN_PLACE.map(stopColumn),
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
  ...MEASURE_COLUMNS, // Q1: measures
  ...LAST_STOPS.map(stopColumn), // Q1: stops_network, added last
  "cost_per_committed_task", // 0.6.10: added last
];

function runRow(r: RunStats, linesOf?: (commit: string) => number): Cell[] {
  const run = r.run;
  const steps = run.steps ?? [];
  // D6: only ended entries count; an open entry adds nothing.
  const ended = times({ ...run, steps: steps.filter((s) => s.end !== null) });
  const none = steps.length === 0;
  const commits = run.tasks.filter(hasTaskCommit).length; // D3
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
    ...STOPS_IN_PLACE.map((s) => r.count.stopsByReason[s]),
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
    commits,
    ...measureCells(linesOf, run, none ? null : ended.workSec),
    ...LAST_STOPS.map((s) => r.count.stopsByReason[s]),
    // The whole cost of the run, so the tries that failed are in it.
    commits === 0 ? null : costCell(run.costUsd / commits),
  ];
}

/** One row per run, sorted by run id. Without `linesOf` the git measure `changed_lines` is empty. */
export function runsRows(stats: readonly RunStats[], linesOf?: (commit: string) => number): Cell[][] {
  return [...stats]
    .sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0))
    .map((r) => runRow(r, linesOf));
}
