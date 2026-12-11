/**
 * replan1: approval of a replanned plan at gate:plan-approve — run.tasks keeps the done and deferred records, adds a
 * record per new sub-task, then the fix records not done; the marker and the old plan copy go; the run goes to
 * implement of the first new sub-task with no base-check (or to base-check when no plan was approved before); a fix
 * sub-task not done runs after the last plan sub-task. Spec: docs/specs/replan1/SPEC.md, "gate:plan-approve after a
 * replan", "Next sub-task", AC-6, AC-14.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { transition } from "../../src/run/core/rules/transitions.js";
import type { CycleRecord } from "../../src/run/core/types/types.js";
import { impl, makeFakeExecutable, repo, review, sh, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, patchRun, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, twoTasksDone, TWO_TASKS, type PlanSubtask } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line and a wave, as the human asked";
const COPY_PATH = ".claude/tmp/B1/tasks.before-replan.json";
/** A live driver (this process): verify finds the stage through the run in spec flow branch (v04 AC-89). */
const LIVE = process.pid;

const THREE_TASKS: PlanSubtask[] = [...TWO_TASKS, { id: "T3", ac: ["AC-2"], desc: "make the bye wave", verify: "test -f wave.txt" }];
/** The new sub-task of a good replan: it covers the changed AC-2 and the added AC-3. */
const T4: PlanSubtask = { id: "T4", ac: ["AC-2", "AC-3"], desc: "say bye in one line and wave", verify: "test -f wave.txt" };

const WAVE = "- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n";
/** The spec with AC-2 reworded and AC-3 added: criteria added AC-3, changed AC-2. */
const changedSpec = (): string => specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + WAVE;

const DEFERRED = { reason: "needs the key", limitReason: "attempts" as const, at: "2026-12-04T00:00:00.000Z", patch: null };
const deferT2 = (t: CycleRecord): CycleRecord => (t.id === "T2" ? { ...t, commit: null, deferred: DEFERRED } : t);

const read = (r: Repo, path: string): string => readFileSync(join(r.dir, path), "utf8");
const entries = (r: Repo, path: string): Json[] => {
  const raw: unknown = JSON.parse(read(r, path));
  if (typeof raw !== "object" || raw === null || !("tasks" in raw) || !Array.isArray(raw.tasks)) throw new Error(`${path} has no tasks`);
  return raw.tasks as Json[];
};
const stepNames = (r: Repo): string[] => r.run().steps.map((s) => s.step);
/** The step entries after the last gate:plan-approve entry. */
const afterPlanApprove = (r: Repo): string[] => {
  const steps = stepNames(r);
  return steps.slice(steps.lastIndexOf("gate:plan-approve") + 1);
};
const ids = (r: Repo): string[] => r.run().tasks.map((t) => t.id);

/** A fix record F1 not done, as a reject at gate:accept leaves it, with work counted on it. */
const F1: CycleRecord = {
  id: "fix-1",
  taskBase: null,
  attempts: 2,
  blockingCount: 1,
  lastFeedback: "The human rejected the result at gate:accept: wave twice",
  checks: [],
  notes: ["an old note"],
  allowedChanges: [],
  pendingChanges: [],
  commit: null,
};

/**
 * Spec flow branch; T1 and T2 commit, T3 reports BLOCKED. The human edits the spec (`body`) while gate:limit waits
 * and retries: implement:T3 finds the change. `records` changes the run-file records before `p`; `p <reason>` runs
 * the replan, and the run waits at gate:plan-approve. `after` are the calls after the replan's plan call.
 */
async function toReplanned(o: { replan?: PlanSubtask[]; after?: Json[]; records?: (ts: CycleRecord[]) => CycleRecord[]; body?: string } = {}): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan({ tasks: THREE_TASKS }), ...twoTasksDone(), impl({ status: "BLOCKED", report: "the wave is unclear" }), plan({ tasks: o.replan ?? [T4] }), ...(o.after ?? [])]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: LIVE }) }), text(r)).toBe(3);
  write(r.dir, SPEC_PATH, o.body ?? changedSpec());
  expect(await resumeRun({ ...r.opts({ gate: ["r"], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:spec-approve", returnTo: "implement:T3" });
  if (o.records) patchRun(r, { tasks: o.records(r.run().tasks) });
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:plan-approve", replan: { from: "implement:T3" } });
  return r;
}

/** `a` at gate:plan-approve. */
const approve = (r: Repo): Promise<number> => resumeRun({ ...r.opts({ gate: ["a"], pid: LIVE }) });

const BLOCKED = (): Json => impl({ status: "BLOCKED", report: "stop here" });

describe("replan1: approval of a replanned plan (AC-6)", () => {
  it("replan1 AC-6: the replanned event goes from gate:plan-approve to implement of its task", () => {
    expect(transition("gate:plan-approve", { type: "replanned", task: "T4" }, null)).toEqual({ next: "implement:T4", status: "running" });
  });

  it("replan1 AC-6: run.tasks keeps the done and deferred records and adds a record per new sub-task; the marker and the old plan copy go", async () => {
    const r = await toReplanned({ records: (ts) => ts.map(deferT2), after: [BLOCKED()] });
    const before = r.run().tasks;
    const t1 = before.find((t) => t.id === "T1");
    const t2 = before.find((t) => t.id === "T2");
    expect(existsSync(join(r.dir, COPY_PATH))).toBe(true);
    expect(await approve(r), text(r)).toBe(3);
    const run = r.run();
    expect(ids(r)).toEqual(["T1", "T2", "T4"]);
    expect(run.tasks[0]).toEqual(t1);
    expect(run.tasks[1]).toEqual(t2);
    expect(run.tasks[1]?.deferred).toEqual(DEFERRED);
    expect(run.tasks[2]).toMatchObject({ id: "T4", commit: null, attempts: 1 });
    expect(run.replan).toBeUndefined();
    expect(existsSync(join(r.dir, COPY_PATH))).toBe(false);
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:plan-approve", decision: "approve" });
  });

  it("replan1 AC-6: from implement the approval goes to implement of the first new sub-task with no base-check", async () => {
    const r = await toReplanned({ after: [BLOCKED()] });
    const baseChecks = stepNames(r).filter((s) => s === "base-check").length;
    expect(await approve(r), text(r)).toBe(3);
    expect(afterPlanApprove(r)[0]).toBe("implement:T4");
    expect(stepNames(r).filter((s) => s === "base-check").length).toBe(baseChecks);
    expect(r.run()).toMatchObject({ next: "gate:limit", returnTo: "implement:T4" });
  });

  it("replan1 AC-6: from gate:accept the approval also goes to implement of the first new sub-task", async () => {
    const r = await toReplanned({ after: [BLOCKED()] });
    const marker = r.run().replan;
    if (marker === undefined) throw new Error("no replan marker");
    patchRun(r, { replan: { ...marker, from: "gate:accept" } });
    expect(await approve(r), text(r)).toBe(3);
    expect(afterPlanApprove(r)[0]).toBe("implement:T4");
    expect(r.run().replan).toBeUndefined();
  });

  it("replan1 AC-6: a fix sub-task not done is reset with its id kept and runs after the last plan sub-task", async () => {
    const r = await toReplanned({
      records: (ts) => [...ts, F1],
      after: [impl({ writes: { "wave.txt": "wave\n" }, subject: "Add the wave" }), review(), BLOCKED()],
    });
    expect(await approve(r), text(r)).toBe(3);
    const run = r.run();
    expect(ids(r)).toEqual(["T1", "T2", "T4", "fix-1"]);
    expect(run.tasks.find((t) => t.id === "T4")?.commit).toMatch(/^[0-9a-f]{40}$/);
    // F1 was reset at the approval: its 2 old attempts and its note are gone; the BLOCKED call counts 1.
    expect(run.tasks.find((t) => t.id === "fix-1")).toMatchObject({ attempts: 1, commit: null });
    expect(run.tasks.find((t) => t.id === "fix-1")?.notes).not.toContain("an old note");
    expect(afterPlanApprove(r)).toEqual(["implement:T4", "checks:T4", "review:T4", "commit:T4", "implement:fix-1", "gate:limit"]);
    expect(run).toMatchObject({ next: "gate:limit", returnTo: "implement:fix-1" });
  });

  it("replan1 AC-6: with no fix sub-task not done, gate:measure follows the last plan sub-task", async () => {
    const r = await toReplanned({ after: [impl({ writes: { "wave.txt": "wave\n" }, subject: "Add the wave" }), review()] });
    expect(await approve(r), text(r)).toBe(3);
    const after = afterPlanApprove(r);
    expect(after.slice(0, 4)).toEqual(["implement:T4", "checks:T4", "review:T4", "commit:T4"]);
    // gate:measure's measurements are its `measure` work entry (F1); then it waits, or passes on to gate:accept.
    expect(after[4]).toMatch(/^(gate:)?measure$/);
    expect(after.filter((s) => s.startsWith("implement:"))).toEqual(["implement:T4"]);
    expect(["gate:measure", "gate:accept"]).toContain(r.run().next);
  });
});

describe("replan1: the replan cases (AC-14)", () => {
  it("replan1 AC-14: with no done sub-task the replan rebuilds the whole plan and goes to its first sub-task", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", WORK);
    const whole: PlanSubtask[] = [
      { id: "T1", ac: ["AC-1"], desc: "create the hello file, rebuilt", verify: "test -f hello.txt" },
      { id: "T2", ac: ["AC-2", "AC-3"], desc: "say bye in one line and wave", verify: "test -f wave.txt" },
    ];
    r.script([scout(), clarify(), spec(), plan({ tasks: TWO_TASKS }), BLOCKED(), plan({ tasks: whole }), BLOCKED()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", returnTo: "implement:T1" });
    write(r.dir, SPEC_PATH, changedSpec());
    expect(await resumeRun({ ...r.opts({ gate: ["r"], pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:spec-approve", returnTo: "implement:T1" });
    expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
    expect(await approve(r), text(r)).toBe(3);
    expect(entries(r, TASKS_PATH).map((e) => e.desc)).toEqual(whole.map((t) => t.desc));
    expect(ids(r)).toEqual(["T1", "T2"]);
    expect(afterPlanApprove(r)[0]).toBe("implement:T1");
    expect(r.run().tasks[1]).toMatchObject({ id: "T2", attempts: 0, commit: null });
  });

  it("replan1 AC-14: IF the marker from is gate:plan-approve, THEN the approval goes to base-check", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", WORK);
    const rebuilt = TWO_TASKS.map((t) => ({ ...t, desc: `${t.desc ?? t.id}, rebuilt` }));
    r.script([scout(), clarify(), spec(), plan(), plan({ tasks: rebuilt }), BLOCKED()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
    write(r.dir, SPEC_PATH, specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line."));
    expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:plan-approve", replan: { from: "gate:plan-approve" } });
    expect(await approve(r), text(r)).toBe(3);
    expect(afterPlanApprove(r).slice(0, 2)).toEqual(["base-check", "implement:T1"]);
    expect(ids(r)).toEqual(["T1", "T2"]);
    expect(r.run().replan).toBeUndefined();
    expect(existsSync(join(r.dir, COPY_PATH))).toBe(false);
  });

  it("replan1 AC-14: IF the spec changes again before the approval and p is answered, THEN the marker keeps its from and before", async () => {
    const T5: PlanSubtask = { id: "T5", ac: ["AC-2", "AC-3", "AC-4"], desc: "say bye in one line, wave and bow", verify: "test -f bow.txt" };
    const r = await toReplanned({ after: [plan({ tasks: [T5] }), BLOCKED()] });
    const first = r.run().replan;
    if (first === undefined) throw new Error("no replan marker");
    write(r.dir, SPEC_PATH, `${read(r, SPEC_PATH)}- **AC-4:** WHEN the wave ends, THE SYSTEM SHALL bow.\n`);
    expect(await resumeRun({ ...r.opts({ gate: [`p and a bow after the wave`], pid: LIVE }) }), text(r)).toBe(3);
    const second = r.run();
    expect(second.next).toBe("gate:plan-approve");
    expect(second.replan).toMatchObject({ from: first.from, before: first.before });
    expect(await approve(r), text(r)).toBe(3);
    expect(ids(r)).toEqual(["T1", "T2", "T5"]);
    expect(afterPlanApprove(r)[0]).toBe("implement:T5");
  });

  it("replan1 AC-14: a removed criterion that a done sub-task covered stays in its ac, and its commit stays", async () => {
    // AC-1 (covered by the done T1) is removed, AC-2 changed, AC-3 added.
    const body = changedSpec().replace("- **AC-1:** WHEN the repo is set up, THE SYSTEM SHALL have a hello file.\n", "");
    const r = await toReplanned({ body, after: [BLOCKED()] });
    const t1 = r.run().tasks.find((t) => t.id === "T1");
    const sha = t1?.commit ?? "";
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await approve(r), text(r)).toBe(3);
    expect(entries(r, TASKS_PATH).find((e) => e.id === "T1")?.ac).toEqual(["AC-1"]);
    expect(r.run().tasks.find((t) => t.id === "T1")).toEqual(t1);
    expect(sh(r.dir, "merge-base", "--is-ancestor", sha, "HEAD")).toBe("");
    expect(afterPlanApprove(r)[0]).toBe("implement:T4");
  });
});
