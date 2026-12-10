/** The norm of a mode: median and 25th–75th band over its last 10 finished runs (task Q1). Pure. */
import { hasTaskCommit } from "../../core/rules/task-ids.js";
import type { Mode } from "../../core/types/types.js";
import type { RunStats } from "./collect.js";

const NORM_RUNS = 10;
export const NORM_MIN_RUNS = 3;

type NormPlace = "inside" | "above" | "below";

export interface NormMeasure {
  median: number;
  p25: number;
  p75: number;
  /** Place of the newest finished run; null when that run has no value (no commit, or no times). */
  newest: NormPlace | null;
}

export interface Norm {
  /** Finished runs used (at most 10). */
  runs: number;
  /** null with fewer than 3 finished runs, or when no run has a value. */
  workMinPerTask: NormMeasure | null;
  costPerTask: NormMeasure | null;
}

/** Linear interpolation between closest ranks; `sorted` is ascending and not empty. */
export function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function measure(values: Array<number | null>): NormMeasure | null {
  const known = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (known.length === 0) return null;
  const p25 = quantile(known, 0.25);
  const p75 = quantile(known, 0.75);
  const last = values[values.length - 1];
  const newest: NormPlace | null = last === null ? null : last < p25 ? "below" : last > p75 ? "above" : "inside";
  return { median: quantile(known, 0.5), p25, p75, newest };
}

function committed(r: RunStats): number {
  return r.run.tasks.filter(hasTaskCommit).length;
}

/** The runs of the norm: the last 10 finished runs of the mode, by run id. */
export function normRuns(runs: RunStats[], mode: Mode): RunStats[] {
  return runs
    .filter((r) => r.run.mode === mode && r.status === "finished")
    .sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0))
    .slice(-NORM_RUNS);
}

export function buildNorm(runs: RunStats[], mode: Mode): Norm {
  const w = normRuns(runs, mode);
  if (w.length < NORM_MIN_RUNS) return { runs: w.length, workMinPerTask: null, costPerTask: null };
  const work = w.map((r) => {
    const n = committed(r);
    const sec = r.time?.workSec ?? null;
    return n === 0 || sec === null ? null : sec / 60 / n;
  });
  const cost = w.map((r) => {
    const n = committed(r);
    return n === 0 ? null : r.run.costUsd / n;
  });
  return { runs: w.length, workMinPerTask: measure(work), costPerTask: measure(cost) };
}
