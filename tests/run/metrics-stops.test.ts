import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { STOP_REASONS } from "../../src/run/reports/stats/count.js";
import { METRICS_FORMAT, toCsv, type Cell } from "../../src/run/reports/metrics/csv.js";
import { RUNS_COLUMNS, runsRows } from "../../src/run/reports/metrics/runs-table.js";
import { STOPS_COLUMNS, stopsRows } from "../../src/run/reports/metrics/stops-table.js";
import type { GateRecord, RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-05T00:10:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-stops-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(id: string, over: Partial<RunFile> = {}): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

function putRun(body: RunFile): void {
  const d = join(dir, ".claude", "tmp", "runs", body.id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...body, names: "jira" }));
}

const A = "r-20260101-000000";
const B = "r-20260102-000000";
const C = "r-20260103-000000";
const D = "r-20260104-000000";

const t = (s: string): string => `2026-01-02T00:${s}.000Z`;

const limit = (at: string, decision: string, reason?: GateRecord["reason"]): GateRecord => ({
  gate: "gate:limit", at, decision, comment: null, ...(reason === undefined ? {} : { reason }),
});

/** A finished run: six ended stops of five reasons, one gate:accept answer. */
const runA = (): RunFile => run(A, {
  steps: [
    { step: "implement:T1", start: t("00:00"), end: t("01:00") },
    { step: "gate:limit", start: t("01:00"), end: t("02:00") },
    { step: "implement:T1", start: t("02:00"), end: t("03:00") },
    { step: "gate:limit", start: t("03:00"), end: t("04:00") },
    { step: "plan", start: t("04:00"), end: t("05:00") },
    { step: "gate:limit", start: t("05:00"), end: t("06:00") },
    { step: "review:T2", start: t("06:00"), end: t("07:00") },
    { step: "gate:limit", start: t("07:00"), end: t("08:00") },
    { step: "checks:T3", start: t("08:00"), end: t("09:00") },
    { step: "gate:limit", start: t("09:00"), end: t("10:00") },
    { step: "commit:T3", start: t("10:00"), end: t("11:00") },
    { step: "gate:accept", start: t("11:00"), end: t("12:00") },
  ],
  gates: [
    limit(t("02:00"), "retry"), // no reason, not raise: unknown
    limit(t("04:00"), "raise"), // fuse
    limit(t("06:00"), "retry", "decision"),
    limit(t("08:00"), "defer", "review-loop"),
    limit(t("10:00"), "fixed", "blocked"),
    { gate: "gate:accept", at: t("12:00"), decision: "accept", comment: null },
  ],
});

/** Waiting at an open stop; its one earlier record is older than every gate:limit entry. */
const runB = (): RunFile => run(B, {
  status: "waiting", next: "gate:limit", limitReason: "test-conflict",
  steps: [
    { step: "spec", start: "2026-01-02T00:00:00.000Z", end: "2026-01-02T00:01:00.000Z" },
    { step: "implement:T1", start: "2026-01-02T00:01:00.000Z", end: "2026-01-02T00:02:00.000Z" },
    { step: "gate:limit", start: "2026-01-02T00:02:00.000Z", end: null },
  ],
  gates: [limit("2026-01-02T00:00:30.000Z", "retry", "attempts")],
});

/** Cancelled at gate:limit: the cancel record is the stop; no open stop on top. */
const runC = (): RunFile => run(C, {
  status: "cancelled", next: "gate:limit", limitReason: "attempts",
  steps: [
    { step: "review:T9", start: "2026-01-03T00:00:00.000Z", end: "2026-01-03T00:01:00.000Z" },
    { step: "gate:limit", start: "2026-01-03T00:01:00.000Z", end: "2026-01-03T00:02:00.000Z" },
  ],
  gates: [limit("2026-01-03T00:02:00.000Z", "cancel", "attempts")],
});

/** Waiting at gate:limit with no reason and no step entries: an open stop of reason unknown. */
const runD = (): RunFile => run(D, { status: "waiting", next: "gate:limit", limitReason: null });

const cellOf = (row: Cell[] | undefined, col: string): Cell => {
  const i = STOPS_COLUMNS.indexOf(col);
  if (i < 0) throw new Error(`no column ${col}`);
  return row?.[i] ?? null;
};

const view = (r: Cell[]) => ({
  run: cellOf(r, "run_id"), task: cellOf(r, "task"), reason: cellOf(r, "reason"), answer: cellOf(r, "answer"), time: cellOf(r, "time"),
});

describe("metrics stops table", () => {
  it("metrics1 AC-4: columns in the spec order; header from STOPS_COLUMNS", () => {
    expect([...STOPS_COLUMNS]).toEqual(["format", "run_id", "task", "reason", "answer", "time"]);
    expect(toCsv(STOPS_COLUMNS, [])).toBe(`${STOPS_COLUMNS.join(",")}\n`);
  });

  it("metrics1 AC-4: the row count per reason equals the stops_* counts of the same fixture", () => {
    for (const r of [runD(), runB(), runA(), runC()]) putRun(r);
    const stats = collectStats(dir, NOW).runs;
    expect(stats.map((s) => s.run.id).sort()).toEqual([A, B, C, D]);
    const stops = stopsRows(stats);
    const runs = runsRows(stats);
    let total = 0;
    for (const row of runs) {
      const id = row[RUNS_COLUMNS.indexOf("run_id")];
      for (const reason of STOP_REASONS) {
        const want = row[RUNS_COLUMNS.indexOf(`stops_${reason.replace(/-/g, "_")}`)];
        const got = stops.filter((s) => cellOf(s, "run_id") === id && cellOf(s, "reason") === reason).length;
        expect(got, `${String(id)} ${reason}`).toBe(want);
        total += got;
      }
    }
    expect(stops).toHaveLength(total);
    expect(total).toBe(9);
    for (const s of stops) expect(cellOf(s, "format")).toBe(METRICS_FORMAT);
  });

  it("metrics1 AC-4: task, answer and time from the matching gate:limit entry; rows by run id, then stop order", () => {
    for (const r of [runD(), runB(), runA(), runC()]) putRun(r);
    const rows = stopsRows(collectStats(dir, NOW).runs).map(view);
    expect(rows).toEqual([
      { run: A, task: "T1", reason: "unknown", answer: "retry", time: t("01:00") },
      { run: A, task: "T1", reason: "fuse", answer: "raise", time: t("03:00") },
      { run: A, task: null, reason: "decision", answer: "retry", time: t("05:00") }, // the entry before is `plan`
      { run: A, task: "T2", reason: "review-loop", answer: "defer", time: t("07:00") },
      { run: A, task: "T3", reason: "blocked", answer: "fixed", time: t("09:00") },
      { run: B, task: null, reason: "attempts", answer: "retry", time: null }, // AC-7: no entry starts by its `at`
      { run: B, task: "T1", reason: "test-conflict", answer: null, time: "2026-01-02T00:02:00.000Z" }, // open stop (m9)
      { run: C, task: "T9", reason: "attempts", answer: "cancel", time: "2026-01-03T00:01:00.000Z" },
      { run: D, task: null, reason: "unknown", answer: null, time: null }, // open stop, no entry: AC-7
    ]);
  });

  it("metrics1 AC-7: a stop with no matching gate:limit entry has empty task and time, never a guess", () => {
    putRun(run(A, {
      steps: [
        { step: "implement:T1", start: t("00:00"), end: t("01:00") },
        { step: "gate:limit", start: t("05:00"), end: t("06:00") },
      ],
      // Older than the only gate:limit entry; the implement entry before it is not a gate:limit entry.
      gates: [limit(t("01:00"), "retry", "attempts"), limit(t("06:00"), "retry", "blocked")],
    }));
    putRun(run(B, { gates: [limit(t("01:00"), "raise")] })); // no step entries at all
    const rows = stopsRows(collectStats(dir, NOW).runs).map(view);
    expect(rows).toEqual([
      { run: A, task: null, reason: "attempts", answer: "retry", time: null },
      { run: A, task: "T1", reason: "blocked", answer: "retry", time: t("05:00") },
      { run: B, task: null, reason: "fuse", answer: "raise", time: null },
    ]);
    const text = toCsv(STOPS_COLUMNS, stopsRows(collectStats(dir, NOW).runs));
    expect(text.split("\n")[1]).toBe(`${METRICS_FORMAT},${A},,attempts,retry,`);
  });
});
