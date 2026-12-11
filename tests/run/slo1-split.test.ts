import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { stepsRows } from "../../src/run/reports/metrics/steps-table.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { windowRuns } from "../../src/run/reports/stats/slo.js";
import { buildSplit, STEP_KINDS } from "../../src/run/reports/stats/split.js";
import type { RunFile, StepTime } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-01T01:00:00Z");
const at = (m: number, s = 0): string => `2026-01-01T00:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}Z`;
const e = (step: string, start: string, end: string | null): StepTime => ({ step, start, end }) as StepTime;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "slo1-split-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function runFile(id: string, over: Partial<RunFile>): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

const result = (cost?: number): unknown => ({ argv: ["claude"], exitCode: 0, result: { type: "result", ...(cost === undefined ? {} : { total_cost_usd: cost }) } });

interface Seed {
  over: Partial<RunFile>;
  /** call file name → body (a string is written as it is). */
  files?: Record<string, unknown>;
  /** head lines: [time, call number]; null log means no progress.log. */
  heads?: [string, number][] | null;
}

function seed(short: string, s: Seed): void {
  // "r-1" becomes a valid run id: r-20261120-10150<n>.
  const id = `r-20261120-10150${short.slice(2)}`;
  const d =join(dir, ".claude", "tmp", "runs", id);
  mkdirSync(join(d, "calls"), { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...runFile(id, s.over), names: "jira" }));
  for (const [name, body] of Object.entries(s.files ?? {})) writeFileSync(join(d, "calls", name), typeof body === "string" ? body : JSON.stringify(body));
  if (s.heads !== null) {
    const lines = (s.heads ?? []).map(([t, n]) => `${t}\tstep\t-> role · call ${n}/9 ...`);
    writeFileSync(join(d, "progress.log"), lines.join("\n") + "\n");
  }
}

const windowOf = () => windowRuns(collectStats(dir, NOW).runs, "story");

const STEPS_A = [
  e("spec", at(0), at(1)),
  e("plan", at(1), at(3)),
  e("implement:T1", at(3), at(5)),
  e("checks:T1", at(5), at(6)),
  e("review:T1", at(6), at(7)),
  e("implement:T1", at(7), at(9)),
  e("gate:accept", at(9), at(11)),
  e("implement:fix-1", at(11), at(12)),
  e("scout", at(12), at(13)),
];
const HEADS_A: [string, number][] = [
  [at(0, 30), 1], [at(2), 2], [at(4), 3], [at(6, 30), 4], [at(8), 5], [at(10), 6], [at(11, 30), 7],
];
const FILES_A: Record<string, unknown> = {
  "1-spec.json": result(0.1), "2-plan.json": result(0.2), "3-implement.json": result(0.3), "4-review.json": result(0.4),
  "5-implement.json": result(0.5), "6-implement.json": result(0.6), "7-implement.json": result(0.7), "8-scout.json": result(0.8),
};

describe("slo1 split", () => {
  it("slo1 AC-6: seconds and cost per step kind; gate-linked and unlinked known cost go to notLinked", () => {
    seed("r-1", { over: { steps: STEPS_A, calls: 8 }, files: FILES_A, heads: HEADS_A });
    const { split } = buildSplit(dir, windowOf());
    expect(Object.keys(split.byKind)).toEqual([...STEP_KINDS]);
    const sec = Object.fromEntries(STEP_KINDS.map((k) => [k, split.byKind[k].workSec]));
    expect(sec).toEqual({ spec: 60, plan: 120, implement: 300, checks: 60, "base-check": 0, review: 60, other: 60 });
    expect(Object.values(sec).reduce((a, b) => a + b, 0)).toBe(660);
    const cost = (k: (typeof STEP_KINDS)[number]): number | null => split.byKind[k].costUsd;
    expect(cost("spec")).toBeCloseTo(0.1, 9);
    expect(cost("plan")).toBeCloseTo(0.2, 9);
    expect(cost("implement")).toBeCloseTo(1.5, 9);
    expect(cost("review")).toBeCloseTo(0.4, 9);
    expect(cost("checks")).toBe(0);
    expect(cost("other")).toBe(0);
    // call 6 on the gate entry (0.6) and call 8 with no link (0.8)
    expect(split.notLinkedCostUsd).toBeCloseTo(1.4, 9);
    expect(split.costUnknownCalls).toBe(0);
    expect(split.runsUnknownSplit).toBe(0);
  });

  it("slo1 AC-6: an open entry counts 0 seconds; the seven kinds add up to the work time of the run", () => {
    const steps = [e("implement:T1", at(0), at(1)), e("checks:T1", at(1), null)];
    seed("r-1", { over: { steps, status: "cancelled" }, heads: [] });
    const w = windowOf();
    const { split } = buildSplit(dir, w);
    const total = STEP_KINDS.reduce((s, k) => s + split.byKind[k].workSec, 0);
    expect(split.byKind.checks.workSec).toBe(0);
    expect(total).toBe(w[0]?.time.workSec);
    expect(total).toBe(60);
  });

  it("slo1 AC-6: the per-kind call sets and known costs agree with stepsRows of steps.csv", () => {
    seed("r-1", { over: { steps: STEPS_A, calls: 8 }, files: FILES_A, heads: HEADS_A });
    const w = windowOf();
    const rows = stepsRows(dir, w);
    const kindOf = (step: string): string => (step.startsWith("gate:") ? "gate" : (STEP_KINDS as readonly string[]).includes(step.split(":")[0] as string) ? (step.split(":")[0] as string) : "other");
    const byKind = new Map<string, number>();
    let gateCost = 0;
    for (const r of rows) {
      const k = kindOf(String(r[3]));
      const c = Number(r[8]);
      if (k === "gate") gateCost += c;
      else byKind.set(k, (byKind.get(k) ?? 0) + c);
    }
    const { split } = buildSplit(dir, w);
    for (const k of STEP_KINDS) expect(split.byKind[k].costUsd).toBeCloseTo(byKind.get(k) ?? 0, 9);
    expect(gateCost).toBeCloseTo(0.6, 9);
    // the calls steps.csv counts: 7 linked, 1 of them on the gate entry
    expect(rows.reduce((s, r) => s + Number(r[7]), 0)).toBe(7);
  });

  it("slo1 AC-7: rework is each entry from the second implement of a task on, and every entry of a fix task", () => {
    seed("r-1", { over: { steps: STEPS_A, calls: 8 }, files: FILES_A, heads: HEADS_A });
    const { rework } = buildSplit(dir, windowOf());
    // second implement:T1 (120 s) + implement:F1 (60 s); work time 660 s
    expect(rework.workSec).toBe(180);
    expect(rework.workShare).toBeCloseTo(180 / 660, 9);
    // calls 5 (0.5) and 7 (0.7) of the 2.2 linked to step kinds
    expect(rework.costUsd).toBeCloseTo(1.2, 9);
    expect(rework.costShare).toBeCloseTo(1.2 / 2.2, 9);
  });

  it("slo1 AC-7: a later checks entry of a task after its second implement is rework; one implement is not", () => {
    const steps = [
      e("implement:T1", at(0), at(1)), e("checks:T1", at(1), at(2)),
      e("implement:T1", at(2), at(3)), e("checks:T1", at(3), at(5)),
    ];
    seed("r-1", { over: { steps } , heads: [] });
    const { rework } = buildSplit(dir, windowOf());
    expect(rework.workSec).toBe(180);
    expect(rework.workShare).toBeCloseTo(180 / 300, 9);
  });

  it("slo1 AC-7: null shares when nothing to divide", () => {
    seed("r-1", { over: { steps: [e("implement:T1", at(0), at(0))] }, heads: [] });
    const { rework } = buildSplit(dir, windowOf());
    expect(rework.workSec).toBe(0);
    expect(rework.workShare).toBeNull();
    expect(rework.costShare).toBeNull();
  });

  it("slo1 AC-12: a run without steps or without a readable progress.log is an unknown split; its calls count nowhere", () => {
    seed("r-1", { over: { steps: STEPS_A, calls: 8 }, files: FILES_A, heads: HEADS_A });
    seed("r-2", { over: { steps: [], calls: 1 }, files: { "1-spec.json": result(5) }, heads: [] });
    seed("r-3", { over: { steps: [e("spec", at(0), at(1))], calls: 1 }, files: { "1-spec.json": result(7), "2-plan.json": "{" }, heads: null });
    const { split, rework } = buildSplit(dir, windowOf());
    expect(split.runsUnknownSplit).toBe(2);
    expect(split.byKind.spec.costUsd).toBeCloseTo(0.1, 9);
    expect(split.notLinkedCostUsd).toBeCloseTo(1.4, 9);
    expect(split.costUnknownCalls).toBe(0);
    // r-3 has steps, so its 60 s of spec time still counts as work time
    expect(split.byKind.spec.workSec).toBe(120);
    expect(rework.workShare).toBeCloseTo(180 / 720, 9);
    expect(rework.costShare).toBeCloseTo(1.2 / 2.2, 9);
  });

  it("slo1 AC-12: every window run unknown gives null costs and a null rework cost", () => {
    seed("r-1", { over: { steps: [], calls: 1 }, files: { "1-spec.json": result(5) }, heads: [] });
    seed("r-2", { over: { steps: [e("spec", at(0), at(1))], calls: 1 }, files: { "1-spec.json": result(7) }, heads: null });
    const { split, rework } = buildSplit(dir, windowOf());
    expect(split.runsUnknownSplit).toBe(2);
    for (const k of STEP_KINDS) expect(split.byKind[k].costUsd).toBeNull();
    expect(split.notLinkedCostUsd).toBeNull();
    expect(rework.costUsd).toBeNull();
    expect(rework.costShare).toBeNull();
    expect(split.costUnknownCalls).toBe(0);
  });

  it("slo1 AC-13: a call 1..calls with unknown cost adds 0 and counts, linked or not", () => {
    seed("r-1", {
      over: { steps: [e("implement:T1", at(0), at(5))], calls: 5 },
      files: {
        "1-implement.json": result(), // no total_cost_usd, linked
        // call 2: missing file, linked
        "3-plan.json": result(1), "3-review.json": result(1), // duplicate number, linked
        "4-scout.json": "{", // unreadable, not linked
        // call 5: missing, not linked
        "6-scout.json": result(9), // number above calls, not linked: not counted
      },
      heads: [[at(1), 1], [at(2), 2], [at(3), 3]],
    });
    const { split } = buildSplit(dir, windowOf());
    expect(split.costUnknownCalls).toBe(5);
    expect(split.byKind.implement.costUsd).toBe(0);
    expect(split.notLinkedCostUsd).toBe(0);
  });
});
