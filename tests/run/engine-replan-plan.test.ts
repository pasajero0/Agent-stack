/**
 * replan1: the plan step while the replan marker is set — the prompt's replan block, the checks of the new
 * sub-tasks, subtasks.json as done, deferred, then new entries, and a replan that fails twice. Spec:
 * docs/specs/replan1/SPEC.md, Contract "Plan step in replan", AC-4, AC-11.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { verifyIds } from "../../src/run/flows/task-cycle/accept-card.js";
import { newTask } from "../../src/run/adapters/run/context.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { CycleRecord } from "../../src/run/core/types/types.js";
import { DEAD_PID, impl, makeFakeExecutable, repo, sh, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, patchRun, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, twoTasksDone, TWO_TASKS, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line and a wave, as the human asked";
const COPY_PATH = ".claude/tmp/B1/tasks.before-replan.json";
/** A live driver (this process): verify finds the stage through the run in spec flow branch (v04 AC-89). */
const LIVE = process.pid;

/** T1 and T2 of TWO_TASKS, then T3, which the BLOCKED call leaves open. */
const THREE_TASKS: PlanSubtask[] = [...TWO_TASKS, { id: "T3", ac: ["AC-2"], desc: "make the bye wave", verify: "test -f wave.txt" }];
/** The new sub-task of a good replan: it covers the changed AC-2 and the added AC-3. */
const T4: PlanSubtask = { id: "T4", ac: ["AC-2", "AC-3"], desc: "say bye in one line and wave", verify: "test -f wave.txt" };

/** The spec with AC-2 reworded and AC-3 added: criteria added AC-3, changed AC-2. */
const changedSpec = (): string =>
  specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + "- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n";

const read = (r: Repo, path: string): string => readFileSync(join(r.dir, path), "utf8");
const entries = (r: Repo, path: string): Json[] => {
  const raw: unknown = JSON.parse(read(r, path));
  if (typeof raw !== "object" || raw === null || !("tasks" in raw) || !Array.isArray(raw.tasks)) throw new Error(`${path} has no tasks`);
  return raw.tasks as Json[];
};
const ids = (list: Json[]): unknown[] => list.map((e) => e.id);
const planPrompts = (r: Repo): string[] => r.logged().filter((c) => c.prompt.trimStart().startsWith("# Role: plan")).map((c) => c.prompt);
const DEFERRED = { reason: "needs the key", limitReason: "attempts" as const, at: "2026-12-04T00:00:00.000Z", patch: null };

/**
 * Spec flow branch; T1 and T2 commit, T3 reports BLOCKED. The human edits the spec while gate:limit waits and retries:
 * implement:T3 finds the change, and the run waits at gate:spec-approve. `replans` are the plan calls after `p`.
 * `records` changes the run-file records before `p` (a deferred T2, a T1 not done).
 */
async function toChanged(replans: Json[], records: (t: CycleRecord) => CycleRecord = (t) => t): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan({ tasks: THREE_TASKS }), ...twoTasksDone(), impl({ status: "BLOCKED", report: "the wave is unclear" }), ...replans]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T3" });
  write(r.dir, SPEC_PATH, changedSpec());
  expect(await resumeRun({ ...r.opts({ gate: ["r"], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:spec-approve", returnTo: "implement:T3" });
  patchRun(r, { tasks: r.run().tasks.map(records) });
  r.out.length = 0;
  return r;
}

/**
 * `p <reason>` at the changed-spec card; the run goes to plan, then to gate:plan-approve or a stop. A driver that
 * stops with exit 1 keeps the lock, so a test that resumes after it answers as a dead driver (`pid` DEAD_PID).
 */
const answerP = async (r: Repo, pid = LIVE): Promise<number> => resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid }) });

const deferT2 = (t: CycleRecord): CycleRecord => (t.id === "T2" ? { ...t, commit: null, deferred: DEFERRED } : t);
const undoT1 = (t: CycleRecord): CycleRecord => (t.id === "T1" ? { ...t, commit: null } : t);

describe("replan1: the plan step while the replan marker is set (AC-4)", () => {
  it("replan1 AC-4: the plan role gets the done sub-tasks read-only, the deferred ids and the criteria change", async () => {
    const r = await toChanged([plan({ tasks: [T4] })], deferT2);
    expect(await answerP(r), text(r)).toBe(3);
    const prompt = planPrompts(r).at(-1) ?? "";
    expect(prompt).toContain("This is a replan.");
    expect(prompt).toContain("T1 [AC-1] done: create the hello file; verify: test -f hello.txt");
    expect(prompt).not.toMatch(/T[23] \[AC-2\] done:/);
    expect(prompt).toMatch(/^Deferred sub-tasks.*: T2$/m);
    expect(prompt).toContain("criteria: added AC-3 · changed AC-2");
    expect(prompt).toContain("Return only new sub-tasks. Put every added or changed criterion into the ac of a new sub-task.");
  });

  it("replan1 AC-4: subtasks.json is the done entries unchanged, the deferred entries, then the new sub-tasks; the run waits at gate:plan-approve", async () => {
    const r = await toChanged([plan({ tasks: [T4] })], deferT2);
    const commits = sh(r.dir, "rev-list", "HEAD~0");
    expect(await answerP(r), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:plan-approve");
    // The marker and the old plan copy stay until the replanned plan is approved.
    expect(run.replan).toMatchObject({ finished: true });
    expect(existsSync(join(r.dir, COPY_PATH))).toBe(true);
    const old = entries(r, COPY_PATH);
    const now = entries(r, TASKS_PATH);
    expect(ids(now)).toEqual(["T1", "T2", "T4"]);
    expect(now.slice(0, 2)).toEqual(old.filter((e) => e.id === "T1" || e.id === "T2"));
    expect(now[0]?.passes).toBe(true);
    expect(now[2]).toMatchObject({ id: "T4", ac: ["AC-2", "AC-3"], verify: "test -f wave.txt", passes: false });
    // The plan step moves no commit: the spec commit of p is the only one added.
    expect(sh(r.dir, "rev-list", "HEAD~1")).toBe(commits);
  });

  it("replan1 AC-4: with no deferred sub-task, subtasks.json is the done entries, then the new ones", async () => {
    const r = await toChanged([plan({ tasks: [T4] })]);
    expect(await answerP(r), text(r)).toBe(3);
    const now = entries(r, TASKS_PATH);
    expect(ids(now)).toEqual(["T1", "T2", "T4"]);
    expect(now.slice(0, 2)).toEqual(entries(r, COPY_PATH).slice(0, 2));
    expect(planPrompts(r).at(-1)).toMatch(/^Deferred sub-tasks.*: none$/m);
  });

  it("replan1 AC-4: the final check still runs the verify of each done sub-task", async () => {
    const r = await toChanged([plan({ tasks: [T4] })], deferT2);
    expect(await answerP(r), text(r)).toBe(3);
    const now = entries(r, TASKS_PATH);
    // With no deferred sub-task the final check is `.claude/bin/verify` with no ids: every entry of subtasks.json.
    expect(now.find((e) => e.id === "T1")).toMatchObject({ verify: "test -f hello.txt" });
    // With one, it runs the ids of the plan records not deferred: the done T1 stays in, next to the new T4.
    const run = r.run();
    const approved = [...run.tasks.filter((t) => t.id !== "T3"), newTask("T4")];
    expect(verifyIds({ ...run, tasks: approved })).toEqual(["T1", "T4"]);
  });
});

/** The first plan call breaks a check and the second is good: the problem goes to the second call. */
const CASES: { name: string; bad: PlanSubtask[]; records?: (t: CycleRecord) => CycleRecord; problem: string }[] = [
  { name: "a reused done id", bad: [{ ...T4, id: "T1" }], problem: "task T1 is done or deferred; use a new id" },
  { name: "a reused deferred id", bad: [{ ...T4, id: "T2" }], records: deferT2, problem: "task T2 is done or deferred; use a new id" },
  { name: "an id the spec lacks", bad: [{ ...T4, ac: ["AC-2", "AC-3", "AC-9"] }], problem: "task T4 covers AC-9, which the spec does not have" },
  { name: "an added or changed id in no new sub-task", bad: [{ ...T4, ac: ["AC-3"] }], problem: "no new sub-task covers AC-2, which were added or changed" },
  { name: "a criterion of the spec not covered", bad: [T4], records: undoT1, problem: "no task covers AC-1 of the spec" },
  { name: "a plan that is not valid by itself", bad: [{ ...T4, tier: "L", splitReason: " " }], problem: "task T4 is tier L and needs a splitReason" },
];

describe("replan1: a replan output that breaks a check is undone and run once more (AC-11)", () => {
  for (const c of CASES) {
    it(`replan1 AC-11: ${c.name} is undone and the role runs once more with the problem`, async () => {
      const good = c.records === undoT1 ? [{ ...T4, ac: ["AC-1", "AC-2", "AC-3"] }] : [T4];
      const r = await toChanged([plan({ tasks: c.bad }), plan({ tasks: good })], c.records);
      expect(await answerP(r), text(r)).toBe(3);
      expect(text(r)).toContain(`plan: ${c.problem}`);
      expect(text(r)).toContain("Undone; running plan once more.");
      const prompts = planPrompts(r);
      expect(prompts.at(-1)).toContain(c.problem);
      expect(prompts.at(-1)).toContain("This is a replan.");
      expect(r.run().next).toBe("gate:plan-approve");
      expect(ids(entries(r, TASKS_PATH)).at(-1)).toBe("T4");
    });
  }

  it("replan1 AC-11: failing twice exits 1 and keeps the marker and the old plan copy; --resume runs the replan again", async () => {
    const bad = plan({ tasks: [{ ...T4, id: "T1" }] });
    const r = await toChanged([bad, bad, plan({ tasks: [T4] })]);
    expect(await answerP(r, DEAD_PID), text(r)).toBe(1);
    expect(text(r)).toContain("The plan role failed twice (task T1 is done or deferred; use a new id)");
    const run = r.run();
    expect(run.next).toBe("plan");
    expect(run.replan).toMatchObject({ finished: true });
    expect(existsSync(join(r.dir, COPY_PATH))).toBe(true);
    expect(existsSync(join(r.dir, TASKS_PATH))).toBe(false);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ pid: LIVE }) }), text(r)).toBe(3);
    expect(planPrompts(r).at(-1)).toContain("This is a replan.");
    expect(r.run().next).toBe("gate:plan-approve");
    expect(ids(entries(r, TASKS_PATH))).toEqual(["T1", "T2", "T4"]);
  });

  /** Fails twice, so the run stays at plan with the marker; then `tasks` is written as a leftover subtasks.json. */
  async function leftover(tasks: (old: Json[]) => Json[], replans: Json[]): Promise<{ r: Repo; calls: number }> {
    const bad = plan({ tasks: [{ ...T4, id: "T1" }] });
    const r = await toChanged([bad, bad, ...replans]);
    expect(await answerP(r, DEAD_PID), text(r)).toBe(1);
    write(r.dir, TASKS_PATH, JSON.stringify({ stage: "B1", tasks: tasks(entries(r, COPY_PATH)) }, null, 2) + "\n");
    return { r, calls: planPrompts(r).length };
  }

  const newEntry = (t: PlanSubtask): Json => ({ id: t.id, ac: t.ac, tier: "S", complexity: "low", desc: t.desc, verify: t.verify, passes: false });

  it("replan1 AC-11: in replan a leftover subtasks.json that passes the replan checks is kept", async () => {
    const { r, calls } = await leftover((old) => [...old.slice(0, 2), newEntry({ ...T4, desc: "the leftover T4" })], []);
    expect(await resumeRun({ ...r.opts({ pid: LIVE }) }), text(r)).toBe(3);
    expect(planPrompts(r)).toHaveLength(calls);
    expect(r.run().next).toBe("gate:plan-approve");
    expect(entries(r, TASKS_PATH).at(-1)).toMatchObject({ id: "T4", desc: "the leftover T4" });
  });

  it("replan1 AC-11: in replan a leftover subtasks.json that breaks a replan check is deleted and the replan runs again", async () => {
    // Every criterion is covered, but the changed AC-2 is in no new sub-task.
    const { r, calls } = await leftover((old) => [...old.slice(0, 2), newEntry({ ...T4, ac: ["AC-3"], desc: "the leftover T4" })], [plan({ tasks: [T4] })]);
    expect(await resumeRun({ ...r.opts({ pid: LIVE }) }), text(r)).toBe(3);
    expect(planPrompts(r)).toHaveLength(calls + 1);
    expect(entries(r, TASKS_PATH).at(-1)).toMatchObject({ id: "T4", desc: T4.desc });
    expect(existsSync(join(r.dir, COPY_PATH))).toBe(true);
  });
});
