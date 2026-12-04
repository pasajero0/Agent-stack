/** Text and JSON output for `run --stats` (spec stats1, AC-1, AC-7, AC-11, AC-21, AC-22). Pure. */
import { clock } from "../engine/timing.js";
import type { Mode, Role } from "../types.js";
import { CALL_KINDS, CALL_ROLES, callTotal, type RoleCalls } from "./calls.js";
import { SHOWN_STATUSES, type RunStats, type Stats } from "./collect.js";
import { DEFER_REASONS, STOP_REASONS } from "./count.js";
import { MEASURES, WINDOW_SIZE, type MeasureName, type SloBlock, type SloMeasure, type SloReport } from "./slo.js";
import { STEP_KINDS, type buildSplit } from "./split.js";

const DASH = "—";

/** AC-22: each control character (U+0000..U+001F, U+007F..U+009F) prints as `?`. */
const CONTROL = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f]", "g");
export const clean = (s: string): string => s.replace(CONTROL, "?");

const two = (x: number | null): string => (x === null ? DASH : x.toFixed(2));
const mss = (sec: number | null): string => (sec === null ? DASH : clock(Math.round(sec)));

const dateOf = (id: string): string => `${id.slice(2, 6)}-${id.slice(6, 8)}-${id.slice(8, 10)}`;

const denials = (roles: Record<Role, RoleCalls>): number => CALL_ROLES.reduce((s, role) => s + roles[role].denials, 0);

function runCost(r: RunStats): string {
  const k = r.time.costUnknownCalls;
  return `$${r.time.costUsd.toFixed(2)}${k > 0 ? ` · ${k} unknown` : ""}`;
}

const HEAD = ["run", "date", "mode", "stage", "status", "1st pass", "iter", "rejected s/p/a", "limits", "calls", "work", "wait", "cost"];

function runRow(r: RunStats): string[] {
  const c = r.count;
  const id = clean(r.run.id);
  return [
    id,
    dateOf(id),
    clean(r.run.mode),
    r.run.stage === null ? DASH : clean(r.run.stage),
    r.status,
    `${c.firstPass}/${c.started}`,
    two(c.iterationsPerTask),
    `${c.rejected.specApprove}/${c.rejected.planApprove}/${c.rejected.accept}`,
    String(c.limitStops),
    String(callTotal(r.calls)),
    mss(r.time.workSec),
    mss(r.time.waitSec),
    runCost(r),
  ];
}

/** Two spaces between columns; the last column is not padded. */
function table(rows: string[][]): string[] {
  const width = HEAD.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length)));
  return rows.map((r) => r.map((cell, i) => (i === r.length - 1 ? cell : cell.padEnd(width[i] ?? 0))).join("  "));
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function roleText(role: Role, c: RoleCalls): string {
  const parts = CALL_KINDS.filter((k) => c.outcomes[k] > 0).map((k) => `${k} ${c.outcomes[k]}`);
  return `${role} ${c.calls}${parts.length > 0 ? ` (${parts.join(" · ")})` : ""}`;
}

/** The median of whole seconds (the mean of the two middle values for an even count), rounded; null for none. */
function medianSec(list: number[]): number | null {
  if (list.length === 0) return null;
  const a = [...list].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 === 1 ? (a[mid] ?? 0) : Math.round(((a[mid - 1] ?? 0) + (a[mid] ?? 0)) / 2);
}

const specChangeRuns = (s: Stats): number => s.runs.filter((r) => r.count.specChange.records > 0).length;

function specChangeLine(s: Stats): string {
  const c = s.totals.count.specChange;
  const waits = c.toNextSubTaskSec;
  return `  spec changes: runs ${specChangeRuns(s)} · cancelled after a change ${c.cancelledAfter} · edit to next sub-task ${waits.length} (median ${mss(medianSec(waits))})`;
}

function totalsLines(s: Stats): string[] {
  const t = s.totals;
  const c = t.count;
  const pct = c.started === 0 ? "" : ` (${Math.round((c.firstPass / c.started) * 100)}%)`;
  const w = t.time.runsWithoutTimes;
  const bracket = w > 0 ? ` (${plural(w, "run", "runs")} without times)` : "";
  const time = w === s.runs.length ? DASH : `${mss(t.time.workSec)} work + ${mss(t.time.waitSec)} waiting`;
  const k = t.time.costUnknownCalls;
  return [
    `total: ${plural(s.runs.length, "run", "runs")} · ${SHOWN_STATUSES.map((st) => `${st} ${t.byStatus[st]}`).join(" · ")}`,
    `  first pass ${c.firstPass}/${c.started}${pct} · iterations per task ${two(c.iterationsPerTask)}`,
    `  rejected: spec ${c.rejected.specApprove} · plan ${c.rejected.planApprove} · accept ${c.rejected.accept}`,
    `  limit stops: ${STOP_REASONS.map((r) => `${r} ${c.stopsByReason[r]}`).join(" · ")}`,
    `  deferred tasks: ${c.deferred.total} (${DEFER_REASONS.map((r) => `${r} ${c.deferred.byReason[r]}`).join(" · ")})`,
    specChangeLine(s),
    `  calls: ${[...CALL_ROLES.map((r) => roleText(r, t.calls.roles[r])), `missing ${t.calls.missing}`].join(" · ")}`,
    `  permission denials: ${denials(t.calls.roles)}`,
    `  time: ${time}${bracket}`,
    `  cost: $${t.time.costUsd.toFixed(2)}${k > 0 ? ` · ${plural(k, "call", "calls")} with unknown cost` : ""}`,
  ];
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const usd = (x: number | null): string => (x === null ? DASH : `$${x.toFixed(2)}`);
const round2 = (x: number | null): number | null => (x === null ? null : Math.round(x * 100) / 100);
const whole = (x: number | null): number | null => (x === null ? null : Math.round(x));
const callsNote = (k: number): string => (k > 0 ? ` · ${plural(k, "call", "calls")} with unknown cost` : "");

const MEASURE_LABEL: Record<MeasureName, string> = {
  firstPass: "first pass",
  finished: "finished",
  noStop: "without a stop",
  attemptsPerTask: "attempts per task",
  costPerTask: "cost per task",
};

const MODES = ["quick", "task"] as const;

function measureLine(name: MeasureName, m: SloMeasure): string {
  const dir = m.direction === ">=" ? "≥" : "≤";
  const verdict = m.verdict === null ? "" : ` · ${m.verdict}`;
  let shown: string;
  let target: string;
  if (name === "attemptsPerTask") {
    shown = m.value === null ? DASH : `${m.value.toFixed(2)} (${m.num}/${m.of})`;
    target = m.target.toFixed(2);
  } else if (name === "costPerTask") {
    shown = m.value === null ? DASH : `$${m.value.toFixed(2)} (${plural(m.of, "task", "tasks")})`;
    shown += callsNote(m.costUnknownCalls ?? 0);
    target = `$${m.target.toFixed(2)}`;
  } else {
    shown = m.value === null ? DASH : `${pct(m.value)} (${m.num}/${m.of})`;
    target = pct(m.target);
  }
  return `${MEASURE_LABEL[name]} ${shown} · target ${dir} ${target}${verdict}`;
}

function roleLines(b: SloBlock): string[] {
  const lines = CALL_ROLES.filter((r) => b.roles[r].calls > 0).map((r) => {
    const x = b.roles[r];
    return `role ${r}: ok ${pct(x.ok / x.calls)} (${x.ok}/${x.calls}) · schema ${x.schema} · max-turns ${x.maxTurns}`;
  });
  return lines.length > 0 ? lines : ["roles: no calls"];
}

function throughputLine(b: SloBlock): string {
  const t = b.throughput;
  const cost = b.measures.costPerTask.value;
  const est = t.estimate === null ? "estimate —" : `estimate ${mss(t.estimate.estimateSec)} → actual ${mss(t.estimate.actualSec)} (${plural(t.estimate.runs, "run", "runs")})`;
  const without = t.runsWithoutTimes > 0 ? ` · ${plural(t.runsWithoutTimes, "run", "runs")} without times` : "";
  return `throughput: ${two(t.tasksPerHour)} tasks per hour · ${usd(cost)} per task · waited ${mss(t.waitSecPerRun)} per run · ${est}${without}`;
}

function splitLines(b: SloBlock, sp: ReturnType<typeof buildSplit>): string[] {
  const { split, rework } = sp;
  const timed = b.runs - b.throughput.runsWithoutTimes > 0;
  const time = timed ? STEP_KINDS.map((k) => `${k} ${mss(split.byKind[k].workSec)}`).join(" · ") : DASH;
  const unknownRuns = split.runsUnknownSplit > 0 ? ` · ${plural(split.runsUnknownSplit, "run", "runs")} with unknown split` : "";
  const cost =
    split.runsUnknownSplit === b.runs
      ? `unknown (${plural(split.runsUnknownSplit, "run", "runs")} with unknown split)`
      : `${STEP_KINDS.map((k) => `${k} ${usd(split.byKind[k].costUsd)}`).join(" · ")} · not linked ${usd(split.notLinkedCostUsd)}${callsNote(split.costUnknownCalls)}${unknownRuns}`;
  const timePart = rework.workShare === null ? "— of work time" : `${pct(rework.workShare)} of work time (${mss(rework.workSec)})`;
  const costPart = rework.costShare === null ? "— of cost" : `${pct(rework.costShare)} of cost (${usd(rework.costUsd)})`;
  return [`time by step: ${time}`, `cost by step: ${cost}`, `rework: ${timePart} · ${costPart}`];
}

function budgetLine(b: SloBlock): string {
  const based = b.runs < WINDOW_SIZE ? ` · based on ${plural(b.runs, "run", "runs")}` : "";
  const body = b.budget.below.length > 0 ? `spent — ${b.budget.below.map((n) => MEASURE_LABEL[n]).join(", ")} below target; new features wait` : "ok — every measure meets its target";
  return `error budget: ${body}${based}`;
}

/** One SLO block (AC-1, AC-8, AC-11, AC-12, AC-14). */
function sloLines(mode: Mode, b: SloBlock, sp: ReturnType<typeof buildSplit>): string[] {
  if (b.runs === 0) return [`driver SLO · ${mode} · no runs in the window`];
  const head = `driver SLO · ${mode} · ${b.runs < WINDOW_SIZE ? `${plural(b.runs, "run", "runs")} (fewer than ${WINDOW_SIZE})` : plural(b.runs, "run", "runs")}`;
  const body = [...MEASURES.map((n) => measureLine(n, b.measures[n])), ...roleLines(b), throughputLine(b), ...splitLines(b, sp), budgetLine(b)];
  return [head, ...body.map((l) => `  ${l}`)];
}

/** The text lines (AC-1, AC-11, AC-22; slo1 AC-1). */
export function statsText(s: Stats, report: SloReport): string[] {
  const tail = [...s.skipped.map((k) => clean(`skipped: ${k.id} — ${k.reason}`)), ...s.warnings.map((w) => clean(`warning: ${w}`))];
  if (s.runs.length === 0) return [s.folders === 0 ? "no runs in this repo" : "no runs counted", ...tail];
  const blocks = MODES.flatMap((m) => sloLines(m, report.slo[m], report.splits[m]).map(clean));
  return [...table([HEAD, ...s.runs.map(runRow)]), ...totalsLines(s), ...blocks, ...tail];
}

function measureJson(name: MeasureName, m: SloMeasure): Record<string, unknown> {
  const base = name === "attemptsPerTask" || name === "costPerTask" ? { sum: m.num, of: m.of } : { good: m.num, of: m.of };
  return {
    ...base,
    value: round2(m.value),
    ...(name === "costPerTask" ? { costUnknownCalls: m.costUnknownCalls ?? 0 } : {}),
    verdict: m.verdict,
  };
}

function sloBlockJson(b: SloBlock, sp: ReturnType<typeof buildSplit>): Record<string, unknown> {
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
  };
}

function sloJson(r: SloReport): Record<string, unknown> {
  return {
    targets: { ...r.targets },
    modes: { quick: sloBlockJson(r.slo.quick, r.splits.quick), task: sloBlockJson(r.slo.task, r.splits.task) },
  };
}

function byRole(roles: Record<Role, RoleCalls>): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const role of CALL_ROLES) {
    const r = roles[role];
    out[role] = { ...Object.fromEntries(CALL_KINDS.map((k) => [k, r.outcomes[k]])), denials: r.denials };
  }
  return out;
}

const limits = (m: Record<string, number>): Record<string, number> => Object.fromEntries(STOP_REASONS.map((r) => [r, m[r] ?? 0]));

const deferredJson = (d: { total: number; byReason: Record<string, number> }): { total: number; byReason: Record<string, number> } => ({
  total: d.total,
  byReason: { ...d.byReason },
});

/**
 * The JSON object, version 6 (AC-7, AC-11; defer1 AC-6; slo1 AC-9; replan1 AC-8). JSON escapes control characters itself (AC-22).
 * Without a report (callers that need only the run rows, such as the metrics tables) the `slo` key is left out.
 */
export function statsJson(s: Stats, report?: SloReport): Record<string, unknown> {
  const t = s.totals;
  const c = t.count;
  const noTimes = t.time.runsWithoutTimes === s.runs.length;
  return {
    version: 6,
    runs: s.runs.map((r) => ({
      id: r.run.id,
      date: dateOf(r.run.id),
      mode: r.run.mode,
      stage: r.run.stage,
      status: r.status,
      tasks: r.count.started,
      firstPass: r.count.firstPass,
      firstPassShare: r.count.firstPassShare,
      iterationsPerTask: r.count.iterationsPerTask,
      rejected: { spec: r.count.rejected.specApprove, plan: r.count.rejected.planApprove, accept: r.count.rejected.accept },
      limitStops: limits(r.count.stopsByReason),
      deferred: deferredJson(r.count.deferred),
      specChange: {
        records: r.count.specChange.records,
        cancelledAfter: r.count.specChange.cancelledAfter,
        toNextSubTaskSec: [...r.count.specChange.toNextSubTaskSec],
      },
      calls: { total: callTotal(r.calls), missing: r.calls.missing, byRole: byRole(r.calls.roles) },
      quietStops: r.run.quietStops?.length ?? 0,
      workSec: r.time.workSec,
      waitSec: r.time.waitSec,
      costUsd: r.time.costUsd,
      costUnknownCalls: r.time.costUnknownCalls,
    })),
    totals: {
      runs: s.runs.length,
      byStatus: { ...t.byStatus },
      tasks: c.started,
      firstPass: c.firstPass,
      firstPassShare: c.firstPassShare,
      iterationsPerTask: c.iterationsPerTask,
      rejected: { spec: c.rejected.specApprove, plan: c.rejected.planApprove, accept: c.rejected.accept },
      limitStops: limits(c.stopsByReason),
      deferred: deferredJson(c.deferred),
      specChange: {
        runs: specChangeRuns(s),
        cancelledAfter: c.specChange.cancelledAfter,
        toNextSubTask: { count: c.specChange.toNextSubTaskSec.length, medianSec: medianSec(c.specChange.toNextSubTaskSec) },
      },
      calls: { total: callTotal(t.calls), missing: t.calls.missing, byRole: byRole(t.calls.roles) },
      quietStops: s.runs.reduce((n, r) => n + (r.run.quietStops?.length ?? 0), 0),
      workSec: noTimes ? null : t.time.workSec,
      waitSec: noTimes ? null : t.time.waitSec,
      runsWithoutTimes: t.time.runsWithoutTimes,
      costUsd: t.time.costUsd,
      costUnknownCalls: t.time.costUnknownCalls,
    },
    skipped: s.skipped.map((k) => ({ id: k.id, reason: k.reason })),
    warnings: [...s.warnings],
    ...(report === undefined ? {} : { slo: sloJson(report) }),
  };
}
