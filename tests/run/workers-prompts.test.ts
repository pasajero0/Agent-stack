/** The CODEMAP Blocks section in the implement and review prompts, and the code-reviewer template. */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { codemapBlocks } from "../../src/run/adapters/prompts/prompt-load.js";
import { implementPrompt, reviewPrompt } from "../../src/run/adapters/prompts/prompts-task.js";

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
  it("workers AC-3: implement and review carry the CODEMAP Blocks section before the task", () => {
    const dir = project({ "CODEMAP.md": CODEMAP });
    for (const p of [implementPrompt(dir, { ...IMPL, feedback: "FEEDBACK" }), reviewPrompt(dir, REVIEW)]) {
      expect(p).toContain("## Blocks\n\nFiles allowed to call `x`:\n\n- `a.ts`\n\nTask T1:");
      expect(p).not.toContain("## Other");
      expect(p).not.toContain("layer text");
    }
    const p = implementPrompt(dir, { ...IMPL, feedback: "FEEDBACK" });
    expect(p.indexOf("Task T1:")).toBeLessThan(p.indexOf("FEEDBACK"));
  });

  it("workers AC-3: without CODEMAP the prompts have no Blocks section and do not throw", () => {
    const dir = project({});
    for (const p of [implementPrompt(dir, IMPL), reviewPrompt(dir, REVIEW)]) {
      expect(p).not.toContain("## Blocks");
      expect(p).not.toMatch(/worker/i);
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
