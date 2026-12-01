import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string): string => readFileSync(resolve(__dirname, "../..", p), "utf8");
const skill = (): string => read("templates/claude/skills/portability/SKILL.md");
const flat = (s: string): string => s.replace(/\s+/g, " ");

const RULE_6 =
  "6. **macOS and Linux differ.** Code and tests must work on both: follow the portability skill (.claude/skills/portability/SKILL.md).";
const REVIEW_LINE =
  "- macOS and Linux differ: check the diff with the portability skill (.claude/skills/portability/SKILL.md); a hit is a **warning** unless the code handles both.";
const NO_CHECK = "macOS checked 01/12; Linux side not checked on a machine";

const row = (label: string): string => {
  const line = skill()
    .split("\n")
    .find((l) => l.startsWith("|") && l.toLowerCase().includes(label.toLowerCase()));
  expect(line, `table row ${label}`).toBeDefined();
  return line as string;
};

describe("checks1 portability docs", () => {
  it("checks1 AC-5: the skill has a description and the four sections", () => {
    const s = skill();
    expect(s).toMatch(/^---\ndescription: .+\n---\n/);
    for (const h of ["## When to use", "## Known differences", "## Check the diff", "## Rules"]) expect(s).toContain(h);
  });

  it("checks1 AC-5: When to use names the areas", () => {
    const s = skill();
    const when = s.slice(s.indexOf("## When to use"), s.indexOf("## Known differences")).toLowerCase();
    for (const w of ["path", "temp folder", "process", "shell command", "tar", "sed", "file watcher", "node version"])
      expect(when).toContain(w);
  });

  it("checks1 AC-5: each table row names its source", () => {
    expect(row("temp folder")).toContain("#86");
    expect(row("`tar`")).toContain("the `tar` part of #86");
    expect(row("`mktemp`")).toContain("#54");
    expect(row("sandbox tools")).toContain("#53");
    expect(row("`ps -E`")).toContain("#66");
    for (const l of ["`sed -i`", "`stat`", "file name case"]) expect(row(l)).toContain(NO_CHECK);
  });

  it("checks1 AC-5: nothing in the skill names readlink", () => {
    expect(skill().toLowerCase()).not.toContain("readlink");
  });

  it("checks1 AC-5: the skill holds the mock sentence", () => {
    expect(flat(skill())).toContain("A mock never proves another OS.");
  });

  it("checks1 AC-5: implementer rule 6 is one line", () => {
    const t = read("templates/claude/agents/implementer.md");
    expect(t).toContain(`\n${RULE_6}\n`);
    expect(t).not.toContain("bsdtar");
    expect(t).not.toContain("sed -i ''");
    const after = t.slice(t.indexOf(RULE_6) + RULE_6.length);
    expect(after.startsWith("\n\n## Under the driver")).toBe(true);
  });

  it("checks1 AC-5: code-reviewer has one line and keeps the warning severity", () => {
    const t = read("templates/claude/agents/code-reviewer.md");
    expect(t).toContain(`\n${REVIEW_LINE}\n`);
    expect(t).not.toContain("bsdtar");
    expect(t).not.toContain("sed -i ''");
    expect(t).not.toContain("readlink");
  });

  it("checks1 AC-5: README lists portability among the skills", () => {
    const line = read("README.md")
      .split("\n")
      .find((l) => l.includes("skills/") && l.includes("mr-description"));
    expect(line).toContain("portability");
  });
});
