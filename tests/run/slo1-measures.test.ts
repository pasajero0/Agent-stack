import { describe, expect, it } from "vitest";
import { driverTargetDefaults } from "../../src/claude/gates.js";
import { countRun } from "../../src/run/reports/stats/count.js";
import type { RunStats, ShownStatus } from "../../src/run/reports/stats/collect.js";
import { buildSlo } from "../../src/run/reports/stats/slo.js";
import type { GateRecord, Mode, RunFile, CycleRecord } from "../../src/run/core/types/types.js";

function task(id: string, attempts: number, commit: string | null): CycleRecord {
  return { id, taskBase: null, attempts, blockingCount: null, lastFeedback: null, checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit };
}

function gate(g: string, decision: string, extra: Partial<GateRecord> = {}): GateRecord {
  return { gate: g, at: "2026-01-01T00:00:00Z", decision, comment: null, ...extra };
}

function run(over: Partial<RunFile> = {}): RunFile {
  return {
    id: "r1",
    description: "d",
    mode: "story",
    specFlow: "merge",
    specApproved: null,
    status: "finished",
    next: "gate:accept",
    returnTo: null,
    limitReason: null,
    proposal: null,
    stage: null,
    stagePrefill: null,
    size: null,
    branch: "b",
    baseCommit: null,
    tasks: [],
    createdBranches: [],
    gates: [],
    answers: [],
    humanDecisions: [],
    costUsd: 0,
    costUnknownCalls: 0,
    calls: 0,
    fuse: "off",
    card: null,
    steps: [],
    estimateSec: null,
    ...over,
  };
}

function rs(id: string, status: ShownStatus, over: Partial<RunFile> = {}): RunStats {
  const f = run({ id, ...over });
  // Only run and count are read by buildSlo.
  return { run: f, status, count: countRun(f) } as unknown as RunStats;
}

const good = (id: string, mode: Mode = "story", over: Partial<RunFile> = {}): RunStats =>
  rs(id, "finished", { mode, tasks: [task("T1", 1, "c")], costUsd: 1, ...over });

const ids = (n: number, from = 1): string[] => Array.from({ length: n }, (_, i) => `run-${String(from + i).padStart(3, "0")}`);
const T = driverTargetDefaults();

describe("slo1 measures", () => {
  it("slo1 AC-2: all ok gives five ok verdicts and a budget that is not spent", () => {
    const slo = buildSlo(ids(20).map((i) => good(i)), T);
    const m = slo.story.measures;
    expect(m.firstPass).toMatchObject({ value: 1, of: 20, verdict: "ok" });
    expect(m.finished).toMatchObject({ value: 1, of: 20, verdict: "ok" });
    expect(m.noStop).toMatchObject({ value: 1, of: 20, verdict: "ok" });
    expect(m.attemptsPerTask).toMatchObject({ value: 1, of: 20, verdict: "ok" });
    expect(m.costPerTask).toMatchObject({ value: 1, of: 20, verdict: "ok" });
    expect(slo.story.budget).toEqual({ below: [], spent: false, basedOn: 20 });
  });

  it("slo1 AC-2: one measure below is listed in the budget in measure order", () => {
    const runs = ids(20).map((i) => good(i, "story", { costUsd: 3 }));
    const slo = buildSlo(runs, T);
    expect(slo.story.measures.costPerTask).toMatchObject({ value: 3, verdict: "below" });
    expect(slo.story.budget.below).toEqual(["costPerTask"]);
    expect(slo.story.budget.spent).toBe(true);
  });

  it("slo1 AC-2: counts are summed before dividing", () => {
    const a = good("run-001", "story", { tasks: [task("T1", 1, "c")] });
    const b = good("run-002", "story", { tasks: [task("T1", 2, "c"), task("T2", 2, "c"), task("T3", 2, "c"), task("T4", 2, "c")] });
    const m = buildSlo([a, b], T).story.measures;
    expect(m.firstPass.value).toBeCloseTo(0.2);
    expect(m.firstPass.verdict).toBe("below");
    expect(m.attemptsPerTask.value).toBeCloseTo(1.8);
  });

  it("slo1 AC-2: the verdict uses the exact value, at the target it is ok", () => {
    // 3 of 4 first pass = 0.75 = target; attempts 1.3 exactly is not reachable, so check >= on firstPass
    const runs = [
      good("run-001", "story", { tasks: [task("T1", 1, "c"), task("T2", 1, "c"), task("T3", 1, "c"), task("T4", 2, "c")] }),
    ];
    expect(buildSlo(runs, T).story.measures.firstPass).toMatchObject({ value: 0.75, verdict: "ok" });
    expect(buildSlo(runs, { ...T, firstPass: 0.76 }).story.measures.firstPass.verdict).toBe("below");
  });

  it("slo1 AC-2: without a stop counts runs with no limit stop, open stop included", () => {
    const stopped = good("run-001", "story", { gates: [gate("gate:limit", "retry", { reason: "decision" })] });
    const open = rs("run-002", "interrupted", { next: "gate:limit", limitReason: "blocked", tasks: [task("T1", 1, "c")] });
    const clean = good("run-003");
    const m = buildSlo([stopped, open, clean], T).story.measures;
    expect(m.noStop).toMatchObject({ of: 3, verdict: "below" });
    expect(m.noStop.value).toBeCloseTo(1 / 3);
  });

  it("slo1 AC-1: the window is the last 20 runs by run id, a mode never counts in the other", () => {
    const old = ids(5).map((i) => rs(i, "cancelled", { mode: "story" })); // would lower finished
    const recent = ids(20, 6).map((i) => good(i));
    const small = ids(3, 100).map((i) => good(i, "task"));
    const slo = buildSlo([...recent, ...small, ...old], T);
    expect(slo.story.runs).toBe(20);
    expect(slo.story.measures.finished).toMatchObject({ value: 1, of: 20 });
    expect(slo.task.runs).toBe(3);
  });

  it("slo1 AC-1: running and waiting runs are left out; interrupted counts as not finished", () => {
    const runs = [
      good("run-001"),
      rs("run-002", "running"),
      rs("run-003", "waiting"),
      rs("run-004", "interrupted", { tasks: [task("T1", 1, "c")] }),
      rs("run-005", "cancelled"),
    ];
    const slo = buildSlo(runs, T);
    expect(slo.story.runs).toBe(3);
    expect(slo.story.measures.finished.of).toBe(3);
    expect(slo.story.measures.finished.value).toBeCloseTo(1 / 3);
  });

  it("slo1 AC-14: fewer than 20 runs are judged as usual and the budget says on how many", () => {
    const slo = buildSlo(ids(5).map((i) => good(i)), T);
    expect(slo.story.runs).toBe(5);
    expect(slo.story.budget).toMatchObject({ spent: false, basedOn: 5 });
    expect(slo.story.measures.firstPass.verdict).toBe("ok");
  });

  it("slo1 AC-11: no started task gives null value and verdict, left out of the budget", () => {
    const slo = buildSlo([rs("run-001", "cancelled", { tasks: [task("T1", 0, null)] })], T);
    const m = slo.story.measures;
    for (const k of ["firstPass", "attemptsPerTask", "costPerTask"] as const) {
      expect(m[k]).toMatchObject({ value: null, of: 0, verdict: null });
    }
    expect(m.finished.verdict).toBe("below");
    expect(slo.story.budget.below).toEqual(["finished"]);
  });

  it("slo1 AC-11: a mode with no window runs has spent null", () => {
    const slo = buildSlo([good("run-001")], T);
    expect(slo.task.runs).toBe(0);
    expect(slo.task.budget.spent).toBeNull();
    expect(slo.task.budget.basedOn).toBe(0);
    expect(slo.task.measures.finished).toMatchObject({ value: null, verdict: null });
    expect(buildSlo([], T).story.budget.spent).toBeNull();
  });

  it("slo1 AC-13: unknown cost calls are summed and the known cost is still judged", () => {
    const runs = [good("run-001", "story", { costUnknownCalls: 2, costUsd: 3 }), good("run-002", "story", { costUnknownCalls: 1, costUsd: 1 })];
    const c = buildSlo(runs, T).story.measures.costPerTask;
    expect(c.costUnknownCalls).toBe(3);
    expect(c.value).toBe(2);
    expect(c.verdict).toBe("ok");
    expect(buildSlo(runs, { ...T, costPerTask: 1.5 }).story.measures.costPerTask.verdict).toBe("below");
  });
});
