/**
 * The `gates.csv` table (spec metrics2, AC-4, AC-12, AC-15). One row per gate record, so the rows of a run equal
 * its `gate_answers` in runs.csv. Built only from `collectStats` output.
 */
import { times } from "../../core/rules/time.js";
import type { RunStats } from "../stats/collect.js";
import { clean } from "../stats/format.js";
import type { GateRecord, RunFile } from "../../core/types/types.js";
import { type Cell, METRICS_FORMAT } from "./csv.js";
import { windowHolds } from "./steps-table.js";

export const GATES_COLUMNS: readonly string[] = [
  "format",
  "run_id",
  "gate",
  "answer",
  "asked",
  "answered",
  "wait_sec",
  "has_comment",
  "by",
  "ground",
];

/** gate:cleanup-off has no step, so it never has a gate entry (m5), and its comment is the driver's reason (D6). */
const CLEANUP_OFF = "gate:cleanup-off";

/** The gate entry (spec Terms): the step entry whose `step` is the record's gate and whose window holds its `at`. */
function gateEntry(steps: RunFile["steps"], g: GateRecord): RunFile["steps"][number] | null {
  if (g.gate === CLEANUP_OFF) return null;
  const at = Date.parse(g.at);
  const i = steps.findIndex((s, k) => s.step === g.gate && windowHolds(steps, k, at));
  return steps[i] ?? null;
}

/** `max(0, round((answered − asked) / 1000))`, as `times` counts a gate entry that ends at the record's `at`. */
function waitSec(run: RunFile, entry: RunFile["steps"][number], g: GateRecord): number {
  return times({ ...run, steps: [{ ...entry, end: g.at }] }).waitSec;
}

function hasComment(g: GateRecord): Cell {
  if (g.gate === CLEANUP_OFF) return null;
  return typeof g.comment === "string" && g.comment !== "" ? "yes" : "no";
}

function runRows(r: RunStats): Cell[][] {
  const run = r.run;
  const steps = run.steps ?? [];
  return run.gates.map((g) => {
    const entry = gateEntry(steps, g);
    return [
      METRICS_FORMAT,
      run.id,
      clean(g.gate),
      clean(g.decision),
      entry?.start ?? null,
      g.at,
      entry === null ? null : waitSec(run, entry, g),
      hasComment(g), // m6: never the comment text
      g.by ?? null,
      g.ground ?? null,
    ];
  });
}

/** One row per gate record of each run, sorted by run id, then by record order. */
export function gatesRows(stats: readonly RunStats[]): Cell[][] {
  return [...stats].sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0)).flatMap(runRows);
}
