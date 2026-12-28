import { describe, expect, it } from "vitest";
import { callOutcome } from "../../src/planted/match.js";
import type { FindingRecord } from "../../src/planted/types.js";

const defect = { file: "src/a.ts", copy: "/c/copy", copyReal: "/private/c/copy" };
const lines = { first: 10, last: 12 };
const finding = (file: string, line?: number): FindingRecord => ({ severity: "critical", file, ...(line === undefined ? {} : { line }) });

describe("planted2 line inside the file name", () => {
  it("a file with :<line> and no line field is caught at that line, and the record keeps the clean file and the line", () => {
    const r = callOutcome([finding("src/a.ts:11")], defect, lines, 0);
    expect(r.outcome).toBe("caught");
    expect(r.findings).toEqual([{ severity: "critical", file: "src/a.ts", line: 11 }]);
  });

  it("a range :41-45 takes the first number", () => {
    const r = callOutcome([finding("src/a.ts:10-45")], defect, lines, 0);
    expect(r.outcome).toBe("caught");
    expect(r.findings[0]).toEqual({ severity: "critical", file: "src/a.ts", line: 10 });
    expect(callOutcome([finding("src/a.ts:41-45")], defect, lines, 0).outcome).toBe("missed");
  });

  it("a finding with its own line keeps it; the suffix is only cut from the file", () => {
    const r = callOutcome([finding("src/a.ts:90", 11)], defect, lines, 0);
    expect(r.outcome).toBe("caught");
    expect(r.findings).toEqual([{ severity: "critical", file: "src/a.ts", line: 11 }]);
  });

  it("a suffix that is not a whole number stays in the file name", () => {
    const r = callOutcome([finding("src/a.ts:x")], defect, lines, 0);
    expect(r.outcome).toBe("missed");
    expect(r.findings[0]?.file).toBe("src/a.ts:x");
  });

  it("an absolute path inside the copy with a suffix is caught", () => {
    expect(callOutcome([finding("/c/copy/src/a.ts:12")], defect, lines, 0).outcome).toBe("caught");
  });
});
