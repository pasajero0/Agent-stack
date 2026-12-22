/** driverout1 task 6: the three tables that stay are in src/journal and keep the bytes of 0.7.2. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runImports } from "../helpers/run-imports.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "driverout1-tables-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function put(rel: string, text: string): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

const TOTALS = { tasks: 2, tries: 6, pass1: 0.67, passK: 0.5, costUsd: 1.5, costUnknownCalls: 1, durationSec: 120 };

/** A comma, a quote, a line break, an empty value, a defect with two tests, and missing numbers. */
function input(): void {
  const first = { version: 1, startedAt: "2026-01-05T10:00:00.000Z", agentStack: "0.7.2", commit: 'a,b"c\nd', dirty: false, k: 3, totals: TOTALS };
  const second = { version: 1, startedAt: "2026-01-06T10:00:00.000Z", agentStack: "", commit: null, dirty: true, totals: { tasks: 1 } };
  put("evals/results/a.json", JSON.stringify(first));
  put("evals/results/b.json", JSON.stringify(second));
  put(
    "docs/defects.md",
    [
      "| # | Date | Defect | Found by | Class | Cause | Escaped? | Closed by | Test |",
      "|---|---|---|---|---|---|---|---|---|",
      '| 2 | 1/1 | text | audit | env (was design) | cause, "q" | no | 0.4.1 `a` | yes (`x.test.ts`, `y.test.ts`) |',
      "| 1 | 2/1 |  | audit | design |  | yes | open | — |",
      "| 3 | 3/1 | text | audit | dup | two words | no | — | yes |",
      "",
    ].join("\n"),
  );
  put(
    ".claude/tmp/health.jsonl",
    [
      JSON.stringify({ at: "a,b", sha: 'x"y', run: "l1\nl2", metrics: { maxFileLines: 464, other: null }, limits: { maxFileLines: 400 }, broken: ["maxFileLines"] }),
      JSON.stringify({ at: "", metrics: { a: 1 } }),
      "",
    ].join("\n"),
  );
}

/** Taken once from the code of 0.7.2 (`src/run/reports/metrics/`) for the input above. */
const EVALS =
  "format,file,started_at,release,commit,dirty,k,tasks,tries,pass1,pass_k,cost_usd,cost_unknown_calls,duration_sec\n" +
  '1,a.json,2026-01-05T10:00:00.000Z,0.7.2,"a,b""c?d",no,3,2,6,0.67,0.5,1.500000,1,120\n' +
  "1,b.json,2026-01-06T10:00:00.000Z,,,yes,,1,,,,,,\n";
const DEFECTS =
  "format,number,date,cause,class,guarded,release,escaped\n" +
  "1,1,2/1,,design,no,,yes\n" +
  '1,2,1/1,"cause, ""q""",env,yes,0.4.1,no\n' +
  "1,3,3/1,two words,dup,yes,,no\n";
const HEALTH =
  "format,at,commit,run_id,measure,value,limit,broke\n" +
  '1,"a,b","x""y",l1?l2,maxFileLines,464,400,yes\n' +
  '1,"a,b","x""y",l1?l2,other,,,no\n' +
  "1,,,,a,1,,\n";

describe("driverout1: the three metrics tables that stay", () => {
  it("driverout1 AC-6: evals.csv, defects.csv and health.csv have the bytes of 0.7.2 for the same input", async () => {
    const { toCsv } = await import("../../src/journal/csv.js");
    const { EVALS_COLUMNS, evalsTable } = await import("../../src/journal/evals-table.js");
    const { DEFECTS_COLUMNS, defectsTable } = await import("../../src/journal/defects-table.js");
    const { HEALTH_COLUMNS, healthTable } = await import("../../src/journal/health-table.js");
    input();
    const evals = evalsTable(dir);
    const defects = defectsTable(dir);
    const health = healthTable(dir);
    expect([...evals.skipped, ...defects.skipped, ...health.skipped]).toEqual([]);
    expect(toCsv(EVALS_COLUMNS, evals.rows)).toBe(EVALS);
    expect(toCsv(DEFECTS_COLUMNS, defects.rows)).toBe(DEFECTS);
    expect(toCsv(HEALTH_COLUMNS, health.rows)).toBe(HEALTH);
  });

  it("driverout1 AC-3: src/journal imports nothing from src/run", () => {
    expect(runImports(["src/journal"])).toEqual([]);
  });
});
