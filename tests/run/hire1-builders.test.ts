/** hire1 AC-9: the prompt builders return the text and the worker paths their sections carry. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { plannerSection } from "../../src/run/prompt-load.js";
import { implementPrompt, reviewPrompt } from "../../src/run/engine/prompts-task.js";
import { planPrompt } from "../../src/run/prompts.js";

const ROOT = new URL("../../", import.meta.url);
const read = (rel: string): string => readFileSync(new URL(rel, ROOT), "utf8");
const DESIGN = "mattpocock/codebase-design/SKILL.md";
const PLANNER = "ecc/planner.md";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(workers: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "hire1-builders-"));
  made.push(dir);
  const all: Record<string, string> = {
    ".claude/skills/plan/SKILL.md": "PLAN SKILL $ARGUMENTS",
    ".claude/skills/portability/SKILL.md": read("templates/claude/skills/portability/SKILL.md"),
    ".claude/agents/implementer.md": read("templates/claude/agents/implementer.md"),
    ".claude/agents/code-reviewer.md": read("templates/claude/agents/code-reviewer.md"),
  };
  for (const [path, body] of Object.entries(workers)) all[`.claude/workers/${path}`] = body;
  for (const [rel, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

const IMPL = { taskId: "T1", taskDesc: "do it", criteria: [], feedback: null, commands: { test: "", lint: "", verify: "" } };
const REVIEW = { taskId: "T1", taskDesc: "do it", criteria: [], diff: "+line", report: "r", verify: "" };

describe("hire1 builders", () => {
  it("hire1 AC-9: implement and review list the design worker when it is installed", () => {
    const dir = project({ [DESIGN]: "---\nname: d\n---\nDESIGN WORDS\n" });
    for (const b of [implementPrompt(dir, IMPL), reviewPrompt(dir, REVIEW)]) {
      expect(b.workers).toEqual([DESIGN]);
      expect(b.text).toContain("DESIGN WORDS");
    }
  });

  it("hire1 AC-9: a missing design worker is left out of the list", () => {
    const dir = project({});
    for (const b of [implementPrompt(dir, IMPL), reviewPrompt(dir, REVIEW)]) {
      expect(b.workers).toEqual([]);
      expect(b.text).toContain(`worker ${DESIGN} not installed`);
    }
  });

  it("hire1 AC-9: plan lists the planner worker when installed, and leaves it out when missing", () => {
    const on = project({ [PLANNER]: "---\nname: p\n---\nPLANNER BODY\n" });
    expect(planPrompt(on, { stage: "A1", title: "t", planner: plannerSection(on) }).workers).toEqual([PLANNER]);
    const off = project({});
    const b = planPrompt(off, { stage: "A1", title: "t", planner: plannerSection(off) });
    expect(b.workers).toEqual([]);
    expect(b.text).toContain(`worker ${PLANNER} not installed`);
  });

  it("hire1 AC-9: a plan prompt without a planner section lists no worker", () => {
    expect(planPrompt(project({}), { stage: "A1", title: "t" }).workers).toEqual([]);
  });
});
