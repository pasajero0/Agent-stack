/**
 * taskplan1: the review prompt gets the task brief and the unplanned files; the gate:accept card shows the Brief line.
 * Spec: docs/specs/taskplan1/SPEC.md, AC-6, AC-11, AC-12, AC-16.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "../child-env.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unplannedFiles } from "../../src/run/core/rules/unplanned.js";
import { reviewPrompt } from "../../src/run/adapters/prompts/prompts-task.js";
import { briefCardLine } from "../../src/run/flows/planner/steps-brief.js";

const AGENT_TEMPLATE = fileURLToPath(new URL("../../templates/claude/agents/code-reviewer.md", import.meta.url));
const PORTABILITY_TEMPLATE = fileURLToPath(new URL("../../templates/claude/skills/portability/SKILL.md", import.meta.url));
const BRIEF_PATH ="docs/tasks/r-1.md";
const brief = { files: ["src/a.ts", "tests/a.test.ts"] };

describe("taskplan1 brief review: unplannedFiles", () => {
  it("taskplan1 AC-11: lists an added file the brief does not name, sorted", () => {
    expect(unplannedFiles(["src/z.ts", "src/a.ts", "src/b.ts"], brief, null)).toEqual(["src/b.ts", "src/z.ts"]);
  });

  it("taskplan1 AC-12: removes a leading ./ before it compares", () => {
    expect(unplannedFiles(["./src/a.ts", "./src/new.ts"], brief, null)).toEqual(["src/new.ts"]);
  });

  it("taskplan1 AC-12: no unplanned file gives an empty list", () => {
    expect(unplannedFiles(["src/a.ts"], brief, null)).toEqual([]);
  });

  it("taskplan1 AC-16: the brief file is listed when the diff changes or deletes it", () => {
    expect(unplannedFiles(["src/a.ts"], brief, BRIEF_PATH)).toEqual([BRIEF_PATH]);
  });

  it("taskplan1 AC-16: the brief file is listed once when it is also added", () => {
    expect(unplannedFiles([BRIEF_PATH], brief, BRIEF_PATH)).toEqual([BRIEF_PATH]);
  });
});

const base = { taskId: "task-1", taskDesc: "do it", criteria: [], diff: "d", report: "r", verify: "true" };

describe("taskplan1 brief review: review prompt", () => {
  // A temp project with the template reviewer agent: this repo's own .claude/ is not in git, so CI lacks it.
  let proj = "";
  beforeAll(() => {
    proj = mkdtempSync(join(tmpdir(), "tp1-prompt-"));
    mkdirSync(join(proj, ".claude", "agents"), { recursive: true });
    copyFileSync(AGENT_TEMPLATE, join(proj, ".claude", "agents", "code-reviewer.md"));
    mkdirSync(join(proj, ".claude", "skills", "portability"), { recursive: true });
    copyFileSync(PORTABILITY_TEMPLATE, join(proj, ".claude", "skills", "portability", "SKILL.md"));
  });
  afterAll(() => {
    rmSync(proj, { recursive: true, force: true });
  });

  it("taskplan1 AC-11: the brief goes into a task_brief tag", () => {
    const p = reviewPrompt(proj, { ...base, brief: "Goal: x" });
    expect(p).toMatch(/<task_brief[^>]*>[\s\S]*Goal: x[\s\S]*<\/task_brief>/);
  });

  it("taskplan1 AC-11: a non-empty unplanned list goes into a data tag as paths only", () => {
    const p = reviewPrompt(proj, { ...base, brief: "Goal: x", unplanned: ["src/new.ts", "src/other.ts"] });
    expect(p).toMatch(/<unplanned_files[^>]*>\s*src\/new\.ts\nsrc\/other\.ts\s*<\/unplanned_files>/);
  });

  it("taskplan1 AC-12: an empty list gives no unplanned block", () => {
    const p = reviewPrompt(proj, { ...base, brief: "Goal: x", unplanned: [] });
    expect(p).not.toMatch(/<unplanned_files/);
  });

  it("taskplan1 AC-12: a fix task gets the brief and no unplanned block", () => {
    const p = reviewPrompt(proj, { ...base, taskId: "fix-1", brief: "Goal: x" });
    expect(p).toMatch(/<task_brief/);
    expect(p).not.toMatch(/<unplanned_files/);
  });

  it("taskplan1 AC-11: a run without a brief has no task_brief tag", () => {
    expect(reviewPrompt(proj, base)).not.toMatch(/<task_brief/);
  });

  it("taskplan1 AC-11: code-reviewer item 8 holds the rule", () => {
    const text = readFileSync(AGENT_TEMPLATE, "utf8");
    expect(text).toMatch(/unplanned/i);
  });
});

describe("taskplan1 brief review: accept card", () => {
  it("taskplan1 AC-6: the Brief line has the exact form", () => {
    expect(briefCardLine("r-1", { goal: "Do the thing", tier: "M", complexity: "medium" })).toBe(
      "Brief: docs/tasks/r-1.md — Do the thing (M · medium)"
    );
  });
});

vi.mock("../../src/run/flows/task-cycle/implement.js", async (orig) => ({
  ...(await orig<typeof import("../../src/run/flows/task-cycle/implement.js")>()),
  lastImplement: () => ({ report: "done" }),
}));

describe("taskplan1 brief review: a failing git read", () => {
  it("taskplan1 AC-11: the review step throws when git cannot read the added paths", async () => {
    const { review } = await import("../../src/run/flows/task-cycle/review.js");
    const dir = mkdtempSync(join(tmpdir(), "tp1-review-"));
    try {
      spawnSync("git", ["init", "-q"], { cwd: dir });
      // A base that git does not know: the untracked read works, the diff against the base fails.
      const task = { id: "task-1", taskBase: "no-such-ref", notes: [], tier: "medium" };
      const ctx = {
        projectDir: dir,
        cfg: {},
        run: { id: "r-1", mode: "task", stage: null, next: "review", tasks: [task] },
        mode: { taskInfo: () => ({ desc: "d", criteria: [], verify: "true", brief: { value: brief, text: "brief" } }) },
      } as unknown as Parameters<typeof review>[0];
      await expect(review(ctx, "task-1")).rejects.toThrow(/git diff --name-only --no-renames -z --diff-filter=A .* failed/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
