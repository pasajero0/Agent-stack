import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatFindings, parseFindings, readFindings, writeReviewFiles } from "../../src/run/flows/planner/spec-findings.js";
import type { SpecOutput } from "../../src/run/core/rules/schemas.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "spec-findings-write-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const stageDir = (): string => join(dir, ".claude/tmp/s1");

function answer(over: Partial<SpecOutput>): SpecOutput {
  return { specPath: "docs/specs/s1/SPEC.md", summary: "s", needsHumanDecision: [], fullPasses: 0, findings: [], excerpts: "", ...over };
}

describe("formatFindings", () => {
  it("review1 AC-9: round trip gives one cleaned finding per input, a '|' in text stays", () => {
    const md = formatFindings({
      passes: 2,
      findings: [
        { severity: "critical", open: true, section: "Gate\ncard|x", line: "4|5\r\n6", text: "bad one\u001B[31m x\u009B | y" },
        { severity: "warning", open: false, section: "N F|R", line: "\u000060", text: "  two\n\nlines | here  " },
        { severity: "suggestion", open: false, section: "A", line: "", text: "ok" },
      ],
    });
    const lines = md.trim().split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("Full passes: 2");
    const r = parseFindings(md);
    expect(r.passes).toBe(2);
    expect(r.findings).toHaveLength(3);
    expect(r.findings[0]).toEqual({ severity: "critical", open: true, section: "Gate card/x", line: "4/5 6", text: "bad one[31m x | y" });
    expect(r.findings[1]).toEqual({ severity: "warning", open: false, section: "N F/R", line: "60", text: "two lines | here" });
    expect(r.findings[2]).toEqual({ severity: "suggestion", open: false, section: "A", line: "", text: "ok" });
  });
});

describe("writeReviewFiles", () => {
  it("review1 AC-10: an old spec-findings.md in the stage folder is gone after writeReviewFiles with fullPasses 0", () => {
    mkdirSync(stageDir(), { recursive: true });
    writeFileSync(join(stageDir(), "spec-findings.md"), "Full passes: 1\n- critical | open | S | 1 | written by the role\n");
    writeFileSync(join(stageDir(), "spec-excerpts.md"), "old");
    writeReviewFiles(dir, "s1", answer({ fullPasses: 0 }));
    expect(existsSync(join(stageDir(), "spec-findings.md"))).toBe(false);
    expect(existsSync(join(stageDir(), "spec-excerpts.md"))).toBe(false);
    expect(readFindings(dir, "s1")).toBeNull();
  });

  it("review1 AC-10: the answer replaces an old spec-findings.md and the folder is created when missing", () => {
    writeReviewFiles(dir, "s1", answer({ fullPasses: 1, findings: [{ severity: "warning", status: "open", section: "S", line: "2", text: "t" }] }));
    expect(readFindings(dir, "s1")).toEqual({ passes: 1, findings: [{ severity: "warning", open: true, section: "S", line: "2", text: "t" }] });
    writeReviewFiles(dir, "s1", answer({ fullPasses: 2, findings: [{ severity: "critical", status: "closed", section: "T", line: "", text: "u" }] }));
    expect(readFindings(dir, "s1")).toEqual({ passes: 2, findings: [{ severity: "critical", open: false, section: "T", line: "", text: "u" }] });
  });

  it("review1 AC-3: whitespace-only excerpts writes no file; non-empty excerpts are written byte for byte", () => {
    writeReviewFiles(dir, "s1", answer({ excerpts: " \n\t " }));
    expect(existsSync(join(stageDir(), "spec-excerpts.md"))).toBe(false);
    const text = "  > quote | a\r\n\ttab   \u001B  \n";
    writeReviewFiles(dir, "s1", answer({ excerpts: text }));
    expect(readFileSync(join(stageDir(), "spec-excerpts.md"), "utf8")).toBe(text);
  });
});
