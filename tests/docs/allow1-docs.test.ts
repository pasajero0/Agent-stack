import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** The text from `start` up to the first `end` after it (or to the end of the file). */
const between = (text: string, start: string, end: string): string => {
  const i = text.indexOf(start);
  expect(i, `missing: ${start}`).toBeGreaterThanOrEqual(0);
  const j = text.indexOf(end, i + start.length);
  return j === -1 ? text.slice(i) : text.slice(i, j);
};

const flat = (s: string): string => s.replace(/\s+/g, " ");

describe("allow1 docs", () => {
  it("allow1 AC-15: README has the run.allowedCommands setting with one example of adding a command", () => {
    const row = between(read("README.md"), "| `run.allowedCommands` |", "\n");
    expect(row).toContain("allow list");
    expect(row).toContain("refused-command");
    expect(row).toContain("To add one");
    expect(row).toMatch(/"run": \{ "allowedCommands": \["[^"]+"/);
  });

  it("allow1 AC-15: CODEMAP names src/run/allow-list.ts and templates/claude/bin/allowed", () => {
    const codemap = read("CODEMAP.md");
    expect(codemap).toContain("run.allowedCommands");
    const run = between(codemap, "| `src/run/`  ", "\n");
    expect(run).toContain("`allow-list.ts`");
    const templates = between(codemap, "| `templates/claude/`", "\n");
    expect(templates).toContain("`allowed`");
    expect(templates).toContain(".claude/bin/allowed");
  });

  it("allow1 AC-15: CHANGELOG 0.6.0 names the allow list, run.allowedCommands and stats version: 3", () => {
    const changelog = read("CHANGELOG.md");
    const start = changelog.indexOf("## 0.6.0 — unreleased");
    expect(start).toBeGreaterThanOrEqual(0);
    const rest = changelog.slice(start + 5);
    const next = rest.indexOf("\n## ");
    const section = flat(next === -1 ? rest : rest.slice(0, next));
    expect(section).toContain("the allow list (allow1)");
    expect(section).toContain("run.allowedCommands");
    expect(section).toContain("refused-command");
    expect(section).toContain("`version: 3`");
  });

  it("allow1 AC-15: the glossary has Allow list and the Refused command reason under Limit gate", () => {
    const glossary = read("docs/GLOSSARY.md");
    const limitGate = between(glossary, "- **Limit gate**", "\n- **");
    expect(limitGate).toContain("  - **Refused command** reason (`refused-command`)");
    const allowList = between(glossary, "- **Allow list**", "\n- **");
    expect(allowList).toContain("run.allowedCommands");
    expect(allowList).toContain(".claude/bin/allowed");
  });
});
