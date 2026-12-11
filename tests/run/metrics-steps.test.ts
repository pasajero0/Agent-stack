import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectStats } from "../../src/run/reports/stats/collect.js";
import { METRICS_FORMAT, toCsv, type Cell } from "../../src/run/reports/metrics/csv.js";
import { STEPS_COLUMNS, stepsRows } from "../../src/run/reports/metrics/steps-table.js";
import type { RunFile } from "../../src/run/core/types/types.js";

const NOW = new Date("2026-01-05T00:10:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-steps-"));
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

const usage = (i: number, o: number, cr: number, cw: number) => ({
  input_tokens: i, output_tokens: o, cache_read_input_tokens: cr, cache_creation_input_tokens: cw,
});

/** A call file as callClaude writes it, with a result object. */
const callFile = (cost: unknown, u: Record<string, unknown>) => ({
  argv: ["claude"], exitCode: 0,
  result: { type: "result", subtype: "success", total_cost_usd: cost, usage: u, modelUsage: { x: { inputTokens: 999 } } },
});

const head = (step: string, n: number, limit = "") => `-> ${step} · implement · opus · call ${n}${limit} ...`;

const A = "r-20260101-000000";
const B = "r-20260102-000000";

const t = (s: string): string => `2026-01-02T00:${s}.000Z`;

const cellOf = (row: Cell[] | undefined, col: string): Cell => {
  const i = STEPS_COLUMNS.indexOf(col);
  if (i < 0) throw new Error(`no column ${col}`);
  return row?.[i] ?? null;
};

const rowsOf = (): Cell[][] => stepsRows(dir, collectStats(dir, NOW).runs);

describe("metrics steps table", () => {
  it("metrics1 AC-3: columns in the spec order; header from STEPS_COLUMNS", () => {
    expect([...STEPS_COLUMNS]).toEqual([
      "format", "run_id", "step_no", "step", "task", "start", "seconds", "calls", "cost_usd",
      "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "reads",
    ]);
    const text = toCsv(STEPS_COLUMNS, []);
    expect(text).toBe(`${STEPS_COLUMNS.join(",")}\n`);
  });

  it("metrics1 AC-3: links calls by head lines in the window and sums cost, tokens and reads", () => {
    putRun(run(B, {
      calls: 3,
      steps: [
        { step: "implement:T1", start: t("00:00"), end: t("01:00") },
        { step: "gate:accept", start: t("01:00"), end: t("03:00") },
        { step: "review:T1", start: t("03:00"), end: t("04:30") },
      ],
    }));
    putRun(run(A, { steps: [{ step: "spec", start: "2026-01-01T00:00:00.000Z", end: "2026-01-01T00:00:10.000Z" }] }));
    putLog(B, [
      [t("00:00"), "implement:T1", "step implement:T1"],
      [t("00:01"), "implement:T1", head("implement:T1", 1, "/40")],
      [t("00:02"), "implement:T1", "· Read src/a.ts"],
      [t("00:03"), "implement:T1", "· Read src/b.ts"],
      [t("00:04"), "implement:T1", "· Grep foo"],
      [t("00:05"), "implement:T1", "· Glob **/*.ts"],
      [t("00:20"), "implement:T1", "ok in 19s"],
      [t("00:30"), "implement:T1", head("implement:T1", 2)],
      [t("00:40"), "implement:T1", "· Read src/c.ts"],
      [t("03:10"), "review:T1", head("review:T1", 3)],
      [t("03:20"), "review:T1", "· Read src/a.ts"],
    ]);
    putCall(B, "1-implement.json", callFile(0.5, usage(10, 20, 30, 40)));
    putCall(B, "2-implement.json", callFile(0.25, usage(1, 2, 3, 4)));
    putCall(B, "3-review.json", callFile(0.125, usage(5, 6, 7, 8)));

    const rows = rowsOf();
    expect(rows.map((r) => [cellOf(r, "run_id"), cellOf(r, "step_no")])).toEqual([
      [A, 1], [B, 1], [B, 2], [B, 3],
    ]);
    const [, impl, gate, review] = rows;
    expect(cellOf(impl, "format")).toBe(METRICS_FORMAT);
    expect(cellOf(impl, "step")).toBe("implement:T1");
    expect(cellOf(impl, "task")).toBe("T1");
    expect(cellOf(impl, "start")).toBe(t("00:00"));
    expect(cellOf(impl, "seconds")).toBe(60);
    expect(cellOf(impl, "calls")).toBe(2);
    expect(cellOf(impl, "cost_usd")).toBe((0.75).toFixed(6));
    expect(cellOf(impl, "input_tokens")).toBe(11);
    expect(cellOf(impl, "output_tokens")).toBe(22);
    expect(cellOf(impl, "cache_read_tokens")).toBe(33);
    expect(cellOf(impl, "cache_write_tokens")).toBe(44);
    expect(cellOf(impl, "reads")).toBe(3); // Grep and Glob are not reads (m2)

    expect(cellOf(gate, "task")).toBeNull();
    expect(cellOf(gate, "seconds")).toBe(120);
    expect(cellOf(gate, "calls")).toBe(0);
    expect(cellOf(gate, "reads")).toBe(0);

    expect(cellOf(review, "task")).toBe("T1");
    expect(cellOf(review, "calls")).toBe(1);
    expect(cellOf(review, "cost_usd")).toBe((0.125).toFixed(6));
    expect(cellOf(review, "input_tokens")).toBe(5);
    expect(cellOf(review, "cache_write_tokens")).toBe(8);
    expect(cellOf(review, "reads")).toBe(1);
  });

  it("metrics1 AC-3: a call with no head line or a head line outside every window counts in no row", () => {
    putRun(run(B, {
      calls: 3,
      steps: [
        { step: "implement:T1", start: t("00:00"), end: t("01:00") },
        { step: "checks:T1", start: t("02:00"), end: t("03:00") },
      ],
    }));
    putLog(B, [
      [t("00:10"), "implement:T1", head("implement:T1", 1)],
      [t("01:30"), "implement:T1", head("implement:T1", 2)], // in the gap: no window
      [t("01:40"), "implement:T1", "· Read src/gap.ts"],
      [t("03:30"), "checks:T1", "· Read src/after.ts"], // after the last end
      [t("02:10"), "checks:T1", "-> checks:T1 · call 3"], // not a head line: no ` ...`
    ]);
    putCall(B, "1-implement.json", callFile(1, usage(1, 1, 1, 1)));
    putCall(B, "2-implement.json", callFile(100, usage(100, 100, 100, 100)));
    putCall(B, "3-implement.json", callFile(100, usage(100, 100, 100, 100)));
    const [impl, checks] = rowsOf();
    expect(cellOf(impl, "calls")).toBe(1);
    expect(cellOf(impl, "cost_usd")).toBe((1).toFixed(6));
    expect(cellOf(impl, "input_tokens")).toBe(1);
    expect(cellOf(impl, "reads")).toBe(0);
    expect(cellOf(checks, "task")).toBe("T1");
    expect(cellOf(checks, "calls")).toBe(0);
    expect(cellOf(checks, "input_tokens")).toBe(0);
    expect(cellOf(checks, "reads")).toBe(0);
  });

  it("metrics1 AC-3: window ends are inclusive; a line in two windows belongs to the earlier entry", () => {
    putRun(run(B, {
      calls: 2,
      steps: [
        { step: "implement:T1", start: t("00:00"), end: t("01:00") },
        { step: "checks:T1", start: t("01:00"), end: t("02:00") },
      ],
    }));
    putLog(B, [
      [t("00:00"), "implement:T1", "· Read src/start.ts"],
      [t("01:00"), "implement:T1", head("implement:T1", 1)],
      [t("01:00"), "implement:T1", "· Read src/edge.ts"],
      [t("02:00"), "checks:T1", head("checks:T1", 2)],
    ]);
    putCall(B, "1-implement.json", callFile(1, usage(1, 1, 1, 1)));
    putCall(B, "2-implement.json", callFile(2, usage(2, 2, 2, 2)));
    const [impl, checks] = rowsOf();
    expect(cellOf(impl, "calls")).toBe(1);
    expect(cellOf(impl, "reads")).toBe(2);
    expect(cellOf(checks, "calls")).toBe(1);
    expect(cellOf(checks, "input_tokens")).toBe(2);
    expect(cellOf(checks, "reads")).toBe(0);
  });

  it("metrics1 AC-7: a missing, unreadable, duplicated or result-less call file empties cost and tokens", () => {
    const cases: [string, () => void][] = [
      ["missing", () => undefined],
      ["not JSON", () => putCall(B, "2-implement.json", "{not json")],
      ["duplicated", () => {
        putCall(B, "2-implement.json", callFile(1, usage(1, 1, 1, 1)));
        putCall(B, "2-review.json", callFile(1, usage(1, 1, 1, 1)));
      }],
      ["result string", () => putCall(B, "2-implement.json", { argv: [], exitCode: 1, result: "boom" })],
      ["no result", () => putCall(B, "2-implement.json", { argv: [], exitCode: 0 })],
    ];
    for (const [why, make] of cases) {
      rmSync(runPath(B), { recursive: true, force: true });
      putRun(run(B, { calls: 2, steps: [{ step: "implement:T1", start: t("00:00"), end: t("01:00") }] }));
      putLog(B, [
        [t("00:01"), "implement:T1", head("implement:T1", 1)],
        [t("00:02"), "implement:T1", "· Read a"],
        [t("00:30"), "implement:T1", head("implement:T1", 2)],
      ]);
      putCall(B, "1-implement.json", callFile(1, usage(1, 1, 1, 1)));
      make();
      const [row] = rowsOf();
      expect(cellOf(row, "calls"), why).toBe(2);
      expect(cellOf(row, "reads"), why).toBe(1);
      for (const c of ["cost_usd", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"]) {
        expect(cellOf(row, c), `${why}: ${c}`).toBeNull();
      }
    }
  });

  it("metrics1 AC-7: a bad usage field empties that token cell; a bad total_cost_usd empties cost_usd", () => {
    putRun(run(B, { calls: 2, steps: [{ step: "implement:T1", start: t("00:00"), end: t("01:00") }] }));
    putLog(B, [
      [t("00:01"), "implement:T1", head("implement:T1", 1)],
      [t("00:30"), "implement:T1", head("implement:T1", 2)],
    ]);
    putCall(B, "1-implement.json", callFile(0.5, usage(1, 2, 3, 4)));
    putCall(B, "2-implement.json", callFile("0.5", { input_tokens: -1, output_tokens: 1.5, cache_read_input_tokens: 3 }));
    const [row] = rowsOf();
    expect(cellOf(row, "calls")).toBe(2);
    expect(cellOf(row, "cost_usd")).toBeNull();
    expect(cellOf(row, "input_tokens")).toBeNull();
    expect(cellOf(row, "output_tokens")).toBeNull();
    expect(cellOf(row, "cache_read_tokens")).toBe(6);
    expect(cellOf(row, "cache_write_tokens")).toBeNull();
  });

  it("metrics1 AC-7: no readable progress.log empties calls, cost, tokens and reads of every step row", () => {
    putRun(run(B, {
      calls: 1,
      steps: [
        { step: "implement:T1", start: t("00:00"), end: t("01:00") },
        { step: "gate:accept", start: t("01:00"), end: t("02:00") },
      ],
    }));
    putCall(B, "1-implement.json", callFile(1, usage(1, 1, 1, 1)));
    for (const make of [() => undefined, () => mkdirSync(join(runPath(B), "progress.log"))]) {
      make();
      const rows = rowsOf();
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(cellOf(row, "seconds")).toBe(60);
        for (const c of ["calls", "cost_usd", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "reads"]) {
          expect(cellOf(row, c), c).toBeNull();
        }
      }
    }
  });

  it("metrics1 AC-7: an open entry in the middle of a run has no seconds; later rows keep their calls and reads", () => {
    putRun(run(B, {
      calls: 3,
      status: "waiting",
      steps: [
        { step: "implement:T1", start: t("00:00"), end: null }, // a crash
        { step: "implement:T1", start: t("02:00"), end: t("03:00") },
        { step: "gate:accept", start: t("03:00"), end: null }, // the last entry: open to no end
      ],
    }));
    putLog(B, [
      [t("00:10"), "implement:T1", head("implement:T1", 1)],
      [t("01:59"), "implement:T1", "· Read src/late.ts"], // just before the next start: still the open entry
      [t("02:00"), "implement:T1", head("implement:T1", 2)],
      [t("02:30"), "implement:T1", "· Read src/a.ts"],
      [t("09:00"), "gate:accept", head("gate:accept", 3)],
    ]);
    putCall(B, "1-implement.json", callFile(1, usage(1, 1, 1, 1)));
    putCall(B, "2-implement.json", callFile(2, usage(2, 2, 2, 2)));
    putCall(B, "3-implement.json", callFile(4, usage(4, 4, 4, 4)));
    const [crash, again, gate] = rowsOf();
    expect(cellOf(crash, "seconds")).toBeNull();
    expect(cellOf(crash, "calls")).toBe(1);
    expect(cellOf(crash, "reads")).toBe(1);
    expect(cellOf(again, "seconds")).toBe(60);
    expect(cellOf(again, "calls")).toBe(1);
    expect(cellOf(again, "input_tokens")).toBe(2);
    expect(cellOf(again, "reads")).toBe(1);
    expect(cellOf(gate, "seconds")).toBeNull();
    expect(cellOf(gate, "calls")).toBe(1);
    expect(cellOf(gate, "cost_usd")).toBe((4).toFixed(6));
  });
});
