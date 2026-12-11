import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadRunConfig } from "../../src/run/core/config/config.js";
import { RunError } from "../../src/run/core/rules/errors.js";
import { readRunStrict, runDir } from "../../src/run/core/run-file/store.js";
import { statsRun } from "../../src/run/reports/stats/run.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-q1quiet-"));
  mkdirSync(join(dir, ".claude"), { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const ROUTING: unknown = JSON.parse(readFileSync(join(__dirname, "..", "..", "templates", "claude", "_routing.json"), "utf8"));
const writeGates = (g: Record<string, unknown>): void =>
  writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify({ routing: ROUTING, ...g }));

describe("Q1: run.quietTimeoutMin", () => {
  it("v04 AC-96: defaults to 5 and is read from gates.json, fractions included", () => {
    writeGates({});
    expect(loadRunConfig(dir).quietTimeoutMin).toBe(5);
    writeGates({ run: { quietTimeoutMin: 0.25 } });
    expect(loadRunConfig(dir).quietTimeoutMin).toBe(0.25);
  });

  it("v04 AC-96: a bad value is refused like stepTimeoutMin, with exit 1 and the key named", () => {
    for (const v of [0, -0.5, "5", null, true]) {
      writeGates({ run: { quietTimeoutMin: v } });
      let err: unknown;
      try {
        loadRunConfig(dir);
      } catch (e) {
        err = e;
      }
      expect(err, JSON.stringify(v)).toBeInstanceOf(RunError);
      expect((err as RunError).exitCode).toBe(1);
      expect((err as RunError).message).toContain("run.quietTimeoutMin");
    }
  });
});

const ID = "r-20261130-000001";
const base = {
  id: ID,
  description: "d",
  mode: "story",
  specFlow: "merge",
  specApproved: null,
  status: "finished",
  next: "gate:accept",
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
  calls: 2,
  fuse: { calls: 40 },
};

const put = (id: string, extra: Record<string, unknown>): void => {
  mkdirSync(runDir(dir, id), { recursive: true });
  writeFileSync(join(runDir(dir, id), "run.json"), JSON.stringify({ ...base, id, names: "jira", ...extra }));
};

describe("Q1: quiet stops in the run file", () => {
  it("v04 AC-100: an old run file without quietStops loads", () => {
    put(ID, {});
    expect(readRunStrict(dir, ID).quietStops).toBeUndefined();
  });

  it("v04 AC-100: quiet stops load, with and without a task", () => {
    const stops = [
      { role: "clarify", at: "2026-11-30T10:00:00.000Z", seconds: 301 },
      { role: "implement", task: "T1", at: "2026-11-30T10:10:00.000Z", seconds: 305 },
    ];
    put(ID, { quietStops: stops });
    expect(readRunStrict(dir, ID).quietStops).toEqual(stops);
  });

  it("v04 AC-100: a bad quiet stop refuses the run file", () => {
    put(ID, { quietStops: [{ role: "nobody", at: "2026-11-30T10:00:00.000Z", seconds: 1 }] });
    expect(() => readRunStrict(dir, ID)).toThrow();
  });

  it("v04 AC-100: run --stats --json counts quiet stops per run and in the totals", async () => {
    const B = "r-20261130-000002";
    put(ID, { quietStops: [{ role: "clarify", at: "2026-11-30T10:00:00.000Z", seconds: 301 }, { role: "review", at: "2026-11-30T10:20:00.000Z", seconds: 302 }] });
    put(B, {});
    const lines: string[] = [];
    expect(await statsRun({ projectDir: dir, out: (l) => lines.push(l), json: true, now: new Date("2026-12-01T00:00:00Z") })).toBe(0);
    const j = JSON.parse(lines[0] ?? "");
    const byId = (id: string): { quietStops: number } => j.runs.find((r: { id: string }) => r.id === id);
    expect(byId(ID).quietStops).toBe(2);
    expect(byId(B).quietStops).toBe(0);
    expect(j.totals.quietStops).toBe(2);
  });
});
