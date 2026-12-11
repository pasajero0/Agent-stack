/**
 * replan1: `r <comment>` at gate:plan-approve after a replan runs the replan again with the comment and the same done
 * sub-tasks, never a full new plan; the marker stays until approval. Spec: docs/specs/replan1/SPEC.md, AC-7.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { makeFakeExecutable, repo, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, twoTasksDone, TWO_TASKS, type PlanSubtask } from "./engine-story-fixture.js";
import { impl } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line and a wave, as the human asked";
const COMMENT = "also say the wave twice";
const COPY_PATH = ".claude/tmp/B1/tasks.before-replan.json";
const LIVE = process.pid;

const THREE_TASKS: PlanSubtask[] = [...TWO_TASKS, { id: "T3", ac: ["AC-2"], desc: "make the bye wave", verify: "test -f wave.txt" }];
const T4: PlanSubtask = { id: "T4", ac: ["AC-2", "AC-3"], desc: "say bye in one line and wave", verify: "test -f wave.txt" };
const T5: PlanSubtask = { id: "T5", ac: ["AC-2", "AC-3"], desc: "say bye in one line and wave twice", verify: "test -f wave.txt" };

const changedSpec = (): string =>
  specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + "- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n";

const read = (r: Repo, path: string): string => readFileSync(join(r.dir, path), "utf8");
const entryIds = (r: Repo): unknown[] => {
  const raw: unknown = JSON.parse(read(r, TASKS_PATH));
  if (typeof raw !== "object" || raw === null || !("tasks" in raw) || !Array.isArray(raw.tasks)) throw new Error("subtasks.json has no tasks");
  return (raw.tasks as Json[]).map((e) => e.id);
};
const planPrompts = (r: Repo): string[] => r.logged().filter((c) => c.prompt.trimStart().startsWith("# Role: plan")).map((c) => c.prompt);

/** A replan waiting at gate:plan-approve (T1, T2 done, T4 new). */
async function toReplanned(): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan({ tasks: THREE_TASKS }), ...twoTasksDone(), impl({ status: "BLOCKED", report: "the wave is unclear" }), plan({ tasks: [T4] }), plan({ tasks: [T5] })]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: LIVE }) }), text(r)).toBe(3);
  write(r.dir, SPEC_PATH, changedSpec());
  expect(await resumeRun({ ...r.opts({ gate: ["r"], pid: LIVE }) }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:plan-approve", replan: { from: "implement:T3" } });
  return r;
}

describe("replan1: r at gate:plan-approve after a replan (AC-7)", () => {
  it("replan1 AC-7: r <comment> runs the replan again with the comment and the same done sub-tasks, never a full plan", async () => {
    const r = await toReplanned();
    const before = r.run().replan;
    expect(await resumeRun({ ...r.opts({ gate: [`r ${COMMENT}`], pid: LIVE }) }), text(r)).toBe(3);
    const prompt = planPrompts(r).at(-1) ?? "";
    expect(prompt).toContain("This is a replan.");
    expect(prompt).toContain("T1 [AC-1] done: create the hello file; verify: test -f hello.txt");
    expect(prompt).toContain(COMMENT);
    expect(prompt).toContain("Return only new sub-tasks.");
    expect(r.run()).toMatchObject({ next: "gate:plan-approve", replan: before });
    expect(r.run().gates.at(-1)).toMatchObject({ gate: "gate:plan-approve", decision: "reject", comment: COMMENT });
    // The done entries stay in subtasks.json; only the new sub-task is the new one.
    expect(entryIds(r)).toEqual(["T1", "T2", "T5"]);
    expect(existsSync(join(r.dir, COPY_PATH))).toBe(true);
  });
});
