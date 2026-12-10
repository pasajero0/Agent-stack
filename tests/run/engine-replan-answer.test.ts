/**
 * replan1: the answer `p <reason>` and plain `p` at gate:spec-approve after a change: the spec approval of `a`, one
 * `replan` record, the replan marker, the old plan copy, subtasks.json deleted, then plan with `returnTo` null; and its
 * refusals. Spec: docs/specs/replan1/SPEC.md, Contract "`p <reason>` and plain `p`", AC-2, AC-10.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import type { CycleRecord } from "../../src/run/core/types/types.js";
import { makeFakeExecutable, repo, sh, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, patchRun, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, TWO_TASKS } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line, as the human asked";
const COPY_PATH = ".claude/tmp/B1/tasks.before-replan.json";
const PLAIN = "Answer a and one line on why the spec changed; the driver writes the ## Changes entry and commits the spec.";
const NOTHING = "Nothing to rebuild: every sub-task is done or deferred and no criterion was added or changed. Answer a <reason>.";

/** The plan the plan role returns after `p`: the same ids, new descriptions, so it differs from the old subtasks.json. */
const REPLANNED = (): Json => plan({ tasks: TWO_TASKS.map((t) => ({ ...t, desc: `${t.desc ?? t.id}, rebuilt` })) });

/** A run-file task record; `over` sets what a test is about. */
const record = (id: string, over: Partial<CycleRecord> = {}): CycleRecord => ({
  id,
  taskBase: null,
  attempts: 0,
  blockingCount: null,
  lastFeedback: null,
  checks: [],
  notes: [],
  allowedChanges: [],
  pendingChanges: [],
  commit: null,
  ...over,
});

/** A run in spec flow branch with the spec approved, waiting at gate:plan-approve (exit 3); `after` follows the plan call. */
async function toPlanWaiting(after: Json[] = [REPLANNED()]): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan(), ...after]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:plan-approve");
  return r;
}

/** The spec with AC-2 reworded, plus `extra` at the end. */
const changedSpec = (extra = ""): string => specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + extra;

/** Edits the spec in the working tree, then resumes to gate:spec-approve (exit 3). */
async function editAndShow(r: Repo, body: string): Promise<void> {
  write(r.dir, SPEC_PATH, body);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:spec-approve");
  expect(r.run().returnTo).toBe("gate:plan-approve");
}

const read = (r: Repo, path: string): string => readFileSync(join(r.dir, path), "utf8");
const specDecisions = (r: Repo): string[] => r.run().gates.filter((g) => g.gate === "gate:spec-approve").map((g) => g.decision);

/** Today as YYYY-MM-DD, local time, as the driver writes it into the entry. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The step entry right after the last gate:spec-approve entry. */
function stepAfterSpecApprove(r: Repo): string | undefined {
  const steps = r.run().steps.map((s) => s.step);
  const i = steps.lastIndexOf("gate:spec-approve");
  return i < 0 ? undefined : steps[i + 1];
}

/** What an accepted `p` leaves: the record, the marker, the old plan copy, a new subtasks.json from the plan role, plan run. */
function expectReplanned(r: Repo, o: { approved: string | null; oldTasks: string; comment: string | null }): void {
  const run = r.run();
  expect(specDecisions(r)).toEqual(["approve", "replan"]);
  expect(run.gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "replan", comment: o.comment });
  expect(run.specApproved).toBe(sh(r.dir, "rev-parse", `HEAD:${SPEC_PATH}`));
  expect(run.specApproved).not.toBe(o.approved);
  expect(run.replan).toMatchObject({ from: "gate:plan-approve", before: o.approved, task: null });
  expect(read(r, COPY_PATH)).toBe(o.oldTasks);
  // subtasks.json was deleted at p: the plan role ran again and wrote the rebuilt plan.
  expect(read(r, TASKS_PATH)).toContain(", rebuilt");
  expect(stepAfterSpecApprove(r)).toBe("plan");
  expect(run.returnTo).toBeNull();
  expect(run.next).toBe("gate:plan-approve");
}

describe("replan1: p <reason> and plain p at gate:spec-approve after a change (AC-2)", () => {
  it("replan1 AC-2: p <reason> at a terminal commits the spec as a does, records replan, sets the marker, keeps the old plan copy and goes to plan", async () => {
    const r = await toPlanWaiting();
    const approved = r.run().specApproved;
    const oldTasks = read(r, TASKS_PATH);
    await editAndShow(r, changedSpec());
    expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`] }) }), text(r)).toBe(3);
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(`docs(b1): spec — ${REASON}`);
    expect(sh(r.dir, "show", "--name-only", "--format=", "HEAD")).toBe(SPEC_PATH);
    expect(read(r, SPEC_PATH)).toBe(`${changedSpec()}\n## Changes\n\n- ${today()} — ${REASON} (approved at gate:spec-approve, run ${r.run().id})\n`);
    expectReplanned(r, { approved, oldTasks, comment: REASON });
  });

  it("replan1 AC-2: p <reason> works with --resume --answer", async () => {
    const r = await toPlanWaiting();
    const approved = r.run().specApproved;
    const oldTasks = read(r, TASKS_PATH);
    await editAndShow(r, changedSpec());
    expect(await resumeRun({ ...r.opts(), answers: [`p ${REASON}`] }), text(r)).toBe(3);
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(`docs(b1): spec — ${REASON}`);
    expectReplanned(r, { approved, oldTasks, comment: REASON });
  });

  it("replan1 AC-2: plain p works after a human commit with a new ## Changes entry; the driver commits nothing", async () => {
    const r = await toPlanWaiting();
    const approved = r.run().specApproved;
    const oldTasks = read(r, TASKS_PATH);
    write(r.dir, SPEC_PATH, changedSpec("\n## Changes\n\n- 2026-12-04 — AC-2: bye in one line.\n"));
    git(r.dir, "add", SPEC_PATH);
    git(r.dir, "commit", "-q", "-m", "docs(b1): spec — bye in one line");
    const head = sh(r.dir, "rev-parse", "HEAD");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    expect(await resumeRun({ ...r.opts({ gate: ["p"] }) }), text(r)).toBe(3);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    expectReplanned(r, { approved, oldTasks, comment: null });
  });

  it("replan1 AC-2: a marker already there keeps its from and before, and an old plan copy already there is not overwritten", async () => {
    const r = await toPlanWaiting();
    const before = "0123456789abcdef0123456789abcdef01234567";
    const marker = { from: "implement:T1" as const, before, at: "2026-12-04T00:00:00.000Z", task: null, patch: null, finished: true };
    patchRun(r, { replan: marker });
    write(r.dir, COPY_PATH, "the first old plan copy\n");
    await editAndShow(r, changedSpec());
    expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.replan).toMatchObject({ from: "implement:T1", before });
    expect(read(r, COPY_PATH)).toBe("the first old plan copy\n");
    expect(stepAfterSpecApprove(r)).toBe("plan");
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "replan", comment: REASON });
  });
});

/** The state a refused p must leave unchanged. */
function snapshot(r: Repo): Json {
  const run = r.run();
  return {
    spec: read(r, SPEC_PATH),
    tasks: read(r, TASKS_PATH),
    head: sh(r.dir, "rev-parse", "HEAD"),
    gates: run.gates.length,
    specApproved: run.specApproved,
    next: run.next,
    replan: run.replan ?? null,
    copy: existsSync(join(r.dir, COPY_PATH)),
  };
}

describe("replan1: p that cannot be taken (AC-10)", () => {
  it("replan1 AC-10: a reason over 120 characters or with a control character is refused; nothing changes and the gate waits", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const before = snapshot(r);
    for (const answer of [`p ${"x".repeat(121)}`, "p bye\u0007 in one line"]) {
      r.out.length = 0;
      expect(await resumeRun({ ...r.opts(), answers: [answer] })).toBe(1);
      expect(text(r)).toContain("The reason must be one line of at most 120 characters.");
      expect(snapshot(r)).toEqual(before);
      expect(r.run().status).toBe("waiting");
    }
  });

  it("replan1 AC-10: plain p with no recorded change is refused with the text of plain a", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const before = snapshot(r);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["p"] })).toBe(1);
    expect(text(r)).toContain(PLAIN);
    expect(snapshot(r)).toEqual(before);
  });

  it("replan1 AC-10: with every sub-task done and no criterion added or changed, p is refused with Nothing to rebuild", async () => {
    const r = await toPlanWaiting();
    patchRun(r, { tasks: [record("T1", { commit: "abc1234" }), record("T2", { commit: "empty" })] });
    // Only whitespace in AC-2 changes: no criterion is added or changed.
    await editAndShow(r, specMd().replace("SHALL say bye too.", "SHALL   say bye  too. "));
    const before = snapshot(r);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: [`p ${REASON}`] })).toBe(1);
    expect(text(r)).toContain(NOTHING);
    expect(snapshot(r)).toEqual(before);
  });

  it("replan1 AC-10: p at the first approval is invalid", async () => {
    const r = repo({ extra: { specFlow: "branch" } });
    git(r.dir, "switch", "-q", "-c", WORK);
    r.script([scout(), clarify(), spec()]);
    expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
    const head = sh(r.dir, "rev-parse", "HEAD");
    for (const answer of ["p", `p ${REASON}`]) {
      r.out.length = 0;
      expect(await resumeRun({ ...r.opts(), answers: [answer] })).toBe(1);
      expect(text(r)).toContain("Answer approve (a), reject (r) <comment> or cancel (c).");
      const run = r.run();
      expect(run.next).toBe("gate:spec-approve");
      expect(run.specApproved).toBeNull();
      expect(run.replan).toBeUndefined();
      expect(specDecisions(r)).toEqual([]);
      expect(sh(r.dir, "rev-parse", "HEAD")).toBe(head);
    }
  });

  it("replan1 AC-10: a refused spec commit acts as defer1 AC-11 and sets no marker", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const before = snapshot(r);
    write(r.dir, ".git/hooks/pre-commit", "#!/bin/sh\necho 'the hook says no'\nexit 1\n");
    chmodSync(join(r.dir, ".git/hooks/pre-commit"), 0o755);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: [`p ${REASON}`] }) })).toBe(1);
    expect(text(r)).toContain("The spec commit was refused:\n");
    expect(text(r)).toContain("the hook says no");
    expect(sh(r.dir, "diff", "--cached", "--name-only")).toBe("");
    expect(snapshot(r)).toEqual(before);
    expect(r.run().status).toBe("waiting");
    expect(specDecisions(r)).toEqual(["approve"]);
  });

  it("replan1 AC-10: a reason with $(touch x) reaches git as argv: the subject holds it and no file x appears", async () => {
    const r = await toPlanWaiting();
    await editAndShow(r, changedSpec());
    const reason = "bye $(touch x) `touch y` in one line";
    expect(await resumeRun({ ...r.opts({ gate: [`p ${reason}`] }) }), text(r)).toBe(3);
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(`docs(b1): spec — ${reason}`);
    expect(existsSync(join(r.dir, "x"))).toBe(false);
    expect(existsSync(join(r.dir, "y"))).toBe(false);
    expect(r.run().gates.at(-1)).toMatchObject({ decision: "replan", comment: reason });
  });
});
