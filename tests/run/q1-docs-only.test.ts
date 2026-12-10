/**
 * Q1: a task that only changes documents lists no acceptance criteria; its verify checks the text, and the review
 * does not block it for a verify that proves no criteria.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects } from "../hooks/fixture.js";
import { resumeRun } from "../../src/run/engine/index.js";
import { parseTasks } from "../../src/run/engine/plan-file.js";
import { reviewPrompt as buildReview } from "../../src/run/engine/prompts-task.js";

// The builder returns { text, workers } (hire1 AC-9); these tests read the text.
const reviewPrompt = (...a: Parameters<typeof buildReview>): string => buildReview(...a).text;
import { impl, makeFakeExecutable, repo, review, sh, text, type LoggedCall } from "./engine-fixture.js";
import { plan, planSubtasks, toPlanApprove, type PlanSubtask } from "./engine-story-fixture.js";

const tmpDirs: string[] = [];

beforeAll(makeFakeExecutable);
afterEach(() => {
  cleanupProjects();
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const TASKS: PlanSubtask[] = [
  { id: "T1", ac: ["AC-1", "AC-2"], desc: "create the hello file", verify: "test -f hello.txt" },
  { id: "T2", ac: [], desc: "describe the hello file in the notes", verify: "grep -q hello NOTES.md" },
];

const isReview = (c: LoggedCall): boolean => c.prompt.trimStart().startsWith("# Role: review");

describe("Q1: a documents-only task has no criteria", () => {
  it("Q1: the plan role prompt says a documents-only task lists no criteria and its verify checks the text", async () => {
    const r = repo();
    await toPlanApprove(r, [plan({ tasks: TASKS })]);
    const p = r.logged().find((c) => c.prompt.trimStart().startsWith("# Role: plan"))?.prompt ?? "";
    const flat = p.replace(/\s+/g, " ");
    expect(flat).toMatch(/only changes documents .* lists no acceptance criteria/);
    expect(flat).toMatch(/verify checks the text/);
  });

  it("Q1: the review prompt of a task with no criteria says not to block for a verify that proves none", () => {
    const base = { taskId: "T2", taskDesc: "d", diff: "+line", report: "r", verify: "grep -q x NOTES.md" };
    const dir = mkdtempSync(join(tmpdir(), "q1-review-"));
    tmpDirs.push(dir);
    for (const [from, to] of [
      ["agents/code-reviewer.md", "agents/code-reviewer.md"],
      ["skills/portability/SKILL.md", "skills/portability/SKILL.md"],
    ]) {
      mkdirSync(dirname(join(dir, ".claude", to)), { recursive: true });
      copyFileSync(fileURLToPath(new URL(`../../templates/claude/${from}`, import.meta.url)), join(dir, ".claude", to));
    }
    const none = reviewPrompt(dir, { ...base, criteria: [] }).replace(/\s+/g, " ");
    expect(none).toMatch(/lists no criteria/);
    expect(none).toMatch(/Do not block because the verify does not prove criteria/);
    const some = reviewPrompt(dir, { ...base, criteria: ["- **AC-1:** x"] });
    expect(some).not.toContain("lists no criteria");
  });

  it("Q1: the plan file accepts a task with an empty ac", () => {
    const res = parseTasks(JSON.stringify({ stage: "B1", tasks: planSubtasks(TASKS) }));
    expect(typeof res === "string" ? res : "ok").toBe("ok");
  });

  it("Q1: a documents-only task with no criteria and a grep verify is reviewed and committed without a block", async () => {
    const r = repo();
    await toPlanApprove(r, [
      plan({ tasks: TASKS }),
      impl({ writes: { "hello.txt": "hello\n" } }),
      review(),
      impl({ writes: { "NOTES.md": "hello is greeted\n" } }),
      review(),
    ]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) }), text(r)).toBe(0);
    const run = r.run();
    expect(run.status).toBe("finished");
    const t2 = run.tasks.find((t) => t.id === "T2");
    expect(t2?.attempts).toBe(1);
    expect(t2?.commit).toBe(sh(r.dir, "rev-parse", "HEAD"));
    const last = r.logged().filter(isReview).at(-1)?.prompt ?? "";
    expect(last).toContain("Task T2:");
    expect(last.replace(/\s+/g, " ")).toMatch(/lists no criteria/);
  });
});
