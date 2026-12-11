import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";

const ID = "r-20261118-000090";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-grill1-rf-"));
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
  humanDecisions: [],
  costUsd: 0,
  costUnknownCalls: 0,
  card: null,
  steps: [],
  estimateSec: null,
  calls: 0,
  fuse: { calls: 40 },
};

const load = (answers: unknown[]) => {
  mkdirSync(runDir(dir, ID), { recursive: true });
  writeFileSync(join(runDir(dir, ID), "run.json"), JSON.stringify({ ...base, answers }));
  return readRunStrict(dir, ID);
};

describe("grill1 run file", () => {
  it("grill1 AC-10: answers without group and changed load as main answers", () => {
    const run = load([{ question: "q", answer: "a" }]);
    expect(run.answers).toEqual([{ question: "q", answer: "a" }]);
  });

  it("grill1 AC-10: a minor answer keeps group and changed", () => {
    const run = load([{ question: "q", answer: "a", group: "minor", changed: true }]);
    expect(run.answers[0]).toEqual({ question: "q", answer: "a", group: "minor", changed: true });
  });

  it("grill1 AC-10: bad group or changed refuses the run file", () => {
    const bad = [
      { group: "major" },
      { group: "minor", changed: false },
      { group: "minor", changed: "yes" },
      { changed: true },
    ];
    for (const extra of bad) {
      expect(() => load([{ question: "q", answer: "a", ...extra }]), JSON.stringify(extra)).toThrow(
        "run.json is malformed: answers",
      );
    }
  });
});
