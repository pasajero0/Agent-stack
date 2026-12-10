import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";

const ID = "r-20261118-000091";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-checks1-rf-"));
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

const goodEnv = { platform: "darwin", release: "1", node: "v22.0.0", agentStack: "0.6.5", claude: "2.1.0 (Claude Code)" };

const load = (extra: Record<string, unknown>) => {
  mkdirSync(runDir(dir, ID), { recursive: true });
  writeFileSync(join(runDir(dir, ID), "run.json"), JSON.stringify({ ...base, ...extra }));
  return readRunStrict(dir, ID);
};

describe("checks1 run file env", () => {
  it("checks1 AC-4: a run file without env is valid and stays without env", () => {
    const run = load({});
    expect("env" in run).toBe(false);
  });

  it("checks1 AC-3: a good env is kept", () => {
    expect(load({ env: goodEnv }).env).toEqual(goodEnv);
  });

  it("checks1 AC-4: claude null is valid", () => {
    expect(load({ env: { ...goodEnv, claude: null } }).env?.claude).toBeNull();
  });

  it("checks1 AC-4: an env that is not an object, or a field of the wrong type, throws Malformed(env)", () => {
    const bad: unknown[] = [
      null,
      "x",
      [],
      { ...goodEnv, claude: 3 },
      { ...goodEnv, platform: null },
      { ...goodEnv, release: 1 },
      { ...goodEnv, node: undefined },
      { ...goodEnv, agentStack: {} },
    ];
    for (const env of bad) {
      expect(() => load({ env }), JSON.stringify(env)).toThrow("run.json is malformed: env");
    }
  });
});
