import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { METRICS_FORMAT, toCsv } from "../../src/run/reports/metrics/csv.js";
import { EVALS_COLUMNS, evalsTable } from "../../src/run/reports/metrics/evals-table.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics2-evals-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const resultsDir = (): string => join(dir, "evals", "results");

function put(name: string, body: unknown): void {
  mkdirSync(resultsDir(), { recursive: true });
  writeFileSync(join(resultsDir(), name), typeof body === "string" ? body : JSON.stringify(body));
}

function results(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    startedAt: "2026-01-05T10:00:00.000Z",
    finishedAt: "2026-01-05T10:30:00.000Z",
    k: 3,
    agentStack: "0.6.5",
    commit: "abc1234",
    dirty: false,
    claude: "claude",
    tasks: [],
    totals: { tasks: 2, tries: 6, passed: 4, pass1: 0.67, passK: 0.5, costUsd: 1.5, costUnknownCalls: 1, triesWithUnknownCost: 1, durationSec: 120 },
    ...over,
  };
}

describe("evals table", () => {
  it("metrics2 AC-6: one row per results file with the contract columns", () => {
    put("a.json", results());
    const t = evalsTable(dir);
    expect(EVALS_COLUMNS).toEqual([
      "format", "file", "started_at", "release", "commit", "dirty", "k", "tasks", "tries", "pass1", "pass_k",
      "cost_usd", "cost_unknown_calls", "duration_sec",
    ]);
    expect(t.skipped).toEqual([]);
    expect(t.rows).toEqual([
      [METRICS_FORMAT, "a.json", "2026-01-05T10:00:00.000Z", "0.6.5", "abc1234", "no", 3, 2, 6, 0.67, 0.5, "1.500000", 1, 120],
    ]);
  });

  it("metrics2 AC-6: dirty true is yes; sorted by startedAt as a time, then file name; a bad time sorts last", () => {
    put("z.json", results({ startedAt: "2026-01-05T09:00:00+00:00", dirty: true }));
    put("b.json", results({ startedAt: "2026-01-05T10:00:00Z" }));
    put("a.json", results({ startedAt: "2026-01-05T10:00:00Z" }));
    put("0.json", results({ startedAt: "not a time" }));
    put("1.json", results({ startedAt: undefined }));
    const t = evalsTable(dir);
    expect(t.rows.map((r) => r[1])).toEqual(["z.json", "a.json", "b.json", "0.json", "1.json"]);
    expect(t.rows[0]?.[5]).toBe("yes");
  });

  it("metrics2 AC-6: reads only *.json directly in evals/results", () => {
    put("a.json", results());
    put("a.txt", "x");
    mkdirSync(join(resultsDir(), "sub"));
    writeFileSync(join(resultsDir(), "sub", "b.json"), JSON.stringify(results()));
    expect(evalsTable(dir).rows.map((r) => r[1])).toEqual(["a.json"]);
  });

  it("metrics2 AC-6: does not write the source", () => {
    put("a.json", results());
    const before = readFileSync(join(resultsDir(), "a.json"), "utf8");
    evalsTable(dir);
    expect(readFileSync(join(resultsDir(), "a.json"), "utf8")).toBe(before);
  });

  it("metrics2 AC-13: a missing folder gives no rows and no skipped line", () => {
    expect(evalsTable(dir)).toEqual({ rows: [], skipped: [] });
    expect(toCsv(EVALS_COLUMNS, [])).toBe(`${EVALS_COLUMNS.join(",")}\n`);
  });

  it("metrics2 AC-13: a file that is not JSON or has another version is skipped; other rows stay", () => {
    put("a.json", results());
    put("bad.json", "{nope");
    put("v2.json", results({ version: 2 }));
    put("arr.json", "[]");
    const t = evalsTable(dir);
    expect(t.rows.map((r) => r[1])).toEqual(["a.json"]);
    expect(t.skipped).toEqual([
      "skipped: evals/results/arr.json — unknown version",
      "skipped: evals/results/bad.json — not JSON",
      "skipped: evals/results/v2.json — unknown version",
    ]);
  });

  it("metrics2 AC-13: a missing field gives empty cells, not a skip", () => {
    put("a.json", results({ totals: undefined, commit: null }));
    const t = evalsTable(dir);
    expect(t.skipped).toEqual([]);
    expect(t.rows).toEqual([
      [METRICS_FORMAT, "a.json", "2026-01-05T10:00:00.000Z", "0.6.5", null, "no", 3, null, null, null, null, null, null, null],
    ]);
  });

  it("metrics2 AC-13: an entry that exists but cannot be read is skipped", () => {
    put("a.json", results());
    mkdirSync(join(resultsDir(), "dir.json"));
    const t = evalsTable(dir);
    expect(t.rows.map((r) => r[1])).toEqual(["a.json"]);
    expect(t.skipped).toEqual(["skipped: evals/results/dir.json — cannot read"]);
  });

  it("metrics2 AC-15: free text goes through clean", () => {
    put("a.json", results({ commit: "\u001b[31mred,\"x\"", agentStack: "1\n2" }));
    const row = evalsTable(dir).rows[0];
    expect(row?.[3]).toBe("1?2");
    expect(row?.[4]).toBe('?[31mred,"x"');
    const csv = toCsv(EVALS_COLUMNS, evalsTable(dir).rows);
    expect(csv).toContain('"?[31mred,""x"""');
    expect(csv).not.toContain("\u001b");
  });
});
