/** limit1 AC-14, AC-15: a story checks its own money limit before each run, and names `resume --more-usd` after a `cost-limit` stop. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { STEPS, put, workflows } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, reviewWith } from "./role-fixtures.js";
import { PLAN_ID, runIds, story, storyRepo, task, writesFile } from "./story-fixtures.js";

// The temp folders are made by `storyRepo` (`mkdtempSync(join(tmpdir(), ...))`) and removed here.
afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const END = reviewWith();
const costing = (answer: Json, costUsd: number): Json => ({ ...answer, costUsd });

/** The story file of the switchboard with a story limit. */
const limit = (dir: string, limitUsd: number): void =>
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1, limitUsd }));

/** Task 1 done at a cost of $1.00 (two calls of $0.50) under a story limit of $1.00: the story stops before task 2, with one run in its state. */
async function spentOne(): Promise<string> {
  const dir = await storyRepo();
  limit(dir, 1);
  const first = await story(dir, [costing(writesFile(1), 0.5), costing(reviewWith(), 0.5)]);
  expect(first.code).toBe(3);
  expect(runIds(dir)).toHaveLength(1);
  return dir;
}

describe("limit1 AC-14: a story does not start a run when its money is spent", () => {
  it("limit1 AC-14: the runs of the story state spent the limit: no run starts, the two lines, exit 3", async () => {
    const dir = await spentOne();
    const before = runIds(dir).length;
    const again = await story(dir, [...task(2), END]);
    expect(again.code).toBe(3);
    expect(again.log).toHaveLength(0);
    expect(runIds(dir)).toHaveLength(before);
    expect(again.lines.slice(-2)).toEqual([
      "story stop: the story spent $1.00 of its limit $1.00 (computed price, not a bill); no run was started",
      `next: raise "limitUsd" in .agents/switchboard/story.json, then: agent-stack story ${PLAN_ID}`,
    ]);
  });

  it("limit1 AC-14: $0.01 left still starts the run", async () => {
    const dir = await spentOne();
    limit(dir, 1.01);
    const again = await story(dir, [...task(2), END]);
    expect(again.log).toHaveLength(2);
    expect(runIds(dir)).toHaveLength(2);
    // The run of task 2 spent $0.02, so the story stops before the next run, not before this one.
    expect(again.code).toBe(3);
    expect(again.lines.at(-2)).toContain("story stop: the story spent $1.02 of its limit $1.01");
  });

  it("limit1 AC-14: a run that --from forgot is not in the story state, and its cost does not count", async () => {
    const dir = await storyRepo();
    const forgotten = "r-20261216-000001";
    const folder = join(dir, ".claude/tmp/workflow-runs", forgotten);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "journal.jsonl"), `${JSON.stringify({ type: "step", step: "code", role: "implementer", cost: 100, calls: 1 })}\n`);
    limit(dir, 5);
    const run = await story(dir, [...task(1), ...task(2), END]);
    expect(run.text).not.toContain("story stop: the story spent");
    expect(run.code).toBe(0);
  });
});

describe("limit1 AC-15: a run of the story that stops with cost-limit ends the story", () => {
  it("limit1 AC-15: a task run at its money limit gives the lines of story1 AC-16 and the --more-usd line, exit 3", async () => {
    const dir = await storyRepo({ workflows: workflows(STEPS, { limitUsd: 0.01 }) });
    const run = await story(dir, [costing(writesFile(1), 0.5), END]);
    const [id] = runIds(dir);
    expect(run.code).toBe(3);
    expect(run.text).toContain("stop: cost-limit");
    expect(run.text).toContain(`story stop: task 1 (run ${id}) stopped; answer it as the lines above say`);
    expect(run.lines).toContain(`next: agent-stack story ${PLAN_ID}   (after the answer)`);
    expect(run.lines.at(-1)).toBe(`next: agent-stack resume ${id} --more-usd <n>`);
  });

  it("limit1 AC-15: an end run at its money limit starts no fix run and names the end-run line with the story call, exit 3", async () => {
    const endSteps = [{ step: "review", role: "code-reviewer" }, { step: "again", role: "code-reviewer" }];
    const dir = await storyRepo({ end: endSteps, workflows: { "story-end": { steps: endSteps, limitUsd: 0.01 } } });
    const run = await story(dir, [...task(1), ...task(2), costing(END, 0.5), END]);
    const ids = runIds(dir);
    expect(run.code).toBe(3);
    expect(ids).toHaveLength(3);
    expect(run.text).toContain("it is not red, so no fix run follows");
    expect(run.lines.at(-1)).toBe(`next: agent-stack resume ${ids[2]} --more-usd <n>, then agent-stack story ${PLAN_ID}`);
  });
});
