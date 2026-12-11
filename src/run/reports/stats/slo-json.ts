/** The `slo` key of the `run --stats` JSON (slo1 AC-9). Pure. Apart from format.ts to keep each file under the line limit (ADR 0012). */
import { CALL_ROLES } from "./calls.js";
import { MEASURES, shownModes, WINDOW_SIZE, type MeasureName, type ModeSplit, type SloBlock, type SloMeasure, type SloReport } from "./slo.js";
import { NORM_MIN_RUNS, type Norm, type NormMeasure } from "./norm.js";
import { TIERS } from "../../../shared/routing-check.js";
import { sizeTime } from "./size-time.js";
import { STEP_KINDS } from "./split.js";

const round2 = (x: number | null): number | null => (x === null ? null : Math.round(x * 100) / 100);
const whole = (x: number | null): number | null => (x === null ? null : Math.round(x));

function measureJson(name: MeasureName, m: SloMeasure): Record<string, unknown> {
  const base = name === "attemptsPerTask" || name === "costPerTask" ? { sum: m.num, of: m.of } : { good: m.num, of: m.of };
  return {
    ...base,
    value: round2(m.value),
    ...(name === "costPerTask" ? { costUnknownCalls: m.costUnknownCalls ?? 0 } : {}),
    verdict: m.verdict,
  };
}

function sizeTimeJson(sp: ModeSplit, targets: SloReport["targets"]): Record<string, unknown> {
  const t = sizeTime(sp.sizeMinutes, targets);
  return {
    ...Object.fromEntries(TIERS.map((s) => [s, { ...t[s], medianMin: round2(t[s].medianMin) }])),
    unknown: { ...t.unknown, medianMin: round2(t.unknown.medianMin) },
  };
}

function sloBlockJson(b: SloBlock, sp: ModeSplit, targets: SloReport["targets"]): Record<string, unknown> {
  const t = b.throughput;
  const { split, rework } = sp;
  return {
    window: WINDOW_SIZE,
    runs: b.runs,
    measures: Object.fromEntries(MEASURES.map((n) => [n, measureJson(n, b.measures[n])])),
    roles: Object.fromEntries(
      CALL_ROLES.map((r) => {
        const x = b.roles[r];
        return [r, { calls: x.calls, ok: x.ok, okShare: round2(x.okShare), schema: x.schema, maxTurns: x.maxTurns }];
      }),
    ),
    throughput: {
      committed: t.committed,
      workSec: whole(t.workSec),
      tasksPerHour: round2(t.tasksPerHour),
      waitSecPerRun: whole(t.waitSecPerRun),
      runsWithoutTimes: t.runsWithoutTimes,
      estimate: t.estimate === null ? null : { runs: t.estimate.runs, estimateSec: whole(t.estimate.estimateSec), actualSec: whole(t.estimate.actualSec) },
    },
    split: {
      byKind: Object.fromEntries(STEP_KINDS.map((k) => [k, { workSec: whole(split.byKind[k].workSec), costUsd: split.byKind[k].costUsd }])),
      notLinkedCostUsd: split.notLinkedCostUsd,
      costUnknownCalls: split.costUnknownCalls,
      runsUnknownSplit: split.runsUnknownSplit,
    },
    rework: { workSec: whole(rework.workSec), workShare: round2(rework.workShare), costUsd: rework.costUsd, costShare: round2(rework.costShare) },
    budget: { spent: b.budget.spent, below: [...b.budget.below], basedOn: b.budget.basedOn },
    norm: normJson(b.norm),
    sizeTime: sizeTimeJson(sp, targets),
  };
}

function normMeasureJson(m: NormMeasure | null, digits: number): Record<string, unknown> | null {
  if (m === null) return null;
  const r = (x: number): number => Math.round(x * 10 ** digits) / 10 ** digits;
  return { median: r(m.median), p25: r(m.p25), p75: r(m.p75), newest: m.newest };
}

function normJson(n: Norm): Record<string, unknown> {
  return {
    runs: n.runs,
    enough: n.runs >= NORM_MIN_RUNS,
    workMinPerTask: normMeasureJson(n.workMinPerTask, 2),
    costPerTask: normMeasureJson(n.costPerTask, 4),
  };
}

export function sloJson(r: SloReport): Record<string, unknown> {
  return {
    // Only the targets of the measures; a time target is in each mode's `sizeTime`.
    targets: Object.fromEntries(MEASURES.map((n) => [n, r.targets[n]])),
    modes: Object.fromEntries(shownModes(r.slo).map((m) => [m, sloBlockJson(r.slo[m], r.splits[m], r.targets)])),
  };
}
