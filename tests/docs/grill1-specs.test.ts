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

const changes = (spec: string): string => {
  const i = spec.lastIndexOf("\n## Changes");
  return i === -1 ? "" : spec.slice(i);
};

/** The first entry of a `## Changes` section: from the first `- ` line to the next one. */
const firstEntry = (spec: string): string => {
  const section = changes(spec);
  const i = section.indexOf("\n- ");
  expect(i, "no Changes entry").toBeGreaterThanOrEqual(0);
  const j = section.indexOf("\n- ", i + 3);
  return j === -1 ? section.slice(i) : section.slice(i, j);
};

/** The `## Changes` entry dated `date`: from its `- <date> — ` line to the next entry. Newer entries may come first. */
const entryOn = (spec: string, date: string): string => {
  const section = changes(spec);
  const i = section.indexOf(`\n- ${date} — `);
  expect(i, `no Changes entry dated ${date}`).toBeGreaterThanOrEqual(0);
  const j = section.indexOf("\n- ", i + 3);
  return j === -1 ? section.slice(i) : section.slice(i, j);
};

const v04 =(): string => read("docs/specs/v04/SPEC.md");
const scout1 = (): string => read("docs/specs/scout1/SPEC.md");

describe("grill1 specs: v04", () => {
  it("grill1 AC-24: v04 Changes entry has the date, names every edited place and why: grill1", () => {
    const entry = entryOn(v04(), "2026-11-28");
    expect(entry).toMatch(/^\n- 2026-11-28 — /);
    for (const what of [
      "Role prompts",
      "One source of rules",
      "AC-4",
      "Role outputs",
      "Gate\n  input",
      "Gate card",
      "--answer",
      "answers",
      "proposal",
      "AC-68",
      "Harness floor",
    ]) {
      expect(entry.replace(/\s+/g, " "), what).toContain(what.replace(/\s+/g, " "));
    }
    expect(entry).toContain("grill1");
    expect(entry).toContain("Why:");
  });

  it("grill1 AC-24: v04 Role prompts: clarify has the grill rules, spec has the answers block", () => {
    const prompts = between(v04(), "**Role prompts** (AC-4)", "**Role outputs**");
    const clarify = between(prompts, "- **clarify**", "- **spec**:");
    expect(clarify).toContain("grill1");
    expect(clarify).toContain(".claude/skills/grill/SKILL.md");
    expect(clarify).toContain("Under the driver");
    expect(clarify).toMatch(/main questions \(at most 5\)/);
    expect(clarify).toMatch(/minor questions \(at most 10/);
    expect(clarify).not.toContain("ask at most 5 questions, each with a recommended answer");
    const spec = between(prompts, "- **spec**:", "- **plan**:");
    expect(spec).toContain('"Minor answers"');
    expect(spec).toContain("### Minor decisions");
    expect(spec).toContain("(overridden)");
  });

  it("grill1 AC-24: v04 One source of rules names clarify from the grill skill", () => {
    const rules = between(v04(), "**One source of rules** (AC-67)", "\n\n");
    expect(rules).toMatch(/clarify from the grill\s+skill/);
  });

  it("grill1 AC-24: v04 AC-4 says clarify reads a skill file too", () => {
    const ac4 = between(v04(), "- **AC-4:**", "\n\n");
    expect(ac4).toMatch(/For clarify, spec and plan/);
    expect(ac4).toContain("the grill skill");
  });

  it("grill1 AC-24: v04 Role outputs: clarify has minor and bigger", () => {
    const outputs = between(v04(), "**Role outputs**", "- **spec**:");
    const clarify = between(outputs, "- **clarify**:", "- **spec**");
    expect(clarify).toMatch(/`minor`: `\{text, recommended\}\[\]`, at most 10/);
    expect(clarify).toMatch(/`bigger`: one line/);
    expect(clarify).toMatch(/the main questions, 0 to 5/);
  });

  it("grill1 AC-24: v04 Gate input: answers names the minor prompt", () => {
    const answers = between(v04(), "- **answers**:", "- size:");
    expect(answers).toContain("`minor>`");
    expect(answers).toContain("only when there are minor questions");
    expect(answers).toContain("`m<n> <text>`");
    expect(answers).toContain("Enter ends the prompt");
  });

  it("grill1 AC-24: v04 Gate card prompts: the minor prompt reads many lines, follows text is same line only", () => {
    const prompts = between(v04(), "- `prompts`:", "- `hint`:");
    expect(prompts).toContain("`minor>`");
    expect(prompts).toContain("it reads many lines");
    expect(prompts).toMatch(/minor prompt's `follows: "text"` is\s+same line only/);
  });

  it("grill1 AC-24: v04 --answer example shows gate:answers with the minor prompt", () => {
    const example = between(v04(), "--resume <id> --answer \"\"", "```");
    expect(example).toContain("gate:answers: 5 main questions");
    expect(example).toContain('--resume <id> --answer "" --answer "m2 no" --answer "" --answer "" --answer ""');
    expect(example).toContain("the minor prompt (m2 changed, Enter ends)");
  });

  it("grill1 AC-24: v04 run file rows answers and proposal", () => {
    const spec = v04();
    const proposal = between(spec, "| `proposal` |", "\n");
    expect(proposal).toContain("`minor`");
    expect(proposal).toContain("`bigger`");
    const answers = between(spec, "| `answers` |", "\n");
    expect(answers).toContain('group?: "minor"');
    expect(answers).toContain("changed?: true");
    expect(answers).toContain("grill1");
  });

  it("grill1 AC-24: v04 AC-68 has the gate:answers facts", () => {
    const ac68 = between(v04(), "- **AC-68:**", "```text");
    expect(ac68).toContain("gate:answers facts, grill1");
    expect(ac68).toContain("`Q<i>`");
    expect(ac68).toContain("`m<n>`");
    expect(ac68).toContain("`bigger than stated` fact");
    expect(ac68).toContain("never cut");
  });

  it("grill1 AC-24: v04 Term Harness floor: checked when read (AC-67, grill1 AC-11), rises at a release", () => {
    const term = between(v04(), "- **Harness floor** (local)", "\n\n");
    const flat = term.replace(/\s+/g, " ");
    expect(flat).toContain("A section the driver needs is also checked when it is read");
    expect(flat).toContain("AC-67; grill1 AC-11");
    expect(flat).toContain("The floor itself rises at a release");
    expect(flat).toContain("**0.4.1**");
  });
});

describe("grill1 specs: scout1", () => {
  it("grill1 AC-24: scout1 Changes entry has the date, names both places and why: grill1", () => {
    const entry = firstEntry(scout1());
    expect(entry).toMatch(/^\n- 2026-11-28 — /);
    expect(entry).toContain("The map section");
    expect(entry).toContain("Decisions");
    expect(entry).toContain("grill1");
    expect(entry).toContain("Why:");
  });

  it("grill1 AC-24: scout1 map section: clarify goes before the empty line and the stage-id lines", () => {
    const map = between(scout1(), "**The map section.**", "\n\n");
    const clarify = between(map, "  - clarify:", "\n");
    expect(clarify).toContain("right after the description line(s)");
    expect(clarify).toContain("before the empty line and the stage-id lines");
    expect(clarify).not.toContain("Ask at most 5 questions");
  });

  it("grill1 AC-24: scout1 Decisions: only the scout's rules live in the driver's prompt", () => {
    const bullet = between(scout1(), "- **The scout's rules live in the driver's prompt**", "\n- **").replace(/\s+/g, " ");
    expect(bullet).not.toContain("as clarify's do");
    expect(bullet).toContain("Only the scout's do");
    expect(bullet).toContain("grill skill");
  });
});
