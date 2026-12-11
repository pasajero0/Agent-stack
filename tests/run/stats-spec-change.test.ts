import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { statsRun } from "../../src/run/reports/stats/run.js";
import { countRun, sumCounts } from "../../src/run/reports/stats/count.js";
import type { GateRecord, RunFile, StepTime } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-01T00:10:00Z");
const A = "r-20261120-101500";
const B = "r-20261121-083000";
const C = "r-20261122-090000";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "stats-spec-change-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(id: string, over: Partial<RunFile> = {}): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "branch", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

const gate = (decision: string, g = "gate:spec-approve"): GateRecord => ({ gate: g, at: "2026-11-20T10:00:00.000Z", decision, comment: null });
const step = (name: string, start: string, end: string | null): StepTime => ({ step: name as StepTime["step"], start, end });
const at = (hm: string): string => `2026-11-20T${hm}:00.000Z`;

function put(r: RunFile): void {
  const d = join(dir, ".claude", "tmp", "runs", r.id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...r, names: "jira" }));
}

async function out(json: boolean): Promise<string[]> {
  const lines: string[] = [];
  expect(await statsRun({ projectDir: dir, out: (l) => lines.push(l), json, now: NOW })).toBe(0);
  return lines;
}

/** A: one change, `p` at 10:00, the next sub-task at 10:07. B: a change cancelled at the change card. C: no change. */
function seed(): void {
  put(run(A, {
    gates: [gate("approve"), gate("replan")],
    steps: [
      step("plan", at("09:00"), at("09:10")),
      step("gate:spec-approve", at("10:00"), at("10:01")),
      step("plan", at("10:01"), at("10:05")),
      step("implement:T3", at("10:07"), at("10:20")),
    ],
  }));
  put(run(B, { status: "cancelled", gates: [gate("approve"), gate("cancel")] }));
  put(run(C, { gates: [gate("approve")] }));
}

describe("replan1 stats: spec change", () => {
  it("replan1 AC-8: a run with a change cancelled at the change card counts 1 cancelled", () => {
    const c = countRun(run(B, { status: "cancelled", gates: [gate("approve"), gate("cancel")] }));
    expect(c.specChange.records).toBe(1);
    expect(c.specChange.cancelledAfter).toBe(1);
  });

  it("replan1 AC-8: a cancelled run without a change counts 0 cancelled; records start after the first approve", () => {
    const c = countRun(run(B, { status: "cancelled", gates: [gate("approve"), gate("approve", "gate:plan-approve")] }));
    expect(c.specChange).toEqual({ records: 0, cancelledAfter: 0, toNextSubTaskSec: [] });
    expect(countRun(run(B, { gates: [gate("reject"), gate("approve")] })).specChange.records).toBe(0);
  });

  it("replan1 AC-8: a run with `p` at 10:00 and the next implement:T3 at 10:07 counts one wait of 420 s", () => {
    const c = countRun(run(A, {
      gates: [gate("approve"), gate("replan")],
      steps: [
        step("plan", at("09:00"), at("09:10")),
        step("gate:spec-approve", at("10:00"), at("10:01")),
        step("implement:T3", at("10:07"), at("10:20")),
      ],
    }));
    expect(c.specChange.toNextSubTaskSec).toEqual([420]);
  });

  it("replan1 AC-8: the first gate:spec-approve (before the first plan) and a wait with no later implement are not counted", () => {
    const c = countRun(run(A, {
      steps: [
        step("gate:spec-approve", at("08:00"), at("08:05")),
        step("plan", at("09:00"), at("09:10")),
        step("implement:T1", at("09:20"), at("09:30")),
        step("gate:spec-approve", at("10:00"), null),
      ],
    }));
    expect(c.specChange.toNextSubTaskSec).toEqual([]);
  });

  it("replan1 AC-8: sumCounts adds records and cancelled runs and joins the waits", () => {
    const a = countRun(run(A, { gates: [gate("approve"), gate("replan"), gate("approve")], steps: [step("plan", at("09:00"), at("09:01")), step("gate:spec-approve", at("10:00"), at("10:01")), step("implement:T3", at("10:07"), null)] }));
    const b = countRun(run(B, { status: "cancelled", gates: [gate("approve"), gate("cancel")] }));
    const s = sumCounts([a, b]).specChange;
    expect(s.records).toBe(3);
    expect(s.cancelledAfter).toBe(1);
    expect(s.toNextSubTaskSec).toEqual([420]);
  });

  it("replan1 AC-8: the totals text has the spec changes line right after 'deferred tasks:'", async () => {
    seed();
    const l = await out(false);
    const i = l.findIndex((x) => x.startsWith("  deferred tasks:"));
    expect(i).toBeGreaterThan(0);
    expect(l[i + 1]).toBe("  spec changes: runs 2 · cancelled after a change 1 · edit to next sub-task 1 (median 7:00)");
  });

  it("replan1 AC-8: with no wait the median is —", async () => {
    put(run(C, { gates: [gate("approve")] }));
    const l = await out(false);
    expect(l).toContain("  spec changes: runs 0 · cancelled after a change 0 · edit to next sub-task 0 (median —)");
  });

  it("replan1 AC-8: --json is version 6 with specChange per run and in the totals", async () => {
    seed();
    const j = JSON.parse((await out(true))[0] ?? "");
    expect(j.version).toBe(6);
    expect(j.runs[0].specChange).toEqual({ records: 1, cancelledAfter: 0, toNextSubTaskSec: [420] });
    expect(j.runs[1].specChange).toEqual({ records: 1, cancelledAfter: 1, toNextSubTaskSec: [] });
    expect(j.runs[2].specChange).toEqual({ records: 0, cancelledAfter: 0, toNextSubTaskSec: [] });
    expect(j.totals.specChange).toEqual({ runs: 2, cancelledAfter: 1, toNextSubTask: { count: 1, medianSec: 420 } });
  });

  it("replan1 AC-8: --json medianSec is null when no wait was counted", async () => {
    put(run(C, { gates: [gate("approve")] }));
    const j = JSON.parse((await out(true))[0] ?? "");
    expect(j.totals.specChange).toEqual({ runs: 0, cancelledAfter: 0, toNextSubTask: { count: 0, medianSec: null } });
  });
});
