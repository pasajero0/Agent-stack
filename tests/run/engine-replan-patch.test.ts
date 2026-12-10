/**
 * replan1: steps 4 to 6 of `p` — the open sub-task's work saved once as the replan patch, the tree reset to its
 * base, its base set to null, the marker finished — and `--resume` after the driver died after step 2. Spec:
 * docs/specs/replan1/SPEC.md, Contract "`p <reason>` and plain `p`", AC-3, AC-13.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { CycleRecord } from "../../src/run/core/types/types.js";
import type { Next } from "../../src/run/core/types/types-steps.js";
import { impl, makeFakeExecutable, repo, sh, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, patchRun, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, twoTasksDone, TWO_TASKS } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line, as the human asked";
const STAGE_TMP = ".claude/tmp/B1";
const COPY_PATH = `${STAGE_TMP}/tasks.before-replan.json`;
const runDir = (r: Repo): string => `.claude/tmp/runs/${r.run().id}`;
const PATCH_PATH = (r: Repo): string => `${runDir(r)}/replan-1-T3.patch`;
/** A live driver (this process): verify finds the stage through the run in spec flow branch (v04 AC-89). */
const LIVE = process.pid;

/** T1 and T2 of TWO_TASKS, then T3, which the BLOCKED call leaves open. */
const THREE_TASKS = [...TWO_TASKS, { id: "T3", ac: ["AC-2"], desc: "make the bye wave", verify: "test -f wave.txt" }];
/** The work T3 leaves in the tree: a changed tracked file and an untracked one. */
const WORK_FILES = { "hello.txt": "hello, changed\n", "wave.txt": "wave\n" };

const read = (r: Repo, path: string): string => readFileSync(join(r.dir, path), "utf8");
const head = (r: Repo): string => sh(r.dir, "rev-parse", "HEAD");
/** `git status --porcelain` (index and tree), `.claude/tmp/` left out; trimmed. */
const status = (r: Repo): string => sh(r.dir, "status", "--porcelain", "--", ".", ":(exclude).claude/tmp");
const task = (r: Repo, id: string): CycleRecord => {
  const t = r.run().tasks.find((x) => x.id === id);
  if (!t) throw new Error(`no ${id}`);
  return t;
};
const replanPatches = (r: Repo, dir: string = runDir(r)): string[] => readdirSync(join(r.dir, dir)).filter((f) => /^replan-.*\.patch$/.test(f));

/** The spec with AC-2 reworded, plus `extra` at the end. */
const changedSpec = (extra = ""): string => specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + extra;

/** The step entry right after the last gate:spec-approve entry. */
function stepAfterSpecApprove(r: Repo): string | undefined {
  const steps = r.run().steps.map((s) => s.step);
  const i = steps.lastIndexOf("gate:spec-approve");
  return i < 0 ? undefined : steps[i + 1];
}

/**
 * Spec flow branch; T1 and T2 commit, T3 reports BLOCKED with `writes` in the tree. The human edits the spec while
 * gate:limit waits and retries: implement:T3 finds the change, and the run waits at gate:spec-approve (exit 3).
 * The script ends there, so the plan call after `p` has no response.
 */
async function toChangedAtT3(writes: Record<string, string>): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan({ tasks: THREE_TASKS }), ...twoTasksDone(), impl({ status: "BLOCKED", report: "the wave is unclear", writes })]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T3" });
  write(r.dir, SPEC_PATH, changedSpec());
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts({ gate: ["r"], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:spec-approve", returnTo: "implement:T3" });
  expect(task(r, "T3").taskBase).not.toBeNull();
  return r;
}

/** The commits of the done sub-tasks, as the branch and the run file hold them. */
function doneCommits(r: Repo): Json {
  return { list: sh(r.dir, "rev-list", "HEAD"), T1: task(r, "T1").commit, T2: task(r, "T2").commit };
}

/** What a finished `p` leaves for T3's work: a clean tree at the spec commit, T3 not done, the marker finished. */
function expectFinished(r: Repo, o: { base: string; done: Json; patch: string | null }): void {
  const run = r.run();
  expect(status(r)).toBe("");
  // HEAD is the spec commit on top of T3's old base; the done commits are below it, unchanged.
  expect(sh(r.dir, "rev-parse", "HEAD~1")).toBe(o.base);
  expect(sh(r.dir, "show", "--name-only", "--format=", "HEAD")).toBe(SPEC_PATH);
  expect({ list: sh(r.dir, "rev-list", "HEAD~1"), T1: task(r, "T1").commit, T2: task(r, "T2").commit }).toEqual(o.done);
  expect(task(r, "T3")).toMatchObject({ taskBase: null, commit: null });
  expect(run.replan).toMatchObject({ task: "T3", patch: o.patch, finished: true });
  expect(stepAfterSpecApprove(r)).toBe("plan");
  expect(run.returnTo).toBeNull();
}

/** `git apply` of the patch on the clean tree at T3's base gives the work back; the spec and .claude/tmp stay out. */
function expectPatchGivesWork(r: Repo, patch: string): void {
  const body = read(r, patch);
  expect(body).not.toContain(SPEC_PATH);
  expect(body).not.toContain(".claude/tmp");
  git(r.dir, "apply", patch);
  for (const [path, content] of Object.entries(WORK_FILES)) expect(read(r, path)).toBe(content);
}

describe("replan1: p saves the open sub-task's work as the replan patch (AC-3)", () => {
  it("replan1 AC-3: at implement of T3 with a changed and an untracked file, p cleans the tree; the patch gives the work back; T1 and T2 commits stay", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    const base = task(r, "T3").taskBase ?? "";
    expect(base).toBe(head(r));
    const done = doneCommits(r);
    expect(status(r)).not.toBe("");
    await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) });
    expect(r.run().gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "replan", comment: REASON });
    expectFinished(r, { base, done, patch: PATCH_PATH(r) });
    expect(read(r, "hello.txt")).toBe("hello\n");
    expect(existsSync(join(r.dir, "wave.txt"))).toBe(false);
    expect(replanPatches(r)).toEqual(["replan-1-T3.patch"]);
    expectPatchGivesWork(r, PATCH_PATH(r));
  });

  it("replan1 AC-3: an empty diff gives patch: null and no patch file", async () => {
    const r = await toChangedAtT3({});
    const base = task(r, "T3").taskBase ?? "";
    const done = doneCommits(r);
    await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) });
    expectFinished(r, { base, done, patch: null });
    expect(replanPatches(r)).toEqual([]);
  });
});

describe("replan2: the replan patch is in the run folder", () => {
  it("replan2 AC-1: p writes the patch in the run folder, git apply gives the work back, and the stage folder holds none", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) });
    expect(r.run().replan?.patch).toBe(PATCH_PATH(r));
    expect(existsSync(join(r.dir, PATCH_PATH(r)))).toBe(true);
    expect(replanPatches(r, STAGE_TMP)).toEqual([]);
    expectPatchGivesWork(r, PATCH_PATH(r));
  });

  it("replan2 AC-3: a patch with the same n and task at the old name or in another run's folder stays as it is", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    const others = {
      [`${STAGE_TMP}/replan-1-T3.patch`]: "the patch of an earlier run, old name\n",
      ".claude/tmp/runs/r-20000101-000000/replan-1-T3.patch": "the patch of another run\n",
    };
    for (const [path, content] of Object.entries(others)) write(r.dir, path, content);
    await resumeRun({ ...r.opts({ gate: [`p ${REASON}`], pid: LIVE }) });
    expect(r.run().replan?.patch).toBe(PATCH_PATH(r));
    expectPatchGivesWork(r, PATCH_PATH(r));
    for (const [path, content] of Object.entries(others)) expect(read(r, path)).toBe(content);
  });
});

/**
 * The run as a driver that died right after the run-file write of step 2 of `p` leaves it: the spec committed with
 * its `## Changes` entry, the `replan` record, `specApproved` the new blob, T3's base the spec commit, the marker with
 * `finished: false`. Steps 3 to 6 did not run: subtasks.json is there and T3's work is in the tree.
 */
function diedAfterStep2(r: Repo, over: { returnTo?: Next } = {}):{ base: string; done: Json; approved: string } {
  const run = r.run();
  const approved = run.specApproved ?? "";
  const base = task(r, "T3").taskBase ?? "";
  const done = doneCommits(r);
  write(r.dir, SPEC_PATH, changedSpec(`\n## Changes\n\n- 2026-12-04 — ${REASON} (approved at gate:spec-approve, run ${run.id})\n`));
  git(r.dir, "add", SPEC_PATH);
  git(r.dir, "commit", "-q", "-m", `docs(b1): spec — ${REASON}`);
  const at = new Date().toISOString();
  const record = run.gates.find((g) => g.gate === "gate:spec-approve");
  if (!record) throw new Error("no gate:spec-approve record");
  patchRun(r, {
    specApproved: sh(r.dir, "rev-parse", `HEAD:${SPEC_PATH}`),
    gates: [...run.gates, { ...record, at, decision: "replan", comment: REASON }],
    replan: { from: "implement:T3", before: approved, at, task: "T3", patch: null, finished: false },
    tasks: run.tasks.map((t) => (t.id === "T3" ? { ...t, taskBase: head(r) } : t)),
    ...(over.returnTo !== undefined ? { returnTo: over.returnTo } : {}),
  });
  return { base, done, approved };
}

describe("replan1: --resume after the driver died during p (AC-13)", () => {
  it("replan1 AC-13: the driver dies after step 2 with a changed and an untracked file; --resume writes the patch, cleans the tree and reaches plan", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    const oldTasks = read(r, TASKS_PATH);
    const { base, done } = diedAfterStep2(r);
    r.out.length = 0;
    await resumeRun({ ...r.opts({ pid: LIVE }) });
    expectFinished(r, { base, done, patch: PATCH_PATH(r) });
    // No answer was asked: the one replan record is the one of step 2.
    expect(r.run().gates.filter((g) => g.decision === "replan")).toHaveLength(1);
    expect(read(r, COPY_PATH)).toBe(oldTasks);
    expectPatchGivesWork(r, PATCH_PATH(r));
  });

  it("replan1 AC-13: --resume keeps a replan patch and an old plan copy that are already there", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    diedAfterStep2(r);
    write(r.dir, PATCH_PATH(r), "the first patch\n");
    write(r.dir, COPY_PATH, "the first old plan copy\n");
    await resumeRun({ ...r.opts({ pid: LIVE }) });
    expect(read(r, PATCH_PATH(r))).toBe("the first patch\n");
    expect(read(r, COPY_PATH)).toBe("the first old plan copy\n");
    expect(r.run().replan).toMatchObject({ patch: PATCH_PATH(r), finished: true });
    expect(status(r)).toBe("");
    expect(stepAfterSpecApprove(r)).toBe("plan");
  });

  it("replan2 AC-5: --resume with finished: false keeps this run's own patch in the run folder, not an old-name one", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    diedAfterStep2(r);
    const old = `${STAGE_TMP}/replan-1-T3.patch`;
    write(r.dir, PATCH_PATH(r), "this run's patch\n");
    write(r.dir, old, "an old-name patch\n");
    await resumeRun({ ...r.opts({ pid: LIVE }) });
    expect(r.run().replan).toMatchObject({ patch: PATCH_PATH(r), finished: true });
    expect(read(r, PATCH_PATH(r))).toBe("this run's patch\n");
    expect(read(r, old)).toBe("an old-name patch\n");
  });

  it("replan1 AC-13: the resume clean check uses the kind of the marker's from, so T3's work in the tree does not stop the resume", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    // A second p: this change was found at gate:plan-approve, but the marker keeps the from of the first p.
    const { base, done } = diedAfterStep2(r, { returnTo: "gate:plan-approve" });
    r.out.length = 0;
    await resumeRun({ ...r.opts({ pid: LIVE }) });
    expect(text(r)).not.toContain("The tree is not clean");
    expectFinished(r, { base, done, patch: PATCH_PATH(r) });
    expectPatchGivesWork(r, PATCH_PATH(r));
  });

  it("replan1 AC-13: the driver dies before the write of step 2: --resume shows the same card, and plain p works", async () => {
    const r = await toChangedAtT3(WORK_FILES);
    const run = r.run();
    const base = task(r, "T3").taskBase ?? "";
    const done = doneCommits(r);
    // Step 1 committed the spec with its ## Changes entry; the run file is as it was at the card.
    write(r.dir, SPEC_PATH, changedSpec(`\n## Changes\n\n- 2026-12-04 — ${REASON} (approved at gate:spec-approve, run ${run.id})\n`));
    git(r.dir, "add", SPEC_PATH);
    git(r.dir, "commit", "-q", "-m", `docs(b1): spec — ${REASON}`);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:spec-approve", returnTo: "implement:T3" });
    expect(r.run().card?.gate).toBe("spec-approve");
    expect(r.run().replan).toBeUndefined();
    await resumeRun({ ...r.opts({ gate: ["p"], pid: LIVE }) });
    expect(r.run().gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "replan", comment: null });
    expectFinished(r, { base, done, patch: PATCH_PATH(r) });
    expectPatchGivesWork(r, PATCH_PATH(r));
  });

  it("replan1 AC-13: while the marker's finished is true, a spec put back while gate:spec-approve waits gives reapproved", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", WORK);
    r.script([scout(), clarify(), spec(), plan()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    const marker = { from: "implement:T1" as const, before: r.run().specApproved ?? "", at: "2026-12-04T00:00:00.000Z", task: null, patch: null, finished: true };
    patchRun(r, { replan: marker });
    write(r.dir, SPEC_PATH, changedSpec());
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:spec-approve", returnTo: "gate:plan-approve" });
    const records = r.run().gates.length;
    write(r.dir, SPEC_PATH, specMd());
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:plan-approve");
    expect(run.returnTo).toBeNull();
    expect(stepAfterSpecApprove(r)).toBe("gate:plan-approve");
    expect(run.gates).toHaveLength(records);
    expect(run.replan).toEqual(marker);
  });
});
