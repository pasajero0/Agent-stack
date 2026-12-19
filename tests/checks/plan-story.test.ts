/** story1 AC-13: plan-check and the parser of the plan: one number is one task, a task has text, a task has a title. */
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { parseTasks } from "../../src/checks/plan-parse.js";
import { planCheck } from "../../src/checks/plan-check.js";
import { headSha } from "../../src/run/adapters/git/git.js";
import { GATES, git, put, repo } from "../runner/cycle-fixtures.js";
import { cleanProjects, copy, type Json } from "../runner/fixtures.js";

afterEach(cleanProjects);

const SPEC = "# Spec\n\n## Criteria\n\n- **AC-1:** the first thing works\n- **AC-2:** the second thing works\n";
const NAMES = { all: ["task"], verifying: ["task"], writing: ["task"], faults: {} };
const gates = (): Json => ({ ...copy(GATES), run: { allowedCommands: ["pnpm vitest run", "grep", "true"] } });

const body = (heading: string, id: string, text: string | null): string =>
  [heading, "Workflow: task", `Criteria: ${id}`, ...(text === null ? [] : [`Text: ${text}`]), "Verify: pnpm vitest run tests/a.test.ts"].join("\n");

function problems(plan: string): string[] {
  const dir = repo({ gates: gates() });
  mkdirSync(`${dir}/tests`, { recursive: true });
  put(dir, "docs/x/SPEC.md", SPEC);
  put(dir, "tests/a.test.ts", "x\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: spec");
  const base = headSha(dir);
  put(dir, "docs/x/PLAN.md", `# Plan\n\n${plan}\n`);
  return planCheck(dir, base, NAMES).problems;
}

describe("story1 AC-13: plan-check", () => {
  it("story1 AC-13: Task 02 and Task 2 are one number: one line names it", () => {
    const found = problems([body("## Task 02: a", "AC-1", "do a"), body("## Task 2: b", "AC-2", "do b")].join("\n\n"));
    const same = found.filter((p) => p.includes("more than one task"));
    expect(same).toHaveLength(1);
    expect(same[0]).toContain("Task 02");
    expect(same[0]).toContain("Task 2");
  });

  it("story1 AC-13: three tasks with one number are one line; different numbers have no such line", () => {
    const three = problems([body("## Task 1: a", "AC-1", "a"), body("## Task 01: b", "AC-2", "b"), body("## Task 001: c", "AC-2", "c")].join("\n\n"));
    expect(three.filter((p) => p.includes("more than one task"))).toHaveLength(1);
    const fine = problems([body("## Task 1: a", "AC-1", "a"), body("## Task 2: b", "AC-2", "b")].join("\n\n"));
    expect(fine).toEqual([]);
  });

  it("story1 AC-13: a task with no Text line is red, and so is one with an empty Text", () => {
    const none = problems([body("## Task 1: a", "AC-1", null), body("## Task 2: b", "AC-2", "b")].join("\n\n"));
    expect(none).toEqual(["Task 1: Text: is missing"]);
    const empty = problems([body("## Task 1: a", "AC-1", "a"), body("## Task 2: b", "AC-2", "   ")].join("\n\n"));
    expect(empty).toEqual(["Task 2: Text: is empty"]);
  });
});

describe("story1 AC-14: the title of a task", () => {
  const title = (heading: string): string | undefined => parseTasks(`${heading}\nWorkflow: task\n`)[0]?.title;

  it("story1 AC-14: the title is the heading text after the number, with no colon or dash", () => {
    expect(title("## Task 2: change the diff")).toBe("change the diff");
    expect(title("## Task 3 - the dash")).toBe("the dash");
    expect(title("## Task 4 — long dash")).toBe("long dash");
    expect(title("## Task 5 – short dash")).toBe("short dash");
    expect(title("### Task 6:   spaces   ")).toBe("spaces");
    expect(title("## Task 7: a: b - c")).toBe("a: b - c");
  });

  it("story1 AC-14: a heading with no text after the number has an empty title", () => {
    expect(title("## Task 8")).toBe("");
    expect(title("## Task 9:")).toBe("");
    expect(title("## Task 10 - ")).toBe("");
  });

  it("story1 AC-14: the number stays as written, and the title is there for each task", () => {
    const tasks = parseTasks("## Task 02: a\nText: x\n\n## Task 3: b\nText: y\n");
    expect(tasks.map((t) => [t.n, t.title])).toEqual([["02", "a"], ["3", "b"]]);
  });
});
