import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Q1: tests must not pin text that changes with every release. Each pattern is a plain text check on one line.
 * A line opts out with a comment `pins-ok: <reason>` on the same line. Cause: test-pins-temporary-text (docs/defects.md).
 */
const PATTERNS: Array<{ name: string; re: RegExp }> = [
  // The first `- ` line of a section: indexOf("\n- ") with no start position takes the newest Changes entry.
  { name: "first Changes entry by place", re: /indexOf\(\s*["'`]\\n- ["'`]\s*\)/ },
  // A dated-entry regex anchored with ^ and no m flag: it matches only the first entry of the section text.
  { name: "first Changes entry by anchored regex", re: /\/\^- \\d[^/]*\/(?![a-z]*m)/ },
  // The first `## ` heading of the CHANGELOG taken as "the newest" (indexOf without a start position).
  { name: "first CHANGELOG heading by indexOf", re: /changelog\w*\.indexOf\(\s*["'`]\\?n?## ["'`]\s*\)/i },
  // The first `## ` line taken from a list of lines (find or [0]).
  { name: "first CHANGELOG heading by find", re: /\.find\(\(?\w+\)?\s*=>\s*\w+\.startsWith\(\s*["'`]## ["'`]\s*\)\)/ },
  { name: "first CHANGELOG heading by [0]", re: /startsWith\(\s*["'`]## ["'`]\s*\)\s*\)\s*\[0\]/ },
  // A CHANGELOG heading looked up by the word "unreleased": it is renamed at release.
  { name: "unreleased heading", re: /unreleased/i },
];

/** The lines of `text` that match a pattern and carry no `pins-ok:` comment, as `line N: name`. */
export const findPins = (text: string): string[] => {
  const hits: string[] = [];
  text.split("\n").forEach((line, i) => {
    if (/pins-ok:\s*\S/.test(line)) return;
    for (const p of PATTERNS) if (p.re.test(line)) hits.push(`line ${i + 1}: ${p.name}`);
  });
  return hits;
};

const root = resolve(__dirname, "..");
const self = resolve(__filename);
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === "fixtures" || e.name === "node_modules" ? [] : walk(p);
    return e.name.endsWith(".ts") ? [p] : [];
  });

describe("Q1: tests do not pin temporary text", () => {
  it("Q1: no test file under tests/ takes the first Changes entry or CHANGELOG heading, or looks up 'unreleased'", () => {
    const found: string[] = [];
    for (const f of walk(root)) {
      if (f === self) continue;
      for (const h of findPins(readFileSync(f, "utf8"))) found.push(`${relative(root, f)} ${h}`);
    }
    expect(found, "find the entry by its text, or add `pins-ok: <reason>` on the line").toEqual([]);
  });

  const samples: Array<[string, string]> = [
    ["first Changes entry by place", 'const i = section.indexOf("\\n- ");'],
    ["first Changes entry by anchored regex", "expect(entry).toMatch(/^- \\d{4}/);"],
    ["first CHANGELOG heading by indexOf", 'const at = changelog.indexOf("## ");'],
    ["first CHANGELOG heading by find", 'const h = lines.find((l) => l.startsWith("## "));'],
    ["first CHANGELOG heading by [0]", 'const h = lines.filter((l) => l.startsWith("## "))[0];'],
    ["unreleased heading", 'const at = changelog.indexOf("## Unreleased");'],
  ];
  for (const [name, line] of samples) {
    it(`Q1: the guard fails on a sample with "${name}" and passes with pins-ok`, () => {
      expect(findPins(line).join(), name).toContain(name);
      expect(findPins(`${line} // pins-ok: sample`)).toEqual([]);
    });
  }

  it("Q1: the implementer and the code-reviewer texts hold the rule in the same words", () => {
    const rule =
      "a test finds a Changes or CHANGELOG entry by its text, reads a version from the code instead of a literal, " +
      "and compares only the fields it is about, not a whole config or file.";
    for (const f of ["implementer", "code-reviewer"]) {
      const text = readFileSync(resolve(root, `../templates/claude/agents/${f}.md`), "utf8").replace(/\s+/g, " ");
      expect(text.toLowerCase(), f).toContain(rule.toLowerCase());
    }
  });

  it("Q1: docs/defects.md names the guard in the test column of test-pins-temporary-text rows", () => {
    const rows = readFileSync(resolve(root, "../docs/defects.md"), "utf8")
      .split("\n")
      .filter((l) => l.startsWith("|") && l.includes("test-pins-temporary-text"));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r).toContain("tests/docs/pins-guard.test.ts");
  });

  it("Q1: the guard names the line of the hit", () => {
    expect(findPins(`ok\n${samples[0]?.[1]}`)[0]).toMatch(/^line 2: /);
  });
});
