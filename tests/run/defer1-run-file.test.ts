import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";

const ID = "r-20261118-000092";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-defer1-rf-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const baseTask = {
  id: "T1",
  taskBase: null,
  attempts: 0,
  blockingCount: null,
  lastFeedback: null,
  checks: [],
  notes: [],
  allowedChanges: [],
  pendingChanges: [],
  commit: null,
};

const base = {
  id: ID,
  description: "d",
  mode: "task",
  specFlow: "merge",
  specApproved: null,
  status: "running",
  next: "clarify",
  returnTo: null,
  limitReason: null,
  proposal: null,
  stage: null,
  stagePrefill: null,
  size: null,
  branch: "main",
  baseCommit: null,
  tasks: [baseTask],
  createdBranches: [],
  gates: [],
  answers: [],
  humanDecisions: [],
  costUsd: 0,
  costUnknownCalls: 0,
  card: null,
  steps: [],
  estimateSec: null,
  calls: 0,
  fuse: { calls: 40 },
};

const def = { reason: "flaky", limitReason: "attempts", at: "2026-11-30T00:00:00Z", patch: null };
const vc = { from: "pnpm a", to: "pnpm b", at: "2026-11-30T00:00:00Z" };

const load = (extra: Record<string, unknown>) => {
  mkdirSync(runDir(dir, ID), { recursive: true });
  writeFileSync(join(runDir(dir, ID), "run.json"), JSON.stringify({ ...base, tasks: [{ ...baseTask, ...extra }] }));
  return readRunStrict(dir, ID);
};

describe("defer1 run file", () => {
  it("defer1 AC-12: a 0.6.x run file loads without the new fields", () => {
    const t = load({}).tasks[0];
    expect(t?.deferred).toBeUndefined();
    expect(t?.verifyChanges).toBeUndefined();
  });

  it("defer1 AC-12: good deferred and verifyChanges load", () => {
    const t = load({ deferred: def, verifyChanges: [vc] }).tasks[0];
    expect(t?.deferred).toEqual(def);
    expect(t?.verifyChanges).toEqual([vc]);
    expect(load({ deferred: { ...def, patch: "diff", limitReason: "review-loop", reason: "x".repeat(200) } }).tasks[0]?.deferred?.patch).toBe("diff");
  });

  it("defer1 AC-12: a bad deferred refuses the run file", () => {
    const cases: unknown[] = [
      { ...def, reason: "" },
      { ...def, reason: "x".repeat(201) },
      { ...def, limitReason: "fuse" },
      { ...def, at: "yesterday" },
      { ...def, patch: 5 },
      { ...def, patch: undefined },
      "text",
    ];
    for (const item of cases) {
      expect(() => load({ deferred: item }), JSON.stringify(item)).toThrow("run.json is malformed: tasks[0].deferred");
    }
  });

  it("defer1 AC-12: a bad verifyChanges refuses the run file", () => {
    const cases: unknown[] = [{ ...vc, from: "" }, { ...vc, to: "" }, { ...vc, to: 1 }, { ...vc, at: "x" }, "text"];
    for (const item of cases) {
      expect(() => load({ verifyChanges: [item] }), JSON.stringify(item)).toThrow("run.json is malformed: tasks[0].verifyChanges");
    }
    expect(() => load({ verifyChanges: "x" })).toThrow("run.json is malformed: tasks[0].verifyChanges");
  });
});
