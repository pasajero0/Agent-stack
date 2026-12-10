import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";

const ID = "r-20261118-000091";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-stop1-rf-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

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
  tasks: [],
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

const rec = { at: "2026-11-29T00:00:00Z", step: "implement:T1", when: "call", count: 2, failed: 1, killed: [{ name: "vitest", ageSec: 5 }] };

const load = (extra: Record<string, unknown>) => {
  mkdirSync(runDir(dir, ID), { recursive: true });
  writeFileSync(join(runDir(dir, ID), "run.json"), JSON.stringify({ ...base, ...extra }));
  return readRunStrict(dir, ID);
};

describe("stop1 run file", () => {
  it("stop1 AC-21: an old run file loads without the new fields", () => {
    const run = load({});
    expect(run.cleanups).toBeUndefined();
    expect(run.cleanupOff).toBeUndefined();
    expect(run.interruptedBy).toBeUndefined();
  });

  it("stop1 AC-13: good cleanups, cleanupOff and interruptedBy load", () => {
    const run = load({ cleanups: [rec], cleanupOff: "no ps", interruptedBy: "stop" });
    expect(run.cleanups).toEqual([rec]);
    expect(run.cleanupOff).toBe("no ps");
    expect(run.interruptedBy).toBe("stop");
  });

  it("stop1 AC-13: a bad cleanups item refuses the run file", () => {
    const cases: unknown[] = [
      { ...rec, at: undefined },
      { ...rec, step: 5 },
      { ...rec, count: "2" },
      { ...rec, count: 0, failed: 0 },
      { ...rec, failed: 3 },
      { ...rec, when: "later" },
      { ...rec, killed: "x" },
      { ...rec, killed: [{ name: 1, ageSec: 1 }] },
      { ...rec, killed: Array.from({ length: 21 }, () => ({ name: "n", ageSec: null })) },
      "text",
    ];
    for (const item of cases) {
      expect(() => load({ cleanups: [item] }), JSON.stringify(item)).toThrow("run.json is malformed: cleanups");
    }
    expect(() => load({ cleanups: "x" })).toThrow("run.json is malformed: cleanups");
  });

  it("stop1 AC-13: a bad cleanupOff or interruptedBy refuses the run file", () => {
    for (const v of ["", 1, null, true]) {
      expect(() => load({ cleanupOff: v }), String(v)).toThrow("run.json is malformed: cleanupOff");
    }
    for (const v of ["kill", "", 1, null]) {
      expect(() => load({ interruptedBy: v }), String(v)).toThrow("run.json is malformed: interruptedBy");
    }
  });
});
