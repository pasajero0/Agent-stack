import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { toCsv, type Cell } from "../../src/run/reports/metrics/csv.js";
import { RUNS_COLUMNS, runsRows } from "../../src/run/reports/metrics/runs-table.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-05T00:10:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics2-runs-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(id: string, over: Partial<RunFile> = {}): RunFile {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: null, stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0, costUnknownCalls: 0, calls: 0, fuse: "off", card: null, steps: [],
    estimateSec: null, ...over,
  } as RunFile;
}

function putRun(body: RunFile): void {
  const d = join(dir, ".claude", "tmp", "runs", body.id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...body, names: "jira" }));
}

/** A small RFC 4180 reader. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  return rows;
}

const A = "r-20260101-000000";

const task = (id: string, commit: string | null): RunFile["tasks"][number] => ({
  id, taskBase: null, attempts: 1, blockingCount: null, lastFeedback: null, checks: [], notes: [],
  allowedChanges: [], pendingChanges: [], commit,
});

const NEW = ["cleanup_off", "size", "plan_estimate_sec", "commits"];

const cellOf = (row: Cell[], col: string): Cell => row[RUNS_COLUMNS.indexOf(col)] ?? null;

function only(r: RunFile): Cell[] {
  putRun(r);
  const rows = runsRows(collectStats(dir, NOW).runs);
  expect(rows).toHaveLength(1);
  return rows[0] as Cell[];
}

describe("metrics2 runs table", () => {
  it("metrics2 AC-9: cleanup_off, size, plan_estimate_sec and commits on a full fixture", () => {
    const row = only(
      run(A, {
        size: "story",
        estimateSec: 900,
        tasks: [task("T1", "abc1234"), task("T2", "empty"), task("T3", null), task("T4", "def5678")],
        gates: [
          { gate: "gate:cleanup-off", at: "2026-01-01T00:00:00Z", decision: "go-on", comment: "no ps" },
          { gate: "gate:limit", at: "2026-01-01T00:01:00Z", decision: "raise", comment: null, reason: "attempts" },
          { gate: "gate:cleanup-off", at: "2026-01-01T00:02:00Z", decision: "cancel", comment: null },
        ],
      }),
    );
    expect(cellOf(row, "cleanup_off")).toBe(2); // any decision counts (D4)
    expect(cellOf(row, "size")).toBe("story");
    expect(cellOf(row, "plan_estimate_sec")).toBe(900);
    expect(cellOf(row, "commits")).toBe(2); // not null, not "empty" (D3)
    expect(cellOf(row, "gate_answers")).toBe(3); // an earlier column stays as metrics1 writes it
  });

  it("metrics2 AC-9: the four columns come last, after the metrics1 list, unchanged", () => {
    const i = RUNS_COLUMNS.indexOf("cost_unknown_calls");
    expect(i).toBeGreaterThan(0);
    // Q1 added five measure columns after these four, then stops_network and stops_load; 0.6.10 added one more.
    expect(RUNS_COLUMNS.slice(i + 1, i + 1 + NEW.length)).toEqual(NEW);
    expect(RUNS_COLUMNS).toHaveLength(i + 1 + NEW.length + 5 + 2 + 1);
    const first = RUNS_COLUMNS.slice(0, i + 1);
    for (const c of NEW) expect(first).not.toContain(c);
    expect(first[0]).toBe("format");
    expect(first[1]).toBe("run_id");
  });

  it("metrics2 AC-12: an old run file gives empty size and plan_estimate_sec, 0 cleanup_off and commits", () => {
    const old = run(A, { tasks: [task("T1", null), task("T2", "empty")] }) as Partial<RunFile>;
    // A run file from before estimateSec has no key at all.
    delete old.estimateSec;
    const row = only(old as RunFile);
    expect(cellOf(row, "cleanup_off")).toBe(0);
    expect(cellOf(row, "size")).toBeNull();
    expect(cellOf(row, "plan_estimate_sec")).toBeNull();
    expect(cellOf(row, "commits")).toBe(0);
    const parsed = parseCsv(toCsv(RUNS_COLUMNS, [row]));
    const line = parsed[1] as string[];
    expect(line).toHaveLength(RUNS_COLUMNS.length);
    expect(NEW.map((c) => line[RUNS_COLUMNS.indexOf(c)])).toEqual(["0", "", "", "0"]);
  });
});
