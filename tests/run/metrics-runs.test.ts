import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { statsJson } from "../../src/run/reports/stats/format.js";
import { STOP_REASONS } from "../../src/run/reports/stats/count.js";
import { METRICS_FORMAT, toCsv, type Cell } from "../../src/run/reports/metrics/csv.js";
import { RUNS_COLUMNS, runsRows } from "../../src/run/reports/metrics/runs-table.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-05T00:10:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-runs-"));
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
const B = "r-20260102-000000";

const task = (id: string, attempts: number, commit: string | null): RunFile["tasks"][number] => ({
  id, taskBase: null, attempts, blockingCount: null, lastFeedback: null, checks: [], notes: [],
  allowedChanges: [], pendingChanges: [], commit,
});

function fixture(): RunFile[] {
  return [
    run(B, {
      mode: "task",
      stage: "s1",
      status: "waiting",
      // T2 is deferred; calls 2 with no call file gives 2 missing calls.
      tasks: [
        task("T1", 1, "abc"),
        { ...task("T2", 2, null), deferred: { reason: "r", limitReason: "attempts", at: "2026-01-02T00:03:00Z", patch: null } },
      ],
      calls: 2,
      gates: [{ gate: "gate:limit", at: "2026-01-02T00:02:00Z", decision: "raise", comment: null, reason: "attempts" }],
      quietStops: [{ role: "implement", at: "2026-01-02T00:00:00Z", seconds: 5 }],
      costUsd: 1.23456789,
      costUnknownCalls: 2,
      steps: [
        { step: "implement:T1", start: "2026-01-02T00:00:00Z", end: "2026-01-02T00:01:00Z" },
        { step: "gate:accept", start: "2026-01-02T00:01:00Z", end: "2026-01-02T00:03:00Z" },
        { step: "implement:T2", start: "2026-01-02T00:03:00Z", end: null },
      ],
    }),
    run(A, { stage: null }),
  ];
}

const cellOf = (row: Cell[], col: string): Cell => row[RUNS_COLUMNS.indexOf(col)] ?? null;

describe("metrics runs table", () => {
  it("metrics1 AC-2: shared columns equal run --stats --json; rows sorted by run id", () => {
    for (const r of fixture()) putRun(r);
    const s = collectStats(dir, NOW);
    const json = statsJson(s).runs as Record<string, any>[];
    const rows = runsRows(s.runs);
    expect(rows.map((r) => r[1])).toEqual([A, B]);
    for (const row of rows) {
      const j = json.find((x) => x.id === row[1]);
      expect(j).toBeDefined();
      expect(cellOf(row, "format")).toBe(METRICS_FORMAT);
      expect(cellOf(row, "mode")).toBe(j?.mode);
      expect(cellOf(row, "stage")).toBe(j?.stage);
      expect(cellOf(row, "status")).toBe(j?.status);
      expect(cellOf(row, "tasks")).toBe(j?.tasks);
      expect(cellOf(row, "first_pass")).toBe(j?.firstPass);
      for (const r of STOP_REASONS) expect(cellOf(row, `stops_${r.replace(/-/g, "_")}`)).toBe(j?.limitStops[r]);
      expect(cellOf(row, "quiet_stops")).toBe(j?.quietStops);
      expect(cellOf(row, "deferred")).toBe(j?.deferred.total);
      expect(cellOf(row, "calls")).toBe(j?.calls.total);
      expect(cellOf(row, "cost_usd")).toBe((j?.costUsd as number).toFixed(6));
      expect(cellOf(row, "cost_unknown_calls")).toBe(j?.costUnknownCalls);
    }
  });

  it("metrics1 AC-2: attempts, gate_answers, date, work_sec and wait_sec are metrics' own", () => {
    for (const r of fixture()) putRun(r);
    const [a, b] = runsRows(collectStats(dir, NOW).runs) as [Cell[], Cell[]];
    expect(cellOf(b, "attempts")).toBe(3);
    expect(cellOf(b, "gate_answers")).toBe(1);
    expect(cellOf(b, "date")).toBe("2026-01-02T00:00:00Z");
    expect(cellOf(b, "work_sec")).toBe(60); // the open entry adds nothing
    expect(cellOf(b, "wait_sec")).toBe(120);
    expect(cellOf(b, "stops_attempts")).toBe(1);
    // Non-zero calls (all missing) and deferred, so the shared columns above are not checked only on 0.
    expect(cellOf(b, "calls")).toBe(2);
    expect(cellOf(b, "deferred")).toBe(1);
    expect(cellOf(b, "first_pass")).toBe(1);
    // no steps: empty cells; stage null: empty cell in the CSV
    expect(cellOf(a, "date")).toBeNull();
    expect(cellOf(a, "work_sec")).toBeNull();
    expect(cellOf(a, "wait_sec")).toBeNull();
    expect(cellOf(a, "stage")).toBeNull();
  });

  it("metrics1 AC-2: header names come from RUNS_COLUMNS, stop columns use _ for -, lines end with \\n", () => {
    for (const r of fixture()) putRun(r);
    const text = toCsv(RUNS_COLUMNS, runsRows(collectStats(dir, NOW).runs));
    expect(text.endsWith("\n")).toBe(true);
    expect(text).not.toContain("\r");
    const parsed = parseCsv(text);
    expect(parsed[0]).toEqual([...RUNS_COLUMNS]);
    expect(RUNS_COLUMNS).toContain("stops_review_loop");
    expect(RUNS_COLUMNS).toContain("stops_refused_command");
    expect(parsed[1]?.[RUNS_COLUMNS.indexOf("stage")]).toBe("");
    expect(parsed[1]?.[0]).toBe(String(METRICS_FORMAT));
    expect(parsed.every((r) => r.length === RUNS_COLUMNS.length)).toBe(true);
  });

  it("metrics1 AC-13: stage and mode with comma, quote, CR and LF come back unchanged", () => {
    const stage = 'a,b "q"\r\nc\nd\re';
    putRun(run(A, { stage }));
    const text = toCsv(RUNS_COLUMNS, runsRows(collectStats(dir, NOW).runs));
    const row = parseCsv(text)[1] as string[];
    expect(row[RUNS_COLUMNS.indexOf("stage")]).toBe(stage);
    expect(row).toHaveLength(RUNS_COLUMNS.length);
    // The run file allows only two modes, so mode (and step, task) text goes through the cell writer directly.
    for (const v of ["a,b", 'q"q', "c\rd", "e\nf", 'x,"y"\r\n']) {
      expect(parseCsv(toCsv(["h"], [[v]]))[1]?.[0]).toBe(v);
    }
  });
});
