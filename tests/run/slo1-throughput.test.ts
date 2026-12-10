import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { driverTargetDefaults } from "../../src/claude/gates.js";
import { emptyRole } from "../../src/run/reports/stats/calls.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import type { RunStats, ShownStatus } from "../../src/run/reports/stats/collect.js";
import { countRun } from "../../src/run/reports/stats/count.js";
import { buildSlo } from "../../src/run/reports/stats/slo.js";
import { runTime } from "../../src/run/reports/stats/time.js";
import type { RunFile, CycleRecord, StepTime } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-01T00:10:00Z");
const T = driverTargetDefaults();
const e = (step: string, start: string, end: string | null): StepTime => ({ step, start, end }) as StepTime;
// 60 s of work, 120 s of waiting (the run builder of tests/run/stats-time.test.ts).
const STEPS = [e("implement:T1", "2026-01-01T00:00:00Z", "2026-01-01T00:01:00Z"), e("gate:accept", "2026-01-01T00:01:00Z", "2026-01-01T00:03:00Z")];
// 300 s of work, 0 s of waiting.
const STEPS_300 = [e("implement:T1", "2026-01-01T00:00:00Z", "2026-01-01T00:05:00Z")];

// Result objects as in tests/run/stats-calls.test.ts.
const OK_REVIEW = {
  type: "result", subtype: "success", is_error: false, num_turns: 2, total_cost_usd: 0.1,
  structured_output: { spec: "pass", quality: "pass", verifyProves: true, findings: [] },
};
const BAD_SCHEMA = { type: "result", subtype: "success", is_error: false, num_turns: 4, total_cost_usd: 0.4 };
const MAX_TURNS = { type: "result", subtype: "error_max_turns", is_error: true, num_turns: 60, total_cost_usd: 1 };
const rec = (result: unknown, exitCode: unknown = 0): unknown => ({ argv: ["claude"], exitCode, result });

function task(id: string, commit: string | null): CycleRecord {
  return { id, taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit };
}

function run(id: string, over: Partial<RunFile> = {}): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

const noCalls = (): RunStats["calls"] => ({
  roles: { scout: emptyRole(), clarify: emptyRole(), spec: emptyRole(), plan: emptyRole(), implement: emptyRole(), review: emptyRole() },
  files: [],
  missing: 0,
  warnings: [],
});

function rs(id: string, over: Partial<RunFile> = {}, status: ShownStatus = "finished"): RunStats {
  const f = run(id, over);
  return { run: f, status, count: countRun(f), calls: noCalls(), time: runTime(f, false, NOW) };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "slo1-throughput-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// The seed builder of tests/run/stats-scout.test.ts, with a run id and run fields.
function seed(id: string, over: Partial<RunFile>, files: Record<string, unknown>): void {
  const d = join(dir, ".claude", "tmp", "runs", id);
  mkdirSync(join(d, "calls"), { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...run(id, { calls: Object.keys(files).length, ...over }), names: "jira" }));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(d, "calls", name), JSON.stringify(body));
}

describe("slo1 throughput", () => {
  it("slo1 AC-4: per role calls, ok, okShare, schema and maxTurns from the call outcomes of the window runs", () => {
    seed("r-20261120-101500", {}, {
      "1-review.json": rec(OK_REVIEW),
      "2-plan.json": rec(BAD_SCHEMA),
      "3-implement.json": rec(MAX_TURNS),
      "4-review.json": rec("boom", 1),
    });
    seed("r-20261120-101600", { status: "cancelled" }, {
      "1-implement.json": rec(MAX_TURNS),
      "2-review.json": rec(OK_REVIEW),
    });
    const slo = buildSlo(collectStats(dir, NOW).runs, T);
    const roles = slo.story.roles;
    expect(Object.keys(roles)).toEqual(["scout", "clarify", "spec", "plan", "implement", "review"]);
    expect(roles.review).toEqual({ calls: 3, ok: 2, okShare: 2 / 3, schema: 0, maxTurns: 0 });
    expect(roles.plan).toEqual({ calls: 1, ok: 0, okShare: 0, schema: 1, maxTurns: 0 });
    expect(roles.implement).toEqual({ calls: 2, ok: 0, okShare: 0, schema: 0, maxTurns: 2 });
  });

  it("slo1 AC-4: calls of runs outside the window or of the other mode do not count", () => {
    seed("r-20261120-101500", { status: "waiting" }, { "1-review.json": rec(OK_REVIEW) });
    seed("r-20261120-101600", { mode: "task" }, { "1-implement.json": rec(MAX_TURNS) });
    seed("r-20261120-101700", {}, { "1-implement.json": rec(BAD_SCHEMA) });
    const slo = buildSlo(collectStats(dir, NOW).runs, T);
    expect(slo.story.roles.review).toEqual({ calls: 0, ok: 0, okShare: null, schema: 0, maxTurns: 0 });
    expect(slo.story.roles.implement).toEqual({ calls: 1, ok: 0, okShare: 0, schema: 1, maxTurns: 0 });
    expect(slo.task.roles.implement).toEqual({ calls: 1, ok: 0, okShare: 0, schema: 0, maxTurns: 1 });
    expect(slo.task.roles.review.okShare).toBeNull();
  });

  it("slo1 AC-5: tasks per hour, waited per run and estimate over the window runs with steps", () => {
    const a = rs("r1", { steps: STEPS, tasks: [task("T1", "c"), task("T2", null)], estimateSec: 90, costUsd: 3 });
    const b = rs("r2", { steps: STEPS_300, tasks: [task("T1", "c"), task("T2", "d")], estimateSec: 200 });
    const c = rs("r3", { steps: STEPS, tasks: [task("T1", "c")], costUsd: 1 });
    const block = buildSlo([a, b, c], T).story;
    const t = block.throughput;
    expect(t.committed).toBe(4);
    expect(t.workSec).toBe(420);
    // 4 tasks / (420 s / 3600) = 34.28… per hour.
    expect(t.tasksPerHour).toBeCloseTo(4 / (420 / 3600), 9);
    // (120 + 0 + 120) s / 3 runs.
    expect(t.waitSecPerRun).toBe(80);
    expect(t.runsWithoutTimes).toBe(0);
    // Only r1 and r2 have estimateSec: 90 + 200 against 60 + 300 work seconds.
    expect(t.estimate).toEqual({ runs: 2, estimateSec: 290, actualSec: 360 });
    // Cost per task is the cost-per-task measure: $4 over 5 started tasks.
    expect(block.measures.costPerTask.value).toBeCloseTo(4 / 5, 9);
  });

  it("slo1 AC-5: runs outside the window or of the other mode do not count in throughput", () => {
    const a = rs("r1", { steps: STEPS, tasks: [task("T1", "c")], estimateSec: 30 });
    const waiting = rs("r2", { status: "waiting", steps: STEPS_300, tasks: [task("T1", "c")], estimateSec: 99 }, "waiting");
    const running = rs("r3", { status: "running", steps: STEPS_300, tasks: [task("T1", "c")] }, "running");
    const small = rs("r4", { mode: "task", steps: STEPS_300, tasks: [task("T1", "c"), task("T2", "d")], estimateSec: 10 });
    const slo = buildSlo([a, waiting, running, small], T);
    expect(slo.story.throughput).toEqual({
      committed: 1, workSec: 60, tasksPerHour: 60, waitSecPerRun: 120, runsWithoutTimes: 0,
      estimate: { runs: 1, estimateSec: 30, actualSec: 60 },
    });
    expect(slo.task.throughput).toEqual({
      committed: 2, workSec: 300, tasksPerHour: 24, waitSecPerRun: 0, runsWithoutTimes: 0,
      estimate: { runs: 1, estimateSec: 10, actualSec: 300 },
    });
  });

  it("slo1 AC-12: a run without steps (an old run file) is left out of every time measure and counted", () => {
    const a = rs("r1", { steps: STEPS, tasks: [task("T1", "c")] });
    const old = rs("r2", { steps: undefined as unknown as StepTime[], tasks: [task("T1", "c"), task("T2", "d")], estimateSec: 50 });
    const empty = rs("r3", { steps: [], tasks: [task("T1", "c")], estimateSec: 70 });
    const t = buildSlo([a, old, empty], T).story.throughput;
    expect(t.runsWithoutTimes).toBe(2);
    expect(t.committed).toBe(1);
    expect(t.workSec).toBe(60);
    expect(t.tasksPerHour).toBe(60);
    expect(t.waitSecPerRun).toBe(120);
  });

  it("slo1 AC-12: no window run with steps gives null tasksPerHour and waitSecPerRun", () => {
    const old = rs("r1", { steps: undefined as unknown as StepTime[], tasks: [task("T1", "c")], estimateSec: 40 });
    const t = buildSlo([old, rs("r2", { steps: [] })], T).story.throughput;
    expect(t.tasksPerHour).toBeNull();
    expect(t.waitSecPerRun).toBeNull();
    expect(t.runsWithoutTimes).toBe(2);
    expect(t.committed).toBe(0);
    expect(t.workSec).toBe(0);
  });

  it("slo1 AC-12: no window run with both steps and estimateSec gives a null estimate", () => {
    const withSteps = rs("r1", { steps: STEPS, tasks: [task("T1", "c")] });
    const estimateOnly = rs("r2", { steps: [], estimateSec: 50 });
    const t = buildSlo([withSteps, estimateOnly], T).story.throughput;
    expect(t.estimate).toBeNull();
    expect(t.tasksPerHour).toBe(60);
  });
});
