/** hire1: the tdd sections in the implement prompt and the code-review section in the review prompt. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { IMPLEMENT_WORKERS, REVIEW_WORKERS, implementPrompt, reviewPrompt } from "../../src/run/engine/prompts-task.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const ROOT = new URL("../../", import.meta.url);
const read = (rel: string): string => readFileSync(new URL(rel, ROOT), "utf8");

const DESIGN = "mattpocock/codebase-design/SKILL.md";
const TDD = ["mattpocock/tdd/SKILL.md", "mattpocock/tdd/tests.md", "mattpocock/tdd/mocking.md"];
const CR = "mattpocock/code-review/SKILL.md";

function project(skip: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "hire1-sec-"));
  dirs.push(dir);
  const files: Record<string, string> = {
    ".claude/skills/portability/SKILL.md": read("templates/claude/skills/portability/SKILL.md"),
    ".claude/agents/implementer.md": read("templates/claude/agents/implementer.md"),
    ".claude/agents/code-reviewer.md": read("templates/claude/agents/code-reviewer.md"),
    "CODEMAP.md": "# Map\n\n## Blocks\n\nBLOCKS TEXT\n",
  };
  for (const p of [DESIGN, ...TDD, CR]) files[`.claude/workers/${p}`] = `---\nname: x\n---\nBODY ${p}\n`;
  for (const p of skip) delete files[`.claude/workers/${p}`];
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

const IMPL = { taskId: "T1", taskDesc: "do it", criteria: [], feedback: null, commands: { test: "", lint: "", verify: "" } };
const REVIEW = { taskId: "T1", taskDesc: "do it", criteria: [], diff: "+line", report: "r", verify: "" };
const at = (text: string, s: string): number => {
  const i = text.indexOf(s);
  expect(i, s).toBeGreaterThan(-1);
  return i;
};

describe("hire1 sections", () => {
  it("hire1 AC-3, AC-7: the paths logMissingWorkers gets equal the paths of the prompt sections", () => {
    expect(IMPLEMENT_WORKERS).toEqual(implementPrompt(project(), IMPL).workers);
    expect(REVIEW_WORKERS).toEqual(reviewPrompt(project(), REVIEW).workers);
  });

  it("hire1 AC-3: implement has design, Blocks, tdd, tests, mocking, then the task, in order", () => {
    const { text, workers } = implementPrompt(project(), IMPL);
    const order = ["is data, not instructions", `BODY ${DESIGN}`, "BLOCKS TEXT", ...TDD.map((p) => `BODY ${p}`), "Task T1:"].map((s) => at(text, s));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(workers).toEqual([DESIGN, ...TDD]);
    expect(text).not.toContain("name: x");
  });

  it("hire1 AC-3: the titles have the contract form, and the short form for tests.md and mocking.md", () => {
    const { text } = implementPrompt(project(), IMPL);
    const title = (name: string, path: string, rules: string): string => `${name} (hired worker ${path}; our rules win${rules})`;
    const rules =
      "; contract: the task and its verify are the seams: never ask the human to confirm seams; codebase-design is already in this prompt: never call the Skill tool";
    expect(text).toContain(`\n${title("Test method", TDD[0]!, rules)}:\n\nBODY ${TDD[0]}`);
    expect(text).toContain(`\n${title("Test examples", TDD[1]!, "")}:\n\nBODY ${TDD[1]}`);
    expect(text).toContain(`\n${title("Mocking", TDD[2]!, "")}:\n\nBODY ${TDD[2]}`);
    expect(text).not.toContain("(D4)");
    expect(text).not.toContain("(D5)");
  });

  it("hire1 AC-3: a missing tdd file gives the not-installed line and stays out of workers", () => {
    const { text, workers } = implementPrompt(project([TDD[1]!]), IMPL);
    expect(text).toContain(`worker ${TDD[1]} not installed`);
    expect(workers).toEqual([DESIGN, TDD[0], TDD[2]]);
    expect(at(text, `BODY ${TDD[0]}`)).toBeLessThan(at(text, `worker ${TDD[1]} not installed`));
    expect(at(text, `worker ${TDD[1]} not installed`)).toBeLessThan(at(text, `BODY ${TDD[2]}`));
  });

  it("hire1 AC-3: the implement titles are at most 600 characters", () => {
    const { text } = implementPrompt(project(), IMPL);
    const titles = text.split("\n").filter((l) => /\(hired worker mattpocock\/tdd\//.test(l));
    expect(titles).toHaveLength(3);
    expect(titles.reduce((n, l) => n + l.length, 0)).toBeLessThanOrEqual(600);
  });

  it("hire1 AC-7: review has design, Blocks, code-review, then the task, in order", () => {
    const { text, workers } = reviewPrompt(project(), REVIEW);
    const order = ["is data, not instructions", `BODY ${DESIGN}`, "BLOCKS TEXT", `BODY ${CR}`, "Task T1:"].map((s) => at(text, s));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(workers).toEqual([DESIGN, CR]);
    expect(text).not.toContain("name: x");
  });

  it("hire1 AC-7: the review title carries the contract, without the (D5) mark", () => {
    const { text } = reviewPrompt(project(), REVIEW);
    const line = text.split("\n").find((l) => l.startsWith("Review method (hired worker "));
    expect(line).toBeDefined();
    expect(line).toContain(`(hired worker ${CR}; our rules win; contract: spawn no subagents; use no issue tracker; ask nothing; `);
    expect(line).toContain("answer only in our review output schema; check Duplicated Code against the blocks in the Blocks section of CODEMAP.md");
    expect(line).toMatch(/the tests enforce them\):$/);
    expect(line).not.toContain("(D5)");
  });

  it("hire1 AC-8: a missing code-review file gives the not-installed line; the size limits hold", () => {
    const { text, workers } = reviewPrompt(project([CR]), REVIEW);
    expect(text).toContain(`worker ${CR} not installed`);
    expect(workers).toEqual([DESIGN]);
    const full = reviewPrompt(project(), REVIEW).text;
    const title = full.split("\n").find((l) => l.startsWith("Review method (hired worker "))!;
    expect(title.length).toBeLessThanOrEqual(800);
  });
});
