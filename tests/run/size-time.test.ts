import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { statsRun } from "../../src/run/reports/stats/run.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-02-01T00:00:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "size-time-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const id = (i: number): string => `r-20260101-0000${String(i).padStart(2, "0")}`;

/** A run whose tasks each take `min` work minutes and are committed unless `commit` says otherwise. */
function putRun(n: number, tasks: Array<{ id: string; min: number; commit?: string | null }>, over: Partial<RunFile> = {}): void {
  let at = Date.UTC(2026, 0, 1);
  const steps = tasks.map((t) => {
    const start = new Date(at).toISOString();
    at += t.min * 60_000;
    return { step: `implement:${t.id}`, start, end: new Date(at).toISOString() };
  });
  const body = {
    id: id(n), description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: "st", stagePrefill: null,
    size: null, branch: "b", baseCommit: null, createdBranches: [], gates: [], answers: [], humanDecisions: [],
    costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps, estimateSec: null,
    tasks: tasks.map((t) => ({
      id: t.id, taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [],
      allowedChanges: [], pendingChanges: [], commit: t.commit === undefined ? "abc" : t.commit,
    })),
    ...over,
  };
  const d = join(dir, ".claude", "tmp", "runs", id(n));
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...body, names: "jira" }));
}

function putPlan(stage: string, tiers: Record<string, string>): void {
  const d = join(dir, ".claude", "tmp", stage);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "subtasks.json"), JSON.stringify({ stage, tasks: Object.entries(tiers).map(([i, tier]) => ({ id: i, tier })) }));
}

function putTargets(driverTargets: Record<string, number>): void {
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ driverTargets }));
}

async function stats(json: boolean): Promise<string[]> {
  const lines: string[] = [];
  await statsRun({ projectDir: dir, json, now: NOW, out: (l) => lines.push(l) });
  return lines;
}

/** The line right under the norm line of `mode`. */
async function timeLine(mode: string): Promise<string | undefined> {
  const l = await stats(false);
  const head = l.findIndex((x) => x.startsWith(`driver SLO · ${mode} ·`));
  const norm = l.findIndex((x, i) => i > head && x.startsWith("  norm"));
  return l[norm + 1];
}

async function sizeTime(mode: string): Promise<unknown> {
  const j = JSON.parse((await stats(true))[0] ?? "") as { slo: { modes: Record<string, { sizeTime: unknown }> } };
  return j.slo.modes[mode]?.sizeTime;
}

describe("size time", () => {
  it("fix-1 AC-2: size time does not count an empty commit", async () => {
    putPlan("st", { A: "S", B: "S" });
    putRun(1, [{ id: "A", min: 4 }, { id: "B", min: 30, commit: "empty" }]);
    expect(await sizeTime("story")).toMatchObject({ S: { tasks: 1, medianMin: 4 } });
  });

  it("size time: a story takes the size from the plan tier; median, target and verdict per size", async () => {
    putPlan("st", { A: "S", B: "S", C: "S", D: "L" });
    putRun(1, [{ id: "A", min: 4 }, { id: "B", min: 6 }, { id: "C", min: 30 }, { id: "D", min: 25 }]);
    putTargets({ workMinPerTaskS: 6, workMinPerTaskL: 22.5 });
    expect(await timeLine("story")).toBe(
      "  time per committed task: S 6.0 min (3 tasks, target ≤ 6 min, ok) · M — (target ≤ 20 min) · L 25.0 min (1 task, target ≤ 22.5 min, above target) · unknown —",
    );
    expect(await sizeTime("story")).toEqual({
      S: { tasks: 3, medianMin: 6, targetMin: 6, verdict: "ok" },
      M: { tasks: 0, medianMin: null, targetMin: 20, verdict: null },
      L: { tasks: 1, medianMin: 25, targetMin: 22.5, verdict: "above target" },
      unknown: { tasks: 0, medianMin: null },
    });
  });

  it("size time: a task run takes the size from the run's cell; with no cell it is unknown", async () => {
    putRun(1, [{ id: "task-1", min: 10 }], { mode: "task", stage: null, cell: "S·high" });
    putRun(2, [{ id: "task-1", min: 21 }], { mode: "task", stage: null, cell: null });
    expect(await timeLine("task")).toBe(
      "  time per committed task: S 10.0 min (1 task, target ≤ 20 min, ok) · M — (target ≤ 20 min) · L — (target ≤ 20 min) · unknown 21.0 min (1 task)",
    );
  });

  it("size time: a missing or broken plan, or an id not in it, counts under unknown", async () => {
    putRun(1, [{ id: "A", min: 2 }], { stage: "gone" });
    mkdirSync(join(dir, ".claude", "tmp", "bad"), { recursive: true });
    writeFileSync(join(dir, ".claude", "tmp", "bad", "subtasks.json"), "{not json");
    putRun(2, [{ id: "A", min: 4 }], { stage: "bad" });
    putPlan("st", { A: "M" });
    putRun(3, [{ id: "A", min: 8 }, { id: "fix-1", min: 6 }]);
    expect(await sizeTime("story")).toMatchObject({ M: { tasks: 1, medianMin: 8 }, unknown: { tasks: 3, medianMin: 4 } });
  });

  it("size time: only committed tasks of the last 10 finished runs of the mode count", async () => {
    putPlan("st", { A: "M", B: "M" });
    putRun(0, [{ id: "A", min: 500 }]); // older than the window
    for (let n = 1; n <= 10; n++) putRun(n, [{ id: "A", min: n }, { id: "B", min: 300, commit: null }]);
    putRun(11, [{ id: "A", min: 400 }], { status: "cancelled" });
    expect(await sizeTime("story")).toMatchObject({ M: { tasks: 10, medianMin: 5.5 }, unknown: { tasks: 0 } });
  });

  it("size time: a run without step times adds no task", async () => {
    putPlan("st", { A: "M" });
    putRun(1, [{ id: "A", min: 1 }], { steps: [] });
    expect(await sizeTime("story")).toMatchObject({ M: { tasks: 0, medianMin: null, verdict: null } });
  });
});
