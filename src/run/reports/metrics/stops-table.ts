/**
 * The `stops.csv` table (spec metrics1, AC-4, AC-7). One row per limit stop, as `limitStops` (stats1 AC-4, AC-23)
 * gives them. Built only from `collectStats` output.
 */
import type { RunStats } from "../stats/collect.js";
import { type LimitStop, limitStops } from "../stats/count.js";
import type { RunFile } from "../../core/types/types.js";
import { type Cell, METRICS_FORMAT } from "./csv.js";
import { stepTask } from "./steps-table.js";

export const STOPS_COLUMNS: readonly string[] = ["format", "run_id", "task", "reason", "answer", "time"];

/**
 * The index of the stop's step entry, or -1 (AC-7): the last gate:limit entry whose `start` <= the record's `at`;
 * for the open stop, the last gate:limit entry.
 */
function stopEntry(steps: RunFile["steps"], stop: LimitStop): number {
  const at = stop.record === null ? null : Date.parse(stop.record.at);
  if (at !== null && Number.isNaN(at)) return -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i] as RunFile["steps"][number];
    if (s.step !== "gate:limit") continue;
    if (at === null) return i;
    const start = Date.parse(s.start);
    if (!Number.isNaN(start) && start <= at) return i;
  }
  return -1;
}

function runRows(r: RunStats): Cell[][] {
  const run = r.run;
  const steps = run.steps ?? [];
  return limitStops(run).map((stop) => {
    const i = stopEntry(steps, stop);
    const entry = steps[i];
    const before = steps[i - 1];
    return [
      METRICS_FORMAT,
      run.id,
      entry !== undefined && before !== undefined ? stepTask(before.step) : null,
      stop.reason,
      stop.record?.decision ?? null,
      entry?.start ?? null,
    ];
  });
}

/** One row per limit stop of each run, sorted by run id, then by stop order. */
export function stopsRows(stats: readonly RunStats[]): Cell[][] {
  return [...stats].sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0)).flatMap(runRows);
}
