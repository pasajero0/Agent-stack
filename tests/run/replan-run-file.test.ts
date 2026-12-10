import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";

const ID = "r-20261204-000001";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-replan1-rf-"));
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

const rp = { from: "implement:T1", before: "a".repeat(40), at: "2026-12-04T00:00:00Z", task: "T1", patch: null, finished: false };

const load = (extra: Record<string, unknown>) => {
  mkdirSync(runDir(dir, ID), { recursive: true });
  writeFileSync(join(runDir(dir, ID), "run.json"), JSON.stringify({ ...base, ...extra }));
  return readRunStrict(dir, ID);
};

describe("replan1 run file", () => {
  it("replan1 AC-12: a 0.6.x run file loads without replan", () => {
    expect(load({}).replan).toBeUndefined();
  });

  it("replan1 AC-12: a good replan loads", () => {
    expect(load({ replan: rp }).replan).toEqual(rp);
    const r2 = { ...rp, task: null, patch: ".claude/tmp/s/replan-1-T1.patch", finished: true, from: "gate:accept" };
    expect(load({ replan: r2 }).replan).toEqual(r2);
  });

  it("replan1 AC-12: a bad replan refuses the run file", () => {
    const cases: unknown[] = [
      "text",
      null,
      { ...rp, from: "nowhere" },
      { ...rp, before: "xyz" },
      { ...rp, at: "yesterday" },
      { ...rp, task: 5 },
      { ...rp, patch: 5 },
      { ...rp, finished: "no" },
      { ...rp, finished: undefined },
    ];
    for (const item of cases) {
      expect(() => load({ replan: item }), JSON.stringify(item)).toThrow("run.json is malformed: replan");
    }
  });
});
