/**
 * size1: the spec size budget — in the spec prompt, and on the gate:spec-approve card.
 * Spec: docs/specs/v04/SPEC.md, "Gate card" (spec-approve), "Spec role budget".
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, git } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { SPEC_BUDGET, specBudget } from "../../src/run/flows/planner/spec-helpers.js";
import { specPrompt } from "../../src/run/adapters/prompts/prompts.js";
import { makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";
import { clarify, scout, spec, SPEC_PATH, specMd, TASK_DESC } from "./engine-story-fixture.js";

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "size1-"));
  mkdirSync(join(dir, ".claude/skills/spec"), { recursive: true });
  writeFileSync(join(dir, ".claude/skills/spec/SKILL.md"), "SKILL for $ARGUMENTS\n");
  return dir;
}

const base = { stage: "A1", title: "T", description: "D", answers: [] };

describe("size1 spec prompt", () => {
  it("size1 AC-1: the budget constants are 150/8 for a task and 300/15 for a story", () => {
    expect(SPEC_BUDGET.task).toEqual({ lines: 150, criteria: 8 });
    expect(SPEC_BUDGET.story).toEqual({ lines: 300, criteria: 15 });
    expect(specBudget("task")).toEqual({ size: "task", lines: 150, criteria: 8 });
    expect(specBudget("story")).toEqual({ size: "story", lines: 300, criteria: 15 });
  });

  it("size1 AC-1: the prompt holds the confirmed size and its budget, and what to cut first", () => {
    const t = specPrompt(project(), { ...base, budget: specBudget("task") });
    expect(t).toContain("confirmed size task; the spec has at most 150 lines and 8 criteria");
    expect(t).toContain("Over budget: <why>");
    expect(t).toContain("link to it");
    const s = specPrompt(project(), { ...base, budget: specBudget("story") });
    expect(s).toContain("confirmed size story; the spec has at most 300 lines and 15 criteria");
  });
});

const BRANCH = { extra: { specFlow: "branch" } };

async function card(size: "task" | "story", md: string): Promise<string> {
  const r: Repo = repo(BRANCH);
  git(r.dir, "switch", "-q", "-c", "release/1.0");
  r.script([scout(), clarify({ size }), spec({ writes: { [SPEC_PATH]: md } })]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  return text(r);
}

const long = (n: number, reason?: string): string =>
  `${specMd()}${reason === undefined ? "" : `\nOver budget: ${reason}\n`}${Array.from({ length: n }, (_, i) => `note ${i}`).join("\n")}\n`;

describe("size1 spec-approve card", () => {
  beforeAll(makeFakeExecutable);
  afterEach(() => cleanupProjects());

  it("size1 AC-2: a spec over the line budget shows the counts, the budget and the role's line", async () => {
    const t = await card("task", long(160, "two clients to cover"));
    expect(t).toContain("budget for a task: 150 lines, 8 criteria");
    expect(t).toMatch(/size: \d+ lines, 2 criteria/);
    expect(t).toContain("OVER BUDGET");
    expect(t).toContain("two clients to cover");
  }, 60_000);

  it("size1 AC-2: an over-budget spec with no reason line says so; the run is not refused", async () => {
    const t = await card("task", long(160));
    expect(t).toContain("OVER BUDGET");
    expect(t).toContain("(no reason given)");
  }, 60_000);

  it("size1 AC-3: a spec in budget shows the counts and no mark", async () => {
    const t = await card("task", specMd());
    expect(t).toContain("budget for a task: 150 lines, 8 criteria");
    expect(t).not.toContain("OVER BUDGET");
  }, 60_000);

  it("size1 AC-3: the same length is in budget for a story", async () => {
    const t = await card("story", long(160));
    expect(t).toContain("budget for a story: 300 lines, 15 criteria");
    expect(t).not.toContain("OVER BUDGET");
  }, 60_000);
});
