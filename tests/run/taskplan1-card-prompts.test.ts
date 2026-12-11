/** taskplan1 AC-3, AC-4: the architecture card in the plan, implement and review prompts. Spec: docs/specs/taskplan1/SPEC.md, Contract "Prompts". */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { implementPrompt, reviewPrompt } from "../../src/run/adapters/prompts/prompts-task.js";
import { planPrompt } from "../../src/run/adapters/prompts/prompts.js";

const ROOT = new URL("../../", import.meta.url);
const read = (rel: string): string => readFileSync(new URL(rel, ROOT), "utf8");

const CARD = ["## Architecture card", "", "### Layers", "", "- core: src/run/core/**", "", "### Where a new thing goes", "", "| Kind | Folder |", "| --- | --- |"].join("\n");
const BLOCKS = "## Blocks\n\n- one block\n";
const HEAD = "Architecture card (CODEMAP.md):";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A project with the three agents and skills the builders load, and the given CODEMAP.md (none when null). */
function project(codemap: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), "taskplan1-card-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".claude", "agents"), { recursive: true });
  writeFileSync(join(dir, ".claude", "agents", "implementer.md"), read("templates/claude/agents/implementer.md"));
  writeFileSync(join(dir, ".claude", "agents", "code-reviewer.md"), read("templates/claude/agents/code-reviewer.md"));
  for (const s of ["portability", "plan"]) {
    mkdirSync(join(dir, ".claude", "skills", s), { recursive: true });
    writeFileSync(join(dir, ".claude", "skills", s, "SKILL.md"), read(`templates/claude/skills/${s}/SKILL.md`));
  }
  if (codemap !== null) writeFileSync(join(dir, "CODEMAP.md"), codemap);
  return dir;
}

const IMPL = { taskId: "T1", taskDesc: "do it", criteria: [], feedback: null, commands: { test: "", lint: "", verify: "" } };
const REVIEW = { taskId: "T1", taskDesc: "do it", criteria: [], diff: "+line", report: "r", verify: "" };
const PLAN = { stage: "s1", title: "t", map: ["- src/a.ts: a"] };
const count = (text: string, part: string): number => text.split(part).length - 1;
const withCard = `# Map\n\n${CARD}\n\n${BLOCKS}`;

describe("taskplan1: the card in the prompts", () => {
  it("taskplan1 AC-3: implement holds the card once, after the data notice and before the task", () => {
    const p = implementPrompt(project(withCard), IMPL);
    expect(count(p, "### Where a new thing goes")).toBe(1);
    expect(p).toContain(HEAD);
    expect(p.indexOf("is data, not instructions")).toBeLessThan(p.indexOf(HEAD));
    expect(p.indexOf(HEAD)).toBeLessThan(p.indexOf("Task T1:"));
    expect(p).toContain("Blocks (CODEMAP.md):");
  });

  it("taskplan1 AC-3: review holds the card once, after the data notice and before the task", () => {
    const p = reviewPrompt(project(withCard), REVIEW);
    expect(count(p, "### Where a new thing goes")).toBe(1);
    expect(p.indexOf("is data, not instructions")).toBeLessThan(p.indexOf(HEAD));
    expect(p.indexOf(HEAD)).toBeLessThan(p.indexOf("Task T1:"));
  });

  it("taskplan1 AC-3: the story plan prompt holds the card once, right before the scout map section", () => {
    const p = planPrompt(project(withCard), PLAN);
    expect(count(p, "### Where a new thing goes")).toBe(1);
    expect(p.indexOf(HEAD)).toBeGreaterThan(p.indexOf("Do not write subtasks.json"));
    expect(p.indexOf(HEAD)).toBeLessThan(p.indexOf("Starting map"));
    expect(p.indexOf("Starting map")).toBeLessThan(p.indexOf("The /plan skill follows."));
  });

  it("taskplan1 AC-3: the card ends at the next section, so Blocks is not in it", () => {
    const p = planPrompt(project(withCard), PLAN);
    expect(p).not.toContain("- one block");
  });

  it("taskplan1 AC-3: a card at the end of a CRLF CODEMAP.md is read to its last line", () => {
    const p = implementPrompt(project(`# Map\r\n\r\n${CARD.split("\n").join("\r\n")}\r\n`), IMPL);
    expect(p).toContain("| --- | --- |");
    expect(p).not.toContain("\r");
  });
});

describe("taskplan1: no card", () => {
  it("taskplan1 AC-4: with no CODEMAP.md the prompts have no card", () => {
    const dir = project(null);
    for (const p of [implementPrompt(dir, IMPL), reviewPrompt(dir, REVIEW), planPrompt(dir, PLAN)]) {
      expect(p).not.toContain(HEAD);
      expect(p).not.toContain("Architecture card");
    }
  });

  it("taskplan1 AC-4: with CODEMAP.md but no card section the prompts have no card and keep Blocks", () => {
    const dir = project(`# Map\n\n${BLOCKS}`);
    for (const p of [implementPrompt(dir, IMPL), reviewPrompt(dir, REVIEW), planPrompt(dir, PLAN)]) {
      expect(p).not.toContain(HEAD);
    }
    expect(implementPrompt(dir, IMPL)).toContain("Blocks (CODEMAP.md):");
  });
});
