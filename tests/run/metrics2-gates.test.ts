import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { METRICS_FORMAT, toCsv, type Cell } from "../../src/run/reports/metrics/csv.js";
import { GATES_COLUMNS, gatesRows } from "../../src/run/reports/metrics/gates-table.js";
import { RUNS_COLUMNS, runsRows } from "../../src/run/reports/metrics/runs-table.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-05T00:10:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics2-gates-"));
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

const t = (s: string): string => `2026-01-02T00:${s}.000Z`;

/** The cell of a column, by the name in GATES_COLUMNS. */
const cellOf = (row: Cell[], col: string): Cell => {
  const i = GATES_COLUMNS.indexOf(col);
  expect(i).toBeGreaterThanOrEqual(0);
  return row[i] ?? null;
};

const counted = () => collectStats(dir, NOW).runs;

describe("metrics2 gates table", () => {
  it("metrics2 AC-4: a gate:limit answered at a resume gives asked, answered and wait_sec; rows equal gate_answers", () => {
    // B first on disk: the rows still sort by run id.
    putRun(
      run(B, {
        steps: [
          { step: "implement:T1", start: t("00:00"), end: t("01:00") },
          { step: "gate:accept", start: t("01:00"), end: t("02:00") },
        ],
        gates: [{ gate: "gate:accept", at: t("02:00"), decision: "accept", comment: "" }],
      }),
    );
    putRun(
      run(A, {
        steps: [
          { step: "implement:T1", start: t("00:00"), end: t("01:00") },
          // The run waited here: the entry stayed open across processes; the resume answered and ended it.
          { step: "gate:limit", start: t("01:00"), end: t("05:30") },
          { step: "implement:T1", start: t("05:30"), end: t("06:00") },
          // Asked and answered at the boundary with the entry before it: still the gate entry.
          { step: "gate:accept", start: t("06:00"), end: t("06:00") },
        ],
        gates: [
          { gate: "gate:limit", at: t("05:30"), decision: "retry", comment: "try again", by: "chat", ground: "policy" },
          { gate: "gate:cleanup-off", at: t("05:31"), decision: "go-on", comment: "no ps on this host" },
          { gate: "gate:accept", at: t("06:00"), decision: "accept", comment: null, by: "human", ground: "human" },
        ],
      }),
    );
    const stats = counted();
    const rows = gatesRows(stats);

    // The rows of each run equal its gate_answers in runs.csv.
    const answers = runsRows(stats).map((r) => [r[1], r[RUNS_COLUMNS.indexOf("gate_answers")]]);
    expect(answers).toEqual([[A, 3], [B, 1]]);
    expect(rows.map((r) => r[1])).toEqual([A, A, A, B]);
    expect(rows.map((r) => cellOf(r, "gate"))).toEqual(["gate:limit", "gate:cleanup-off", "gate:accept", "gate:accept"]);

    const [limit, cleanupOff, accept, acceptB] = rows as [Cell[], Cell[], Cell[], Cell[]];
    expect(cellOf(limit, "format")).toBe(METRICS_FORMAT);
    expect(cellOf(limit, "answer")).toBe("retry");
    expect(cellOf(limit, "asked")).toBe(t("01:00"));
    expect(cellOf(limit, "answered")).toBe(t("05:30"));
    expect(cellOf(limit, "wait_sec")).toBe(270);
    expect(cellOf(limit, "has_comment")).toBe("yes");
    expect(cellOf(limit, "by")).toBe("chat");
    expect(cellOf(limit, "ground")).toBe("policy");

    // m5, D6: gate:cleanup-off has no gate entry and no has_comment; m6: the comment text is never written.
    expect(cellOf(cleanupOff, "asked")).toBeNull();
    expect(cellOf(cleanupOff, "answered")).toBe(t("05:31"));
    expect(cellOf(cleanupOff, "wait_sec")).toBeNull();
    expect(cellOf(cleanupOff, "has_comment")).toBeNull();
    expect(cleanupOff).not.toContain("no ps on this host");
    expect(limit).not.toContain("try again");

    expect(cellOf(accept, "asked")).toBe(t("06:00"));
    expect(cellOf(accept, "wait_sec")).toBe(0);
    expect(cellOf(accept, "has_comment")).toBe("no");
    expect(cellOf(accept, "by")).toBe("human");
    expect(cellOf(acceptB, "has_comment")).toBe("no"); // an empty comment is no comment
    expect(cellOf(acceptB, "wait_sec")).toBe(60);

    const parsed = parseCsv(toCsv(GATES_COLUMNS, rows));
    expect(parsed[0]).toEqual([...GATES_COLUMNS]);
    for (const line of parsed.slice(1)) expect(line).toHaveLength(GATES_COLUMNS.length);
  });

  it("metrics2 AC-12: a record with no gate entry gives empty asked and wait_sec; no by or ground gives empty cells", () => {
    putRun(
      run(A, {
        steps: [
          { step: "implement:T1", start: t("00:00"), end: t("01:00") },
          // Another gate's entry holds the record's at: not this record's gate entry.
          { step: "gate:accept", start: t("01:00"), end: t("03:00") },
        ],
        gates: [
          { gate: "gate:plan-approve", at: t("02:00"), decision: "approve", comment: null },
          { gate: "gate:accept", at: "not a time", decision: "accept", comment: null },
        ],
      }),
    );
    const rows = gatesRows(counted());
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(cellOf(row, "asked")).toBeNull();
      expect(cellOf(row, "wait_sec")).toBeNull();
      expect(cellOf(row, "by")).toBeNull();
      expect(cellOf(row, "ground")).toBeNull();
    }
    expect(cellOf(rows[0] as Cell[], "answered")).toBe(t("02:00"));
    const line = parseCsv(toCsv(GATES_COLUMNS, rows))[1] as string[];
    expect(["asked", "wait_sec", "by", "ground"].map((c) => line[GATES_COLUMNS.indexOf(c)])).toEqual(["", "", "", ""]);
  });

  it("metrics2 AC-15: gate and answer with a comma, a quote, CR, LF and ANSI round-trip through a CSV reader", () => {
    const gate = 'gate:x,"y"\r\n\u001b[31mred';
    const answer = 'go,\u001b[31m"on"\n';
    putRun(run(A, { gates: [{ gate, at: t("00:00"), decision: answer, comment: null }] }));
    const rows = gatesRows(counted());
    const parsed = parseCsv(toCsv(GATES_COLUMNS, rows));
    expect(parsed).toHaveLength(2);
    const line = parsed[1] as string[];
    expect(line).toHaveLength(GATES_COLUMNS.length);
    expect(line[GATES_COLUMNS.indexOf("gate")]).toBe('gate:x,"y"???[31mred');
    expect(line[GATES_COLUMNS.indexOf("answer")]).toBe('go,?[31m"on"?');
  });
});
