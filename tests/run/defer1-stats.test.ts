import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { statsRun } from "../../src/run/reports/stats/run.js";
import { countRun, sumCounts } from "../../src/run/reports/stats/count.js";
import type { Deferred, RunFile, CycleRecord } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-01T00:10:00Z");
const A = "r-20261120-101500";
const B = "r-20261121-083000";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "defer1-stats-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function task(id: string, deferred?: Deferred): CycleRecord {
  return {
    id, taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [],
    allowedChanges: [], pendingChanges: [], commit: null, ...(deferred ? { deferred } : {}),
  };
}

const def = (limitReason: Deferred["limitReason"]): Deferred => ({ reason: "r", limitReason, at: "2026-01-01T00:00:00Z", patch: null });

function run(id: string, tasks: CycleRecord[]): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks, createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null,
  } as RunFile;
}

function put(r: RunFile): void {
  const d = join(dir, ".claude", "tmp", "runs", r.id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...r, names: "jira" }));
}

function seed(): void {
  put(run(A, [task("T1", def("attempts")), task("T2", def("blocked")), task("T3", def("blocked"))]));
  put(run(B, [task("T1")]));
}

async function out(json: boolean): Promise<string[]> {
  const lines: string[] = [];
  expect(await statsRun({ projectDir: dir, out: (l) => lines.push(l), json, now: NOW })).toBe(0);
  return lines;
}

describe("defer1 stats", () => {
  it("defer1 AC-6: countRun counts deferred tasks per reason", () => {
    const c = countRun(run(A, [task("T1", def("attempts")), task("T2", def("attempts")), task("T3", def("review-loop")), task("T4")]));
    expect(c.deferred).toEqual({ total: 3, byReason: { attempts: 2, blocked: 0, "review-loop": 1 } });
  });

  it("defer1 AC-12: a run without deferred tasks counts 0", () => {
    const c = countRun(run(A, [task("T1")]));
    expect(c.deferred).toEqual({ total: 0, byReason: { attempts: 0, blocked: 0, "review-loop": 0 } });
  });

  it("defer1 AC-6: sumCounts adds the deferred counts", () => {
    const a = countRun(run(A, [task("T1", def("blocked"))]));
    const b = countRun(run(B, [task("T2", def("attempts")), task("T3", def("blocked"))]));
    expect(sumCounts([a, b]).deferred).toEqual({ total: 3, byReason: { attempts: 1, blocked: 2, "review-loop": 0 } });
  });

  it("defer1 AC-6: the totals text has the deferred line right after 'limit stops:'", async () => {
    seed();
    const l = await out(false);
    const i = l.findIndex((x) => x.startsWith("  limit stops:"));
    expect(i).toBeGreaterThan(0);
    expect(l[i + 1]).toBe("  deferred tasks: 3 (attempts 1 · blocked 2 · review-loop 0)");
  });

  it("defer1 AC-6: --json is version 6 with deferred per run and in the totals", async () => {
    seed();
    const j = JSON.parse((await out(true))[0] ?? "");
    expect(j.version).toBe(6);
    expect(j.runs[0].deferred).toEqual({ total: 3, byReason: { attempts: 1, blocked: 2, "review-loop": 0 } });
    expect(j.runs[1].deferred).toEqual({ total: 0, byReason: { attempts: 0, blocked: 0, "review-loop": 0 } });
    expect(j.totals.deferred).toEqual({ total: 3, byReason: { attempts: 1, blocked: 2, "review-loop": 0 } });
  });

  it("defer1 AC-12: an old run file without deferred loads and counts 0 in the text", async () => {
    put(run(B, [task("T1")]));
    const l = await out(false);
    expect(l).toContain("  deferred tasks: 0 (attempts 0 · blocked 0 · review-loop 0)");
  });

  it("defer1 AC-12: a malformed deferred field is skipped with 'run.json is malformed: <field>'", async () => {
    const r = run(A, [task("T1")]);
    (r.tasks[0] as unknown as Record<string, unknown>)["deferred"] = "oops";
    put(r);
    const l = await out(false);
    expect(l.some((x) => x.startsWith(`skipped: ${A} — run.json is malformed: `) && x.includes("deferred"))).toBe(true);
  });
});
