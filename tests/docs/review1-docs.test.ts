import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");
const flat = (s: string): string => s.replace(/\s+/g, " ");

/** The text from `start` up to the first `end` after it (or to the end of the file). */
const between = (text: string, start: string, end: string): string => {
  const i = text.indexOf(start);
  expect(i, `missing: ${start}`).toBeGreaterThanOrEqual(0);
  const j = text.indexOf(end, i + start.length);
  return j === -1 ? text.slice(i) : text.slice(i, j);
};

const NO_REVIEW = "review: none — the spec role made no full pass";

describe("review1 docs", () => {
  it("review1 AC-13: v04 Gate card and Spec review loop say the driver writes the files and name the no-review line", () => {
    const spec = read("docs/specs/v04/SPEC.md");
    const card = flat(between(spec, "- **spec-approve**:", "\n- **"));
    expect(card).toContain("The driver writes `spec-findings.md` from the spec role's answer");
    expect(card).toContain(NO_REVIEW);
    const loop = flat(between(spec, "- **Spec review loop (Q1):**", "\n- **"));
    expect(loop).toContain("the driver writes `spec-findings.md` and `spec-excerpts.md` from that answer");
    expect(loop).toContain(NO_REVIEW);
  });

  it("review1 AC-13: v04 Role outputs lists fullPasses, findings and excerpts", () => {
    const item = flat(between(read("docs/specs/v04/SPEC.md"), "- **spec** (review1):", "\n- **"));
    for (const f of ["`fullPasses`", "`findings`", "`excerpts`"]) expect(item, f).toContain(f);
  });

  it("review1 AC-13: v04 has a Changes entry that names review1", () => {
    const spec = read("docs/specs/v04/SPEC.md");
    const changes = spec.slice(spec.lastIndexOf("\n## Changes"));
    const entry = changes.split("\n- ").find((e) => e.includes("review1"));
    expect(entry, "no Changes entry naming review1").toBeDefined();
    expect(flat(entry ?? "")).toContain("#83");
  });

  it("review1 AC-13: defects row #83 says fixed in 0.6.4", () => {
    const row = between(read("docs/defects.md"), "| 83 |", "\n");
    expect(row).toContain("fixed in 0.6.4");
    expect(row).not.toContain("| open:");
  });

  it("review1 AC-13: CHANGELOG has a 0.6.4 section about the review in the answer", () => {
    const section = flat(between(read("CHANGELOG.md"), "## 0.6.4", "\n## "));
    expect(section).toContain("`fullPasses`");
    expect(section).toContain("#83");
  });

  it("review1 AC-13: GLOSSARY Excerpts file and Full pass say the excerpts come in the reviewer prompt", () => {
    const g = read("docs/GLOSSARY.md");
    for (const term of ["- **Excerpts file**", "- **Full pass**"]) {
      const entry = flat(between(g, term, "\n- **"));
      expect(entry, term).toContain("Under the driver the excerpts come in the reviewer prompt");
      expect(entry, term).toMatch(/the driver writes the files? from the spec role's answer/);
    }
  });
});
