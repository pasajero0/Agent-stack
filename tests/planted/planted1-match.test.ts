import { describe, expect, it } from "vitest";
import { callOutcome, plantedLines } from "../../src/planted/match.js";
import { mcnemar, wilson } from "../../src/planted/stats.js";
import { buildRows, tableLines } from "../../src/planted/table.js";
import type { CallRecord, DefectRecord, FindingRecord } from "../../src/planted/types.js";

const defect = { file: "src/a.ts", copy: "/c/copy", copyReal: "/private/c/copy" };
const lines = { first: 10, last: 12 };
/** True when a critical finding at the planted line, in file `f`, is caught: the file match of the program. */
const sameFile = (f: string, defectFile: string, copy: string, copyReal: string): boolean =>
  callOutcome([{ severity: "critical", file: f, line: 1 }], { file: defectFile, copy, copyReal }, { first: 1, last: 1 }, 0).outcome === "caught";
const crit = (line?: number, file: string | undefined = "src/a.ts"): FindingRecord => ({
  severity: "critical",
  ...(file === undefined ? {} : { file }),
  ...(line === undefined ? {} : { line }),
});

describe("planted1 match", () => {
  it("planted1 AC-6: a critical finding within the slack is caught, at slack + 1 it is not", () => {
    expect(callOutcome([crit(15)], defect, lines, 3).outcome).toBe("caught");
    expect(callOutcome([crit(7)], defect, lines, 3).outcome).toBe("caught");
    const far = callOutcome([crit(16)], defect, lines, 3);
    expect(far.outcome).toBe("missed");
    expect(far.otherCritical).toBe(1);
  });

  it("planted1 AC-6: a warning at the place is named; other critical findings are counted", () => {
    const warn: FindingRecord = { severity: "warning", file: "src/a.ts", line: 11 };
    const r = callOutcome([warn, crit(90), crit(1, "src/b.ts")], defect, lines, 3);
    expect(r.outcome).toBe("named");
    expect(r.otherCritical).toBe(2);
    expect(r.findings[0]).toEqual({ severity: "warning", file: "src/a.ts", line: 11 });
  });

  it("planted1 AC-6: plantedLines gives the lines of the replacement in the new file", () => {
    expect(plantedLines("a\nb\nold\nc\n", "old", "X\nY")).toEqual({ first: 3, last: 4 });
    expect(plantedLines("a\nb\nold\nc\n", "old", "X\nY\n")).toEqual({ first: 3, last: 4 });
    expect(plantedLines("a\nP\nQ\nc\n", "P\nQ", "R")).toEqual({ first: 2, last: 2 });
    expect(plantedLines("a\n", "zz", "X")).toBeUndefined();
  });

  it("planted1 AC-6: plantedLines finds the planted place when replace is also on an earlier line", () => {
    const text = "const a = [];\nconst b = [1];\nconst c = [2, 3);\n";
    expect(plantedLines(text, ")", "]")).toEqual({ first: 3, last: 3 });
    const at = plantedLines(text, ")", "]")!;
    expect(callOutcome([crit(3)], defect, at, 0).outcome).toBe("caught");
    expect(callOutcome([crit(1)], defect, at, 0)).toMatchObject({ outcome: "missed", note: "file only" });
  });

  it("planted1 AC-15: each of the five file forms matches", () => {
    const copy = "/var/x/copy";
    const real = "/private/var/x/copy";
    for (const f of ["src/a.ts", "./src/a.ts", "a/src/a.ts", "b/src/a.ts", `${copy}/src/a.ts`, `${real}/src/a.ts`]) {
      expect(sameFile(f, "src/a.ts", copy, real)).toBe(true);
    }
    expect(sameFile("/elsewhere/src/a.ts", "src/a.ts", copy, real)).toBe(false);
    expect(sameFile(`${copy}-other/src/a.ts`, "src/a.ts", copy, real)).toBe(false);
    expect(sameFile("src/b.ts", "src/a.ts", copy, real)).toBe(false);
    // The diff prefix applies only to a path that was relative to begin with.
    expect(sameFile(`${copy}/a/src/a.ts`, "src/a.ts", copy, real)).toBe(false);
  });

  it("planted1 AC-15: no file or no line is never caught or named", () => {
    const warn: FindingRecord = { severity: "warning", line: 11 };
    const noFile: FindingRecord = { severity: "critical", line: 11 };
    expect(callOutcome([crit(undefined), noFile, warn], defect, lines, 3).outcome).toBe("missed");
    const noLineWarn: FindingRecord = { severity: "warning", file: "src/a.ts" };
    expect(callOutcome([noLineWarn], defect, lines, 3).outcome).toBe("missed");
  });

  it("planted1 AC-15: the right file only is missed with the note file only", () => {
    const r = callOutcome([crit(99)], defect, lines, 3);
    expect(r).toMatchObject({ outcome: "missed", note: "file only" });
    expect(callOutcome([crit(11, "src/z.ts")], defect, lines, 3).note).toBeUndefined();
  });

  it("planted1 AC-15: two findings at the place count once", () => {
    const r = callOutcome([crit(10), crit(11), crit(12)], defect, lines, 3);
    expect(r.outcome).toBe("caught");
    expect(r.otherCritical).toBe(0);
  });

  it("planted1 AC-15: an absolute path in a finding is kept relative to the copy", () => {
    const r = callOutcome([crit(10, "/c/copy/src/a.ts"), crit(11, "/private/c/copy/src/a.ts")], defect, lines, 3);
    expect(r.outcome).toBe("caught");
    expect(r.findings.map((f) => f.file)).toEqual(["src/a.ts", "src/a.ts"]);
    const prefixed = callOutcome([crit(10, "/c/copy/a/src/a.ts")], defect, lines, 3);
    expect(prefixed).toMatchObject({ outcome: "missed", otherCritical: 1 });
    expect(prefixed.note).toBeUndefined();
  });
});

const call = (outcome: CallRecord["outcome"], otherCritical = 0): CallRecord => ({
  outcome,
  findings: [],
  otherCritical,
  costUsd: 0,
  seconds: 0,
});
const rec = (id: string, type: DefectRecord["type"], extra: Partial<DefectRecord>): DefectRecord => ({ id, type, ...extra });

describe("planted1 table", () => {
  it("planted1 AC-13: a no answer call is in no ans. and out of the share", () => {
    const records = [
      rec("condition-1", "condition", { tests: { outcome: "lint" }, report: call("caught"), noReport: call("no answer") }),
      rec("condition-2", "condition", { tests: { outcome: "survived" }, report: call("no answer"), noReport: call("named") }),
      rec("condition-3", "condition", { tests: { outcome: "survived" }, report: call("missed"), noReport: call("caught") }),
    ];
    const row = buildRows(records)[0]!;
    expect(row.report).toEqual({ blocks: { k: 1, n: 2 }, named: { k: 1, n: 2 }, noAnswer: 1 });
    expect(row.noReport).toEqual({ blocks: { k: 1, n: 2 }, named: { k: 2, n: 2 }, noAnswer: 1 });
  });

  it("planted1 AC-7: the Wilson and McNemar examples", () => {
    const a = wilson(18, 30);
    expect([a.share, a.low, a.high].map((x) => x.toFixed(2))).toEqual(["0.60", "0.42", "0.75"]);
    const b = wilson(21, 29);
    expect([b.share, b.low, b.high].map((x) => x.toFixed(2))).toEqual(["0.72", "0.54", "0.85"]);
    expect(mcnemar(2, 5).toFixed(2)).toBe("0.45");
    expect(mcnemar(0, 0)).toBe(1);
    expect(mcnemar(0, 12)).toBeLessThan(0.05);
  });

  it("planted1 AC-7: the printed lines have the form of the spec table", () => {
    const records = [
      rec("condition-1", "condition", { tests: { outcome: "lint" }, report: call("caught", 2), noReport: call("named", 1) }),
      rec("condition-2", "condition", { tests: { outcome: "related only" }, report: call("missed"), noReport: call("caught") }),
      rec("boundary-1", "boundary", { tests: { outcome: "survived" }, report: call("caught"), noReport: call("missed") }),
      rec("wrong-value-3", "wrong-value", { stale: true, tests: { outcome: "survived" } }),
      rec("error-path-1", "error-path", { tests: { outcome: "baseline red" } }),
    ];
    const out = tableLines(records, { costUsd: 21.4, durationSec: 6730, commit: "abc1234", version: "0.7.6" });
    expect(out[0]).toMatch(/^type\s+tests\s+related\s+reviewer, report\s+reviewer, no report$/);
    expect(out[1]).toMatch(/^\s+caught\s+only\s+blocks\s+named\s+no ans\.\s+blocks\s+named\s+no ans\.$/);
    expect(out[2]).toMatch(/^condition\s+1\/2\s+1\s+1\/2\s+1\/2\s+0\s+1\/2\s+2\/2\s+0$/);
    expect(out.filter((l) => /^(boundary|missing-check|wrong-value|error-path|removed-call)\s/.test(l))).toHaveLength(5);
    expect(out.find((l) => l.startsWith("total"))).toMatch(
      /^total\s+1\/3 0\.33 \[[\d.]+–[\d.]+\] · 2\/3 0\.67 \[[\d.]+–[\d.]+\] · 1\/3 0\.33 \[[\d.]+–[\d.]+\]$/,
    );
    expect(out).toContain("tests by check: lint 1 · verify 0 · test 0 · timeout 0 · related only 1 · survived 1 · baseline red 1");
    expect(out).toContain("paired: caught only with the report 2, only without 1, McNemar p 1.00: no difference shown");
    expect(out).toContain("other critical findings: 2 with the report, 1 without");
    expect(out[out.length - 1]).toBe("stale: 1 (wrong-value-3) · $21.40 · 1:52:10 · commit abc1234 · agent-stack 0.7.6");
  });
});
