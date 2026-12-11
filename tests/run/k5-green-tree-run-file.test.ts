import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";

const ID = "r-20261210-000001";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-k5-rf-"));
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

const TREE = "a".repeat(40);

const load = (extra: Record<string, unknown>) => {
  mkdirSync(runDir(dir, ID), { recursive: true });
  writeFileSync(join(runDir(dir, ID), "run.json"), JSON.stringify({ ...base, ...extra }));
  return readRunStrict(dir, ID);
};

describe("K5: the deprecated greenTree and greenTestCmd fields", () => {
  it("K5: an old run file with greenTree and greenTestCmd still loads", () => {
    const run = load({ greenTree: TREE, greenTestCmd: "pnpm test" });
    expect(run.greenTree).toBe(TREE);
    expect(run.greenTestCmd).toBe("pnpm test");
  });

  it("K5: a run file without greenTree and greenTestCmd loads without them", () => {
    const run = load({});
    expect("greenTree" in run).toBe(false);
    expect("greenTestCmd" in run).toBe(false);
  });

  it("K5: a bad greenTree or greenTestCmd still throws Malformed", () => {
    expect(() => load({ greenTree: "not-a-sha" })).toThrow("run.json is malformed: greenTree");
    expect(() => load({ greenTestCmd: "" })).toThrow("run.json is malformed: greenTestCmd");
  });
});
