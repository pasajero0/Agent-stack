import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";
import { countRun } from "../../src/run/reports/stats/count.js";
import type { GateRecord, RunFile } from "../../src/run/core/types/types.js";

const ID = "r-20261130-000011";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-allow1-rf-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const base = {
  id: ID,
  description: "d",
  mode: "task",
  specFlow: "merge",
  specApproved: null,
  status: "waiting",
  next: "gate:limit",
  returnTo: "implement:T1",
  limitReason: "refused-command",
  proposal: null,
  stage: null,
  stagePrefill: null,
  size: null,
  branch: "main",
  baseCommit: null,
  tasks: [],
  createdBranches: [],
  gates: [] as unknown[],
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

const load = (over: Record<string, unknown>) => {
  mkdirSync(runDir(dir, ID), { recursive: true });
  writeFileSync(join(runDir(dir, ID), "run.json"), JSON.stringify({ ...base, ...over }));
  return readRunStrict(dir, ID);
};

const gate = (decision: string, extra: Partial<GateRecord> = {}): GateRecord => ({
  gate: "gate:limit",
  at: "2026-01-01T00:00:00Z",
  decision,
  comment: null,
  ...extra,
});

describe("allow1 run file and stats", () => {
  it("allow1 AC-11: a run file with refused and the reason refused-command loads", () => {
    const refused = { what: "verify of T1", cmd: "npx foo", why: "npx runs a package" };
    const run = load({ refused });
    expect(run.limitReason).toBe("refused-command");
    expect(run.refused).toEqual(refused);
  });

  it("allow1 AC-11: an old run file without refused loads as before, without the key", () => {
    const run = load({ limitReason: null });
    expect("refused" in run).toBe(false);
  });

  it("allow1 AC-11: a bad refused fails with run.json is malformed: refused", () => {
    const bads: unknown[] = [
      "npx foo",
      null,
      [],
      {},
      { what: "w", cmd: "c" },
      { what: "w", cmd: 1, why: "y" },
      { what: 1, cmd: "c", why: "y" },
      { what: "w", cmd: "c", why: null },
    ];
    for (const refused of bads) {
      expect(() => load({ refused }), JSON.stringify(refused)).toThrow("run.json is malformed: refused");
    }
  });

  it("allow1 AC-11: a plan reject record keeps refused strings; a bad one fails", () => {
    const rec = { gate: "gate:plan-approve", at: "t", decision: "reject", comment: null, refused: ["npx foo", "npm x bar"] };
    expect(load({ gates: [rec] }).gates[0]?.refused).toEqual(["npx foo", "npm x bar"]);
    expect(() => load({ gates: [{ ...rec, refused: "npx foo" }] })).toThrow("run.json is malformed: gates.refused");
    expect(() => load({ gates: [{ ...rec, refused: [1] }] })).toThrow("run.json is malformed: gates.refused");
  });

  it("allow1 AC-11: a retry record may carry the reason refused-command", () => {
    const rec = { gate: "gate:limit", at: "t", decision: "retry", comment: null, reason: "refused-command" };
    expect(load({ gates: [rec] }).gates[0]?.reason).toBe("refused-command");
  });

  it("allow1 AC-12: a gate:limit record and an open stop with refused-command are counted", () => {
    const run = { ...base, mode: "story", tasks: [], gates: [gate("retry", { reason: "refused-command" })] } as unknown as RunFile;
    const c = countRun(run);
    expect(c.limitStops).toBe(2);
    expect(c.stopsByReason["refused-command"]).toBe(2);
    expect(c.stopsByReason.unknown).toBe(0);
  });

  it("allow1 AC-12: a run without such a stop counts refused-command 0 among eleven reasons", () => {
    const run = { ...base, mode: "story", next: "gate:accept", limitReason: null, gates: [] } as unknown as RunFile;
    const c = countRun(run);
    expect(c.stopsByReason["refused-command"]).toBe(0);
    // Q1 load guard added the reason load: eleven reasons, not ten.
    expect(Object.keys(c.stopsByReason)).toHaveLength(11);
  });
});
