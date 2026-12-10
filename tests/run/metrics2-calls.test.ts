import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CALL_KINDS, CALL_ROLES } from "../../src/run/reports/stats/calls.js";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { statsJson } from "../../src/run/reports/stats/format.js";
import { METRICS_FORMAT, toCsv, type Cell } from "../../src/run/reports/metrics/csv.js";
import { CALLS_COLUMNS, callsRows } from "../../src/run/reports/metrics/calls-table.js";
import { STEPS_COLUMNS, stepsRows } from "../../src/run/reports/metrics/steps-table.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-05T00:10:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics2-calls-"));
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

const runPath = (id: string): string => join(dir, ".claude", "tmp", "runs", id);

function putRun(body: RunFile): void {
  mkdirSync(runPath(body.id), { recursive: true });
  writeFileSync(join(runPath(body.id), "run.json"), JSON.stringify({ ...body, names: "jira" }));
}

/** progress.log as Progress writes it: `<ISO time>\t<step>\t<text>`. */
function putLog(id: string, lines: [string, string, string][]): void {
  writeFileSync(join(runPath(id), "progress.log"), lines.map((l) => `${l.join("\t")}\n`).join(""));
}

function putCall(id: string, name: string, body: unknown): void {
  const d = join(runPath(id), "calls");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, name), typeof body === "string" ? body : JSON.stringify(body));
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

const usage = (i: number, o: number, cr: number, cw: number) => ({
  input_tokens: i, output_tokens: o, cache_read_input_tokens: cr, cache_creation_input_tokens: cw,
});

// Result objects as in tests/run/stats-calls.test.ts.
const OK_REVIEW = {
  type: "result", subtype: "success", is_error: false, num_turns: 2, duration_ms: 1500, total_cost_usd: 0.1,
  usage: usage(10, 20, 30, 40), permission_denials: [{}, {}],
  structured_output: { spec: "pass", quality: "pass", verifyProves: true, findings: [] },
};
const BAD_SCHEMA = { type: "result", subtype: "success", is_error: false, num_turns: 4, total_cost_usd: 0.4 };
const MAX_TURNS = { type: "result", subtype: "error_max_turns", is_error: true, num_turns: 60, total_cost_usd: 1 };

const ARGV = ["claude", "-p", "--model", "opus", "--effort", "high", "--max-turns", "60"];
const rec = (result: unknown, argv: unknown = ARGV, exitCode: unknown = 0): unknown => ({ argv, exitCode, result });

const head = (step: string, n: number) => `-> ${step} · implement · opus · call ${n} ...`;

const A = "r-20260101-000000";
const B = "r-20260102-000000";

const t = (s: string): string => `2026-01-02T00:${s}.000Z`;

const cellOf = (row: Cell[] | undefined, col: string): Cell => {
  const i = CALLS_COLUMNS.indexOf(col);
  if (i < 0) throw new Error(`no column ${col}`);
  return row?.[i] ?? null;
};

const stats = () => collectStats(dir, NOW);
const rowsOf = (): Cell[][] => callsRows(dir, stats().runs);

/** One run with call 1 and nothing else, so each case below reads one row. */
function oneCall(body: unknown, withLog = true): Cell[] {
  rmSync(runPath(B), { recursive: true, force: true });
  putRun(run(B, { calls: 1, steps: [{ step: "implement:T1", start: t("00:00"), end: t("01:00") }] }));
  if (withLog) putLog(B, [[t("00:01"), "implement:T1", head("implement:T1", 1)]]);
  putCall(B, "1-review.json", body); // OK_REVIEW fits the review schema
  const rows = rowsOf();
  expect(rows).toHaveLength(1);
  return rows[0] as Cell[];
}

const VALUE_CELLS = ["turns", "duration_ms", "cost_usd", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "denials"];

describe("metrics2 calls table", () => {
  it("metrics2 AC-5: columns in the spec order; header from CALLS_COLUMNS", () => {
    expect([...CALLS_COLUMNS]).toEqual([
      "format", "run_id", "call_no", "role", "step_no", "step", "model", "effort", "outcome", "turns", "duration_ms",
      "cost_usd", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "denials",
    ]);
    expect(toCsv(CALLS_COLUMNS, [])).toBe(`${CALLS_COLUMNS.join(",")}\n`);
  });

  it("metrics2 AC-5: one row per counted call file; outcome counts equal run --stats --json per run and role", () => {
    // B first on disk: the rows still sort by run id.
    putRun(run(B, {
      calls: 3,
      steps: [
        { step: "implement:T1", start: t("00:00"), end: t("01:00") },
        { step: "gate:accept", start: t("01:00"), end: t("02:00") },
        { step: "review:T1", start: t("02:00"), end: t("03:00") },
      ],
    }));
    putLog(B, [
      [t("00:01"), "implement:T1", head("implement:T1", 1)],
      [t("02:01"), "review:T1", head("review:T1", 3)],
      [t("02:30"), "review:T1", head("review:T1", 2)],
    ]);
    putCall(B, "1-implement.json", rec(MAX_TURNS));
    // Two files with one number: two rows, sorted by file name (D9).
    putCall(B, "2-review.json", rec(OK_REVIEW));
    putCall(B, "2-plan.json", rec(BAD_SCHEMA));
    putCall(B, "3-review.json", rec("boom", ARGV, null));
    // Not counted by readCalls: no row.
    putCall(B, "9-review.json", rec(OK_REVIEW));
    putCall(B, "notes.txt", "x");

    putRun(run(A, { calls: 4, steps: [{ step: "spec", start: t("00:00"), end: t("01:00") }] }));
    putLog(A, [[t("00:10"), "spec", head("spec", 1)]]);
    putCall(A, "1-review.json", rec(OK_REVIEW, ["claude", "--model", "sonnet"]));
    putCall(A, "10-review.json", rec(OK_REVIEW)); // outside 1..4: not counted
    putCall(A, "2-review.json", "{not json");
    putCall(A, "4-review.json", rec("boom", ARGV, 1));
    // 3 is missing: no row (m3).

    const s = stats();
    const rows = callsRows(dir, s.runs);
    expect(rows.map((r) => [cellOf(r, "run_id"), cellOf(r, "call_no"), cellOf(r, "role")])).toEqual([
      [A, 1, "review"], [A, 2, "review"], [A, 4, "review"],
      [B, 1, "implement"], [B, 2, "plan"], [B, 2, "review"], [B, 3, "review"],
    ]);
    expect(rows.map((r) => cellOf(r, "outcome"))).toEqual(["ok", "unreadable", "infra", "max-turns", "schema", "ok", "killed"]);
    for (const r of rows) expect(cellOf(r, "format")).toBe(METRICS_FORMAT);

    // Per run and role, each outcome count equals run --stats --json.
    const json = statsJson(s) as { runs: { id: string; calls: { byRole: Record<string, Record<string, number>> } }[] };
    for (const jr of json.runs) {
      for (const role of CALL_ROLES) {
        for (const kind of CALL_KINDS) {
          const n = rows.filter((r) => cellOf(r, "run_id") === jr.id && cellOf(r, "role") === role && cellOf(r, "outcome") === kind).length;
          expect(n, `${jr.id} ${role} ${kind}`).toBe(jr.calls.byRole[role]?.[kind]);
        }
      }
    }

    // step_no and step equal the steps.csv row whose linked calls hold N.
    const steps = stepsRows(dir, s.runs);
    const stepRow = (id: string, no: Cell) =>
      steps.find((r) => r[STEPS_COLUMNS.indexOf("run_id")] === id && r[STEPS_COLUMNS.indexOf("step_no")] === no);
    const linked = rows.map((r) => [cellOf(r, "run_id"), cellOf(r, "call_no"), cellOf(r, "step_no"), cellOf(r, "step")]);
    expect(linked).toEqual([
      [A, 1, 1, "spec"], [A, 2, null, null], [A, 4, null, null],
      [B, 1, 1, "implement:T1"], [B, 2, 3, "review:T1"], [B, 2, 3, "review:T1"], [B, 3, 3, "review:T1"],
    ]);
    for (const [id, , no, step] of linked) {
      if (no === null) continue;
      const sr = stepRow(id as string, no);
      expect(sr?.[STEPS_COLUMNS.indexOf("step")]).toBe(step);
      expect(sr?.[STEPS_COLUMNS.indexOf("calls")]).toBeGreaterThan(0);
    }
    expect(stepRow(B, 3)?.[STEPS_COLUMNS.indexOf("calls")]).toBe(2); // calls 2 and 3

    // The values of one full call file.
    const ok = rows[5];
    expect(cellOf(ok, "model")).toBe("opus");
    expect(cellOf(ok, "effort")).toBe("high");
    expect(cellOf(ok, "turns")).toBe(2);
    expect(cellOf(ok, "duration_ms")).toBe(1500);
    expect(cellOf(ok, "cost_usd")).toBe((0.1).toFixed(6));
    expect(cellOf(ok, "input_tokens")).toBe(10);
    expect(cellOf(ok, "output_tokens")).toBe(20);
    expect(cellOf(ok, "cache_read_tokens")).toBe(30);
    expect(cellOf(ok, "cache_write_tokens")).toBe(40);
    expect(cellOf(ok, "denials")).toBe(2);
    expect(cellOf(rows[0], "model")).toBe("sonnet");
    expect(cellOf(rows[0], "effort")).toBeNull(); // m2: no --effort

    const parsed = parseCsv(toCsv(CALLS_COLUMNS, rows));
    expect(parsed[0]).toEqual([...CALLS_COLUMNS]);
    for (const line of parsed.slice(1)) expect(line).toHaveLength(CALLS_COLUMNS.length);
  });

  it("metrics2 AC-12: argv not an array of strings, or no value after --model/--effort, empties model and effort", () => {
    const cases: [string, unknown][] = [
      ["no argv", { exitCode: 0, result: OK_REVIEW }],
      ["argv a string", rec(OK_REVIEW, "claude --model opus --effort high")],
      ["argv with a number", rec(OK_REVIEW, ["claude", "--model", "opus", "--effort", "high", 3])],
      ["--model last, no value", rec(OK_REVIEW, ["claude", "-p", "--model"])],
      ["no flags", rec(OK_REVIEW, ["claude", "-p"])],
    ];
    for (const [why, body] of cases) {
      const row = oneCall(body);
      expect(cellOf(row, "outcome"), why).toBe("ok");
      expect(cellOf(row, "model"), why).toBeNull();
      expect(cellOf(row, "effort"), why).toBeNull();
    }
  });

  it("metrics2 AC-12: a call file without a usable value empties that cell", () => {
    const row = oneCall(rec({
      ...OK_REVIEW, num_turns: -1, duration_ms: 1.5, total_cost_usd: "0.1",
      usage: { input_tokens: -1, output_tokens: 1.5, cache_read_input_tokens: 3 }, permission_denials: "x",
    }));
    expect(cellOf(row, "outcome")).toBe("ok");
    expect(cellOf(row, "turns")).toBeNull();
    expect(cellOf(row, "duration_ms")).toBeNull();
    expect(cellOf(row, "cost_usd")).toBeNull();
    expect(cellOf(row, "input_tokens")).toBeNull();
    expect(cellOf(row, "output_tokens")).toBeNull();
    expect(cellOf(row, "cache_read_tokens")).toBe(3);
    expect(cellOf(row, "cache_write_tokens")).toBeNull();
    expect(cellOf(row, "denials")).toBeNull();

    const strings = oneCall(rec({ ...OK_REVIEW, num_turns: "2", duration_ms: -5, total_cost_usd: null, usage: "x" }));
    for (const c of ["turns", "duration_ms", "cost_usd", "input_tokens", "cache_write_tokens"]) expect(cellOf(strings, c), c).toBeNull();
    expect(cellOf(strings, "denials")).toBe(2);

    const zero = oneCall(rec({ ...OK_REVIEW, num_turns: 0, duration_ms: 0, total_cost_usd: 0, permission_denials: [] }));
    expect([cellOf(zero, "turns"), cellOf(zero, "duration_ms"), cellOf(zero, "cost_usd"), cellOf(zero, "denials")]).toEqual([
      0, 0, (0).toFixed(6), 0,
    ]);
  });

  it("metrics2 AC-12: a result string or an unreadable file empties every value cell", () => {
    const cases: [string, unknown, string][] = [
      ["killed", rec("boom", ARGV, null), "killed"],
      ["infra", rec("boom", ARGV, 1), "infra"],
      ["not JSON", "{not json", "unreadable"],
      ["no result", { argv: ARGV, exitCode: 0 }, "unreadable"],
    ];
    for (const [why, body, outcome] of cases) {
      const row = oneCall(body);
      expect(cellOf(row, "outcome"), why).toBe(outcome);
      expect(cellOf(row, "step"), why).toBe("implement:T1");
      for (const c of VALUE_CELLS) expect(cellOf(row, c), `${why}: ${c}`).toBeNull();
    }
    // The argv still names the model when the file is JSON.
    expect(cellOf(oneCall(rec("boom", ARGV, null)), "model")).toBe("opus");
  });

  it("metrics2 AC-12: no readable progress.log or no head line empties step_no and step", () => {
    const noLog = oneCall(rec(OK_REVIEW), false);
    expect(cellOf(noLog, "step_no")).toBeNull();
    expect(cellOf(noLog, "step")).toBeNull();
    expect(cellOf(noLog, "turns")).toBe(2);

    rmSync(runPath(B), { recursive: true, force: true });
    putRun(run(B, { calls: 2, steps: [{ step: "implement:T1", start: t("00:00"), end: t("01:00") }] }));
    mkdirSync(join(runPath(B), "progress.log")); // not readable as a file
    putCall(B, "1-implement.json", rec(OK_REVIEW));
    putCall(B, "2-implement.json", rec(OK_REVIEW));
    for (const row of rowsOf()) {
      expect(cellOf(row, "step_no")).toBeNull();
      expect(cellOf(row, "step")).toBeNull();
    }

    rmSync(join(runPath(B), "progress.log"), { recursive: true, force: true });
    putLog(B, [
      [t("00:10"), "implement:T1", head("implement:T1", 1)],
      [t("05:00"), "implement:T1", head("implement:T1", 2)], // outside every window
    ]);
    const [linked, outside] = rowsOf();
    expect(cellOf(linked, "step_no")).toBe(1);
    expect(cellOf(outside, "step_no")).toBeNull();
    expect(cellOf(outside, "step")).toBeNull();
  });

  it("metrics2 AC-15: a model with a comma, a quote and an ANSI code round-trips through a CSV reader", () => {
    const model = 'op,"us"\u001b[31m\r\nx';
    const row = oneCall(rec(OK_REVIEW, ["claude", "--model", model, "--effort", "hi\u001b[0m"]));
    const parsed = parseCsv(toCsv(CALLS_COLUMNS, [row]));
    expect(parsed).toHaveLength(2);
    const line = parsed[1] as string[];
    expect(line).toHaveLength(CALLS_COLUMNS.length);
    expect(line[CALLS_COLUMNS.indexOf("model")]).toBe('op,"us"?[31m??x');
    expect(line[CALLS_COLUMNS.indexOf("effort")]).toBe("hi?[0m");
  });
});
