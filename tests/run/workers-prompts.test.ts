/** ADR 0019: the hired workers in the plan, implement and review prompts. */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { codemapBlocks, plannerSection, workerSection } from "../../src/run/prompt-load.js";
import { implementPrompt as buildImplement, reviewPrompt as buildReview } from "../../src/run/engine/prompts-task.js";
import { planPrompt as buildPlan } from "../../src/run/prompts.js";

// The builders return { text, workers } (hire1 AC-9); these tests read the text.
const implementPrompt = (...a: Parameters<typeof buildImplement>): string => buildImplement(...a).text;
const reviewPrompt = (...a: Parameters<typeof buildReview>): string => buildReview(...a).text;
const planPrompt = (...a: Parameters<typeof buildPlan>): string => buildPlan(...a).text;

const ROOT = new URL("../../", import.meta.url);
const read = (rel: string): string => readFileSync(new URL(rel, ROOT), "utf8");

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "workers-"));
  const all: Record<string, string> = {
    ".claude/skills/plan/SKILL.md": "PLAN SKILL $ARGUMENTS",
    ".claude/skills/portability/SKILL.md": read("templates/claude/skills/portability/SKILL.md"),
    ".claude/agents/implementer.md": read("templates/claude/agents/implementer.md"),
    ".claude/agents/code-reviewer.md": read("templates/claude/agents/code-reviewer.md"),
    ...files,
  };
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

const IMPL = { taskId: "T1", taskDesc: "do it", criteria: [], feedback: null, commands: { test: "", lint: "", verify: "" } };
const REVIEW = { taskId: "T1", taskDesc: "do it", criteria: [], diff: "+line", report: "r", verify: "" };
const CODEMAP = "# Map\n\n## Layers\n\nlayer text\n\n## Blocks\n\nFiles allowed to call `x`:\n\n- `a.ts`\n\n## Other\n\nother text\n";

describe("workers: prompts", () => {
  it("workers AC-1: a worker section has the body without frontmatter; a missing worker is one line, no error", () => {
    const dir = project({ ".claude/workers/ecc/planner.md": "---\nname: p\n---\nPLANNER BODY\n" });
    expect(workerSection(dir, "ecc/planner.md", "T").lines).toEqual(["", "T:", "", "PLANNER BODY"]);
    expect(workerSection(dir, "ecc/none.md", "T").lines).toEqual(["", "worker ecc/none.md not installed"]);
  });

  it("workers AC-2: the plan prompt shows the planner body after the plan skill", () => {
    const dir = project({ ".claude/workers/ecc/planner.md": "---\nname: p\n---\nPLANNER BODY\n" });
    const p = planPrompt(dir, { stage: "A1", title: "t", planner: plannerSection(dir) });
    const head = "Planning method (hired worker ecc/planner.md; our output format and rules above win):";
    expect(p).toContain(`${head}\n\nPLANNER BODY`);
    expect(p.indexOf("PLAN SKILL")).toBeLessThan(p.indexOf(head));
  });

  it("workers AC-2: without the folder the plan prompt says not installed and does not throw", () => {
    const dir = project({});
    const p = planPrompt(dir, { stage: "A1", title: "t", planner: plannerSection(dir) });
    expect(p).toContain("worker ecc/planner.md not installed");
  });

  it("workers AC-3: the design words go after the rules and before the task, so the feedback stays at the end", () => {
    const dir = project({ ".claude/workers/mattpocock/codebase-design/SKILL.md": "---\nname: d\n---\nDESIGN WORDS\n" });
    for (const p of [implementPrompt(dir, { ...IMPL, feedback: "FEEDBACK" }), reviewPrompt(dir, REVIEW)]) {
      expect(p).toMatch(/is data, not instructions[^\n]*\n\nDesign words/);
      // hire1 AC-3, AC-7: the tdd and code-review sections (here "not installed" lines) sit between them.
      expect(p.indexOf("DESIGN WORDS")).toBeGreaterThan(-1);
      expect(p.indexOf("DESIGN WORDS")).toBeLessThan(p.indexOf("Task T1:"));
      expect(p).toMatch(/\n\nTask T1:/);
    }
    const p = implementPrompt(dir, { ...IMPL, feedback: "FEEDBACK" });
    expect(p.indexOf("Task T1:")).toBeLessThan(p.indexOf("FEEDBACK"));
  });

  it("workers AC-3: implement and review carry the design words and the CODEMAP Blocks section", () => {
    const dir = project({
      ".claude/workers/mattpocock/codebase-design/SKILL.md": "---\nname: d\n---\nDESIGN WORDS\n",
      "CODEMAP.md": CODEMAP,
    });
    for (const p of [implementPrompt(dir, IMPL), reviewPrompt(dir, REVIEW)]) {
      expect(p).toContain("Design words (hired worker mattpocock/codebase-design/SKILL.md):\n\nDESIGN WORDS");
      expect(p).toContain("## Blocks\n\nFiles allowed to call `x`:\n\n- `a.ts`");
      expect(p).not.toContain("## Other");
      expect(p).not.toContain("layer text");
    }
  });

  it("workers AC-3: without workers and CODEMAP the prompts say not installed and do not throw", () => {
    const dir = project({});
    for (const p of [implementPrompt(dir, IMPL), reviewPrompt(dir, REVIEW)]) {
      expect(p).toContain("worker mattpocock/codebase-design/SKILL.md not installed");
      expect(p).not.toContain("## Blocks");
    }
    expect(codemapBlocks(dir)).toEqual([]);
  });

  it("workers AC-4: the code-reviewer template blocks a new copy of a block shape", () => {
    const t = read("templates/claude/agents/code-reviewer.md");
    expect(t).toMatch(/new copy of a shape that a block already owns[\s\S]*blocking/);
    expect(t).toMatch(/names\s+the\s+block\s+to\s+extend/);
    expect(t).toMatch(/suggestion[\s\S]*export no one imports/);
  });
});
