/** Pure SLO data for `run --stats`: window, five measures, verdicts, error budget (spec slo1, AC-1, AC-2, AC-8, AC-11, AC-13, AC-14). */
import { RUN_MODES } from "../../core/config/lists.js";
import { hasTaskCommit } from "../../core/rules/task-ids.js";
import type { DriverTargets } from "../../core/config/targets.js";
import type { Mode, Role } from "../../core/types/types.js";
import { CALL_ROLES } from "./calls.js";
import { countRun, sumCounts } from "./count.js";
import type { RunStats } from "./collect.js";
import { buildNorm, normRuns, type Norm } from "./norm.js";
import { buildSizeMinutes, type SizeMinutes } from "./size-time.js";
import { buildSplit } from "./split.js";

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

type Verdict = "ok" | "below";

export interface SloMeasure {
  /** The exact value (not rounded); null when `of` is 0. */
  value: number | null;
  /** The counted part: good runs or tasks, summed attempts, or summed cost (not rounded). */
  num: number;
  /** What the value is divided by: started tasks, or window runs. */
  of: number;
  target: number;
  direction: ">=" | "<=";
  verdict: Verdict | null;
  /** Cost per task only: summed `costUnknownCalls` of the window runs. */
  costUnknownCalls?: number;
}

interface SloBudget {
  below: MeasureName[];
  /** null with 0 window runs. */
  spent: boolean | null;
  basedOn: number;
}

/** One role over the window call files (AC-4). */
interface SloRole {
  calls: number;
  ok: number;
  /** ok / calls; null at 0 calls. */
  okShare: number | null;
  schema: number;
  maxTurns: number;
}

/** Throughput over the window runs with `steps` (AC-5, AC-12). */
interface SloThroughput {
  /** Committed tasks of the runs with steps. */
  committed: number;
  workSec: number;
  /** null when no window run has steps, or work seconds are 0. */
  tasksPerHour: number | null;
  /** null when no window run has steps. */
  waitSecPerRun: number | null;
  /** Window runs without steps. */
  runsWithoutTimes: number;
  /** Over runs with both estimateSec and steps; null when none (m8). */
  estimate: { runs: number; estimateSec: number; actualSec: number } | null;
}

export interface SloBlock {
  mode: Mode;
  /** Window run count. */
  runs: number;
  measures: Record<MeasureName, SloMeasure>;
  budget: SloBudget;
  roles: Record<Role, SloRole>;
  throughput: SloThroughput;
  norm: Norm;
}

interface Slo {
  task: SloBlock;
  story: SloBlock;
  plan: SloBlock;
}

/** The modes the output shows: task and story always, plan only when it has runs in its window (ADR 0016). */
export const shownModes = (slo: Slo): Mode[] => (slo.plan.runs > 0 ? [...RUN_MODES] : RUN_MODES.filter((m) => m !== "plan"));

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
  if (of === 0) return { value: null, num, of, target, direction, verdict: null };
  const value = num / of;
  const ok = direction === ">=" ? value >= target : value <= target;
  return { value, num, of, target, direction, verdict: ok ? "ok" : "below" };
}

function roleStats(w: RunStats[]): Record<Role, SloRole> {
  const out = {} as Record<Role, SloRole>;
  for (const role of CALL_ROLES) {
    let calls = 0;
    let ok = 0;
    let schema = 0;
    let maxTurns = 0;
    for (const r of w) {
      // A RunStats built without calls (the slo1-measures fixtures) counts none.
      const c = r.calls?.roles[role];
      if (!c) continue;
      calls += c.calls;
      ok += c.outcomes.ok;
      schema += c.outcomes.schema;
      maxTurns += c.outcomes["max-turns"];
    }
    out[role] = { calls, ok, okShare: calls === 0 ? null : ok / calls, schema, maxTurns };
  }
  return out;
}

/** Seconds come from `runTime` only; a run without `steps` has null times (AC-12). */
function throughput(w: RunStats[]): SloThroughput {
  let committed = 0;
  let workSec = 0;
  let waitSec = 0;
  let withSteps = 0;
  let without = 0;
  let estRuns = 0;
  let estSum = 0;
  let estActual = 0;
  for (const r of w) {
    // A RunStats built without time (the slo1-measures fixtures) has no times.
    const work = r.time?.workSec ?? null;
    const wait = r.time?.waitSec ?? null;
    if (work === null || wait === null) {
      without++;
      continue;
    }
    withSteps++;
    workSec += work;
    waitSec += wait;
    committed += r.run.tasks.filter(hasTaskCommit).length;
    if (r.run.estimateSec !== null && r.run.estimateSec !== undefined) {
      estRuns++;
      estSum += r.run.estimateSec;
      estActual += work;
    }
  }
  return {
    committed,
    workSec,
    tasksPerHour: withSteps === 0 || workSec === 0 ? null : committed / (workSec / 3600),
    waitSecPerRun: withSteps === 0 ? null : waitSec / withSteps,
    runsWithoutTimes: without,
    estimate: estRuns === 0 ? null : { runs: estRuns, estimateSec: estSum, actualSec: estActual },
  };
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
    roles: roleStats(w),
    throughput: throughput(w),
    norm: buildNorm(runs, mode),
  };
}

export function buildSlo(runs: RunStats[], targets: DriverTargets): Slo {
  return { task: block(runs, "task", targets), story: block(runs, "story", targets), plan: block(runs, "plan", targets) };
}

/** What one mode needs from the run folders and plan files, beside its SLO block. */
export type ModeSplit = ReturnType<typeof buildSplit> & { sizeMinutes: SizeMinutes };

/** Everything the SLO output needs: the blocks, the split, rework and task times per mode, the targets used. */
export interface SloReport {
  targets: DriverTargets;
  slo: Slo;
  splits: Record<Mode, ModeSplit>;
}

/**
 * The split and rework per mode (reads the `progress.log` of each window run with `steps`), and the task times by
 * size over the runs of the norm (reads the plan of each story among them).
 */
export function buildSplits(projectDir: string, runs: RunStats[]): SloReport["splits"] {
  const of = (mode: Mode): ModeSplit => ({
    ...buildSplit(projectDir, windowRuns(runs, mode)),
    sizeMinutes: buildSizeMinutes(projectDir, normRuns(runs, mode)),
  });
  return { task: of("task"), story: of("story"), plan: of("plan") };
}

export function buildSloReport(runs: RunStats[], targets: DriverTargets, splits: SloReport["splits"]): SloReport {
  return { targets, slo: buildSlo(runs, targets), splits };
}
