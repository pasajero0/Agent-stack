/** Pure SLO data for `run --stats`: window, five measures, verdicts, error budget (spec slo1, AC-1, AC-2, AC-8, AC-11, AC-13, AC-14). */
import type { DriverTargets } from "../config.js";
import type { Mode } from "../types.js";
import { countRun, sumCounts } from "./count.js";
import type { RunStats } from "./collect.js";

export const WINDOW_SIZE = 20;

export const MEASURES = ["firstPass", "finished", "noStop", "attemptsPerTask", "costPerTask"] as const;
export type MeasureName = (typeof MEASURES)[number];

const DIRECTION: Record<MeasureName, ">=" | "<="> = {
  firstPass: ">=",
  finished: ">=",
  noStop: ">=",
  attemptsPerTask: "<=",
  costPerTask: "<=",
};

export type Verdict = "ok" | "below";

export interface SloMeasure {
  /** The exact value (not rounded); null when `of` is 0. */
  value: number | null;
  /** What the value is divided by: started tasks, or window runs. */
  of: number;
  target: number;
  direction: ">=" | "<=";
  verdict: Verdict | null;
  /** Cost per task only: summed `costUnknownCalls` of the window runs. */
  costUnknownCalls?: number;
}

export interface SloBudget {
  below: MeasureName[];
  /** null with 0 window runs. */
  spent: boolean | null;
  basedOn: number;
}

export interface SloBlock {
  mode: Mode;
  /** Window run count. */
  runs: number;
  measures: Record<MeasureName, SloMeasure>;
  budget: SloBudget;
}

export interface Slo {
  quick: SloBlock;
  task: SloBlock;
}

const COUNTED: readonly RunStats["status"][] = ["finished", "cancelled", "interrupted"];

/** The window of a mode: the last 20 counted runs by run id with a finished, cancelled or interrupted status. */
export function windowRuns(runs: RunStats[], mode: Mode): RunStats[] {
  return runs
    .filter((r) => r.run.mode === mode && COUNTED.includes(r.status))
    .sort((a, b) => (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0))
    .slice(-WINDOW_SIZE);
}

function measure(name: MeasureName, num: number, of: number, targets: DriverTargets): SloMeasure {
  const target = targets[name];
  const direction = DIRECTION[name];
  if (of === 0) return { value: null, of, target, direction, verdict: null };
  const value = num / of;
  const ok = direction === ">=" ? value >= target : value <= target;
  return { value, of, target, direction, verdict: ok ? "ok" : "below" };
}

function block(runs: RunStats[], mode: Mode, targets: DriverTargets): SloBlock {
  const w = windowRuns(runs, mode);
  const sum = sumCounts(w.map((r) => r.run).map(countRun));
  const noStop = w.filter((r) => countRun(r.run).limitStops === 0).length;
  const finished = w.filter((r) => r.status === "finished").length;
  const cost = w.reduce((s, r) => s + r.run.costUsd, 0);
  const unknown = w.reduce((s, r) => s + r.run.costUnknownCalls, 0);
  const measures: Record<MeasureName, SloMeasure> = {
    firstPass: measure("firstPass", sum.firstPass, sum.started, targets),
    finished: measure("finished", finished, w.length, targets),
    noStop: measure("noStop", noStop, w.length, targets),
    attemptsPerTask: measure("attemptsPerTask", sum.iterations, sum.started, targets),
    costPerTask: { ...measure("costPerTask", cost, sum.started, targets), costUnknownCalls: unknown },
  };
  const below = MEASURES.filter((n) => measures[n].verdict === "below");
  return {
    mode,
    runs: w.length,
    measures,
    budget: { below, spent: w.length === 0 ? null : below.length > 0, basedOn: w.length },
  };
}

export function buildSlo(runs: RunStats[], targets: DriverTargets): Slo {
  return { quick: block(runs, "quick", targets), task: block(runs, "task", targets) };
}
