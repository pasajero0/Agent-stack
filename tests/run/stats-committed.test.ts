import { describe, expect, it } from "vitest";
import { driverTargetDefaults } from "../../src/claude/gates.js";
import { emptyRole } from "../../src/run/reports/stats/calls.js";
import type { RunStats } from "../../src/run/reports/stats/collect.js";
import { countRun } from "../../src/run/reports/stats/count.js";
import { buildFactory } from "../../src/run/reports/stats/factory.js";
import { buildNorm } from "../../src/run/reports/stats/norm.js";
import { buildSlo } from "../../src/run/reports/stats/slo.js";
import { runTime } from "../../src/run/reports/stats/time.js";
import type { CycleRecord, RunFile, StepTime } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-01T02:00:00Z");
const task = (id: string, commit: string | null): CycleRecord =>
  ({ id, taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit }) as CycleRecord;

function rs(n: number): RunStats {
  const steps = [
    { step: "implement:T1", start: "2026-01-01T00:00:00Z", end: "2026-01-01T01:00:00Z" },
    { step: "gate:accept", start: "2026-01-01T01:00:00Z", end: "2026-01-01T01:06:00Z" },
  ] as StepTime[];
  const f = {
    id: `r-20260101-0000${String(n).padStart(2, "0")}`, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [task("T1", "empty"), task("T2", "abc")], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 2, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps, estimateSec: null,
  } as unknown as RunFile;
  const calls = { roles: { scout: emptyRole(), clarify: emptyRole(), spec: emptyRole(), plan: emptyRole(), implement: emptyRole(), review: emptyRole() }, files: [], missing: 0, warnings: [] };
  return { run: f, status: "finished", count: countRun(f), calls, time: runTime(f, false, NOW) };
}

const runs = [rs(1), rs(2), rs(3)];

describe("task-1 committed task", () => {
  it("task-1: slo counts an empty-diff task as not committed", () => {
    expect(buildSlo(runs, driverTargetDefaults()).story.throughput.committed).toBe(3);
  });

  it("task-1: norm divides by committed tasks only", () => {
    // 2 dollars per run, one committed task each.
    expect(buildNorm(runs, "story").costPerTask?.median).toBe(2);
  });

  it("task-1: factory counts committed tasks the same way", () => {
    expect(buildFactory(runs, []).ownerMinPerChange.committed).toBe(3);
  });
});
