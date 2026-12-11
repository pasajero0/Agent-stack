import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { driverTargetDefaults } from "../../src/claude/gates.js";
import { emptyRole } from "../../src/run/reports/stats/calls.js";
import { collectStats, type RunStats, type ShownStatus, type Stats } from "../../src/run/reports/stats/collect.js";
import { countRun } from "../../src/run/reports/stats/count.js";
import { statsJson, statsText } from "../../src/run/reports/stats/format.js";
import { buildNorm } from "../../src/run/reports/stats/norm.js";
import { buildSloReport, buildSplits } from "../../src/run/reports/stats/slo.js";
import { runTime } from "../../src/run/reports/stats/time.js";
import type { RunFile, CycleRecord, StepTime } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-01T02:00:00Z");
const T = driverTargetDefaults();

function task(id: string, commit: string | null): CycleRecord {
  return { id, taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [], allowedChanges: [], pendingChanges: [], commit };
}

/** A finished run with one committed task, `min` minutes of work and `cost` dollars. */
function runFile(id: string, min: number, cost: number, commit: string | null = "abc"): RunFile {
  const steps = [{ step: "implement:T1", start: "2026-01-01T00:00:00Z", end: new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString() } as StepTime];
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [task("T1", commit)], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: cost, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps, estimateSec: null,
  } as RunFile;
}

function rs(id: string, min: number, cost: number, status: ShownStatus = "finished", commit: string | null = "abc"): RunStats {
  const f = runFile(id, min, cost, commit);
  const calls = { roles: { scout: emptyRole(), clarify: emptyRole(), spec: emptyRole(), plan: emptyRole(), implement: emptyRole(), review: emptyRole() }, files: [], missing: 0, warnings: [] };
  return { run: f, status, count: countRun(f), calls, time: runTime(f, false, NOW) };
}

// Minutes 1..5 and costs 1..5 dollars: median 3, band 2–4.
const id = (i: number): string => `r-20260101-0000${String(i).padStart(2, "0")}`;
const five = (lastMin: number, lastCost: number): RunStats[] => [
  rs(id(1), 1, 1), rs(id(2), 2, 2), rs(id(3), 3, 3), rs(id(4), 4, 4), rs(id(5), lastMin, lastCost),
];

describe("Q1 norm", () => {
  it("Q1: median and band of the last finished runs, newest inside", () => {
    // Values 1, 2, 3, 4, 3 sort to 1, 2, 3, 3, 4: median 3, band 2–3.
    const n = buildNorm(five(3, 3), "story");
    expect(n.runs).toBe(5);
    expect(n.workMinPerTask).toMatchObject({ median: 3, p25: 2, p75: 3, newest: "inside" });
    expect(n.costPerTask).toMatchObject({ median: 3, p25: 2, p75: 3, newest: "inside" });
  });

  it("Q1: newest above and below the band", () => {
    expect(buildNorm(five(9, 9), "story").workMinPerTask?.newest).toBe("above");
    expect(buildNorm(five(0.5, 0.01), "story").costPerTask?.newest).toBe("below");
  });

  it("Q1: fewer than 3 finished runs has no norm; other statuses do not count", () => {
    const runs = [rs(id(1), 1, 1), rs(id(2), 2, 2), rs(id(3), 3, 3, "cancelled")];
    const n = buildNorm(runs, "story");
    expect(n.runs).toBe(2);
    expect(n.workMinPerTask).toBeNull();
    expect(n.costPerTask).toBeNull();
  });

  it("Q1: uses only the last 10 finished runs", () => {
    const runs = Array.from({ length: 12 }, (_, i) => rs(id(i), i + 1, i + 1));
    const n = buildNorm(runs, "story");
    expect(n.runs).toBe(10);
    expect(n.costPerTask?.median).toBe(7.5);
  });

  it("Q1: text line and JSON carry the norm", () => {
    const dir = mkdtempSync(join(tmpdir(), "q1-norm-"));
    try {
      // Fixed run files on disk, read by the real collector.
      const mk = (files: RunFile[]): { s: Stats; report: ReturnType<typeof buildSloReport> } => {
        rmSync(join(dir, ".claude"), { recursive: true, force: true });
        for (const f of files) {
          const d = join(dir, ".claude", "tmp", "runs", f.id);
          mkdirSync(d, { recursive: true });
          writeFileSync(join(d, "run.json"), JSON.stringify({ ...f, names: "jira" }));
        }
        const s = collectStats(dir, NOW);
        return { s, report: buildSloReport(s.runs, T, buildSplits(dir, s.runs)) };
      };
      const full = mk([runFile(id(1), 1, 1), runFile(id(2), 2, 2), runFile(id(3), 3, 3), runFile(id(4), 4, 4), runFile(id(5), 9, 9)]);
      const text = statsText(full.s, full.report).join("\n");
      expect(text).toContain("norm (last 5 finished runs): work per committed task median 3.0 min (band 2.0 min–4.0 min) · newest above");
      expect(text).toContain("cost per committed task median $3.00 (band $2.00–$4.00) · newest above");
      const modes = (statsJson(full.s, full.report).slo as { modes: { story: { norm: unknown } } }).modes;
      expect(modes.story.norm).toEqual({
        runs: 5, enough: true,
        workMinPerTask: { median: 3, p25: 2, p75: 4, newest: "above" },
        costPerTask: { median: 3, p25: 2, p75: 4, newest: "above" },
      });
      const few = mk([runFile(id(1), 1, 1)]);
      expect(statsText(few.s, few.report).join("\n")).toContain("norm: no norm yet");
      const j = (statsJson(few.s, few.report).slo as { modes: { story: { norm: unknown } } }).modes;
      expect(j.story.norm).toEqual({ runs: 1, enough: false, workMinPerTask: null, costPerTask: null });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
