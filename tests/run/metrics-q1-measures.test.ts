import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "../child-env.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { toCsv, type Cell } from "../../src/run/reports/metrics/csv.js";
import { RUNS_COLUMNS, runsRows } from "../../src/run/reports/metrics/runs-table.js";
import { commitLines } from "../../src/run/adapters/git/git.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-05T00:10:00Z");
const A = "r-20260101-000000";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-q1-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const sh = (args: string[]): string => {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  return r.stdout.trim();
};

function commitFile(name: string, text: string): string {
  writeFileSync(join(dir, name), text);
  sh(["add", name]);
  sh(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", name]);
  return sh(["rev-parse", "HEAD"]);
}

const task = (id: string, commit: string | null): RunFile["tasks"][number] => ({
  id, taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [],
  allowedChanges: [], pendingChanges: [], commit,
});

const step = (s: string, start: string, end: string | null): RunFile["steps"][number] =>
  ({ step: s, start, end }) as RunFile["steps"][number];

function run(over: Partial<RunFile> = {}): RunFile {
  return {
    id: A, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

function only(r: RunFile): Cell[] {
  const d = join(dir, ".claude", "tmp", "runs", r.id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...r, names: "jira" }));
  const rows = runsRows(collectStats(dir, NOW).runs, (c) => commitLines(dir, c));
  expect(rows).toHaveLength(1);
  return rows[0] as Cell[];
}

const cellOf = (row: Cell[], col: string): Cell => row[RUNS_COLUMNS.indexOf(col)] ?? null;

describe("Q1 runs measures", () => {
  it("Q1: the five columns come last, in order", () => {
    // Q1 (network stop, load stop): stops_network and stops_load were added after these five; then, in 0.6.10,
    // cost_per_committed_task as the last column.
    expect(RUNS_COLUMNS.slice(-8, -3)).toEqual(["changed_lines", "test_sec", "model_sec", "min_per_100_lines", "description"]);
    expect(RUNS_COLUMNS[RUNS_COLUMNS.length - 9]).toBe("commits");
  });

  it("Q1 load: stops_load is right after stops_network, before the 0.6.10 column", () => {
    expect(RUNS_COLUMNS[RUNS_COLUMNS.length - 2]).toBe("stops_load");
    expect(RUNS_COLUMNS[RUNS_COLUMNS.length - 3]).toBe("stops_network");
    expect(RUNS_COLUMNS.filter((c) => c === "stops_load")).toHaveLength(1);
  });

  it("Q1 network: stops_network comes after the measures; stops_unknown keeps its place", () => {
    expect(RUNS_COLUMNS[RUNS_COLUMNS.length - 3]).toBe("stops_network");
    expect(RUNS_COLUMNS.filter((c) => c === "stops_network")).toHaveLength(1);
    const u = RUNS_COLUMNS.indexOf("stops_unknown");
    expect(RUNS_COLUMNS[u - 1]).toBe("stops_refused_command");
    expect(RUNS_COLUMNS[u + 1]).toBe("quiet_stops");
  });

  it("Q1 network: a run with an open network stop writes 1 in stops_network and 0 in stops_unknown", () => {
    const row = only(run({ status: "waiting", next: "gate:limit", limitReason: "network", returnTo: "implement:T1" }));
    expect(row).toHaveLength(RUNS_COLUMNS.length);
    expect(cellOf(row, "stops_network")).toBe(1);
    expect(cellOf(row, "stops_unknown")).toBe(0);
  });

  it("Q1: changed_lines, test_sec, model_sec, min_per_100_lines and description from run file and git", () => {
    sh(["init", "-q"]);
    commitFile("base.txt", "x\n");
    const c1 = commitFile("a.txt", "1\n2\n3\n4\n"); // +4
    const c2 = commitFile("a.txt", "1\n2\n3\n5\n6\n"); // +2 -1 = 3
    const row = only(
      run({
        description: 'fix "it",\nnow',
        tasks: [task("T1", c1), task("T2", c2), task("T3", "empty"), task("T4", null)],
        steps: [
          step("base-check", "2026-01-01T00:00:00Z", "2026-01-01T00:00:10Z"),
          step("implement:T1", "2026-01-01T00:00:10Z", "2026-01-01T00:01:10Z"),
          step("checks:T1", "2026-01-01T00:01:10Z", "2026-01-01T00:01:40Z"),
          step("review:T1", "2026-01-01T00:01:40Z", "2026-01-01T00:02:10Z"),
          step("commit:T1", "2026-01-01T00:02:10Z", "2026-01-01T00:02:20Z"),
          step("gate:accept", "2026-01-01T00:02:20Z", "2026-01-01T01:00:00Z"),
        ],
      }),
    );
    expect(cellOf(row, "changed_lines")).toBe(7);
    expect(cellOf(row, "test_sec")).toBe(40);
    expect(cellOf(row, "model_sec")).toBe(90);
    // work 140 s = 2.3333 min; 2.3333 / 7 * 100 = 33.33
    expect(cellOf(row, "min_per_100_lines")).toBe(33.33);
    expect(cellOf(row, "description")).toBe('fix "it", now');
    const text = toCsv(RUNS_COLUMNS, [row]);
    expect(text).toContain('"fix ""it"", now"');
  });

  it("F1: test_sec counts the measure entry of gate:measure; the gate's waiting stays out", () => {
    sh(["init", "-q"]);
    const row = only(
      run({
        steps: [
          step("checks:T1", "2026-01-01T00:00:00Z", "2026-01-01T00:00:20Z"),
          step("measure", "2026-01-01T00:00:20Z", "2026-01-01T00:01:05Z"),
          step("gate:measure", "2026-01-01T00:01:05Z", "2026-01-01T00:30:00Z"),
          step("gate:accept", "2026-01-01T00:30:00Z", "2026-01-01T00:31:00Z"),
        ],
      }),
    );
    expect(cellOf(row, "test_sec")).toBe(65);
    expect(cellOf(row, "model_sec")).toBe(0);
    expect(cellOf(row, "work_sec")).toBe(65);
  });

  it("Q1: no task commit gives changed_lines 0 and empty min_per_100_lines", () => {
    sh(["init", "-q"]);
    const row = only(run({ tasks: [task("T1", "empty")], steps: [step("implement:T1", "2026-01-01T00:00:00Z", "2026-01-01T00:01:00Z")] }));
    expect(cellOf(row, "changed_lines")).toBe(0);
    expect(cellOf(row, "min_per_100_lines")).toBeNull();
    expect(cellOf(row, "model_sec")).toBe(60);
  });

  it("Q1: an unknown commit adds nothing and does not throw", () => {
    sh(["init", "-q"]);
    const row = only(run({ tasks: [task("T1", "deadbeef")] }));
    expect(cellOf(row, "changed_lines")).toBe(0);
  });
});
