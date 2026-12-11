/**
 * defer1: `r` at gate:spec-approve after a change restores the approved spec, and the spec file is never task work.
 * After `a` or `r` the open task's base is HEAD; a task commit after `v` or `e` leaves the spec file out; every plan
 * read checks against the approved spec, not the working tree. Spec: docs/specs/defer1/SPEC.md, Contract "Spec
 * change", "The spec file is never task work", "The plan is checked against the approved spec"; AC-4, AC-5, AC-11,
 * AC-14.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { impl, makeFakeExecutable, repo, review, sh, text, type Json, type Repo } from "./engine-fixture.js";
import { clarify, plan, scout, spec, SPEC_PATH, specMd, TASK_DESC, TASKS_PATH, toPlanApprove, TWO_TASKS } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

const WORK = "release/1.0";
const REASON = "bye in one line, as the human asked";
const RESTORE = "docs(b1): restore the approved spec";
const UNCOVERED = "The changed spec cannot be approved with this plan: no task covers AC-3 of the spec. Remove the criterion, answer p <reason> to rebuild the sub-tasks not done, or cancel.";
/** A live driver (this process): verify finds the stage through the run in spec flow branch (v04 AC-89). */
const LIVE = process.pid;

const read = (r: Repo, path: string): string => readFileSync(join(r.dir, path), "utf8");
const head = (r: Repo): string => sh(r.dir, "rev-parse", "HEAD");
const headSpec = (r: Repo): string => sh(r.dir, "rev-parse", `HEAD:${SPEC_PATH}`);
const files = (r: Repo, commit: string): string => sh(r.dir, "show", "--name-only", "--format=", commit);
/** `git status --porcelain` (index and tree), `.claude/tmp/` left out; trimmed. */
const status = (r: Repo): string => sh(r.dir, "status", "--porcelain", "--", ".", ":(exclude).claude/tmp");
const task = (r: Repo, id: string) => {
  const t = r.run().tasks.find((x) => x.id === id);
  if (!t) throw new Error(`no ${id}`);
  return t;
};

/** The spec with AC-2 reworded, plus `extra` at the end. */
const changedSpec = (extra = ""): string => specMd().replace("SHALL say bye too.", "SHALL say bye too, in one line.") + extra;

/** A run in spec flow branch, started on WORK; it waits at gate:spec-approve (the first approval). */
async function toFirstApproval(after: Json[]): Promise<Repo> {
  const r = repo({ extra: { specFlow: "branch" } });
  git(r.dir, "switch", "-q", "-c", WORK);
  r.script([scout(), clarify(), spec(), plan(), ...after]);
  expect(await startRun({ ...r.opts({ gate: ["", "", ""] }), mode: "story", description: TASK_DESC }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:spec-approve");
  return r;
}

/** The spec approved; the run waits at gate:plan-approve (exit 3). */
async function toPlanWaiting(): Promise<Repo> {
  const r = await toFirstApproval([]);
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:plan-approve");
  return r;
}

/** Resumes with no answer: the run finds the changed spec and waits at gate:spec-approve (exit 3). */
async function toChangedGate(r: Repo, returnTo: string, pid?: number): Promise<void> {
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts(pid === undefined ? {} : { pid }) }), text(r)).toBe(3);
  expect(r.run().next).toBe("gate:spec-approve");
  expect(r.run().returnTo).toBe(returnTo);
}

/** Spec flow branch; T1 reports BLOCKED with hello.txt in the tree, so the run waits at gate:limit (blocked). */
async function toBlockedT1(after: Json[] = []): Promise<Repo> {
  const r = await toFirstApproval([impl({ status: "BLOCKED", report: "the key is missing", writes: { "hello.txt": "hello\n" } }), ...after]);
  expect(await resumeRun({ ...r.opts({ gate: ["a", "a"], pid: LIVE }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T1" });
  r.out.length = 0;
  return r;
}

describe("defer1: r restores the approved spec (AC-5)", () => {
  it("defer1 AC-5: r with an uncommitted change writes the approved blob back, records restore with its text and commits nothing", async () => {
    const r = await toPlanWaiting();
    const approved = r.run().specApproved;
    const before = head(r);
    write(r.dir, SPEC_PATH, changedSpec());
    // Staged too: the restore puts the index entry back as well.
    git(r.dir, "add", SPEC_PATH);
    await toChangedGate(r, "gate:plan-approve");
    expect(await resumeRun({ ...r.opts({ gate: ["r the old text was right"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:plan-approve");
    expect(run.returnTo).toBeNull();
    expect(run.specApproved).toBe(approved);
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "restore", comment: "the old text was right" });
    expect(read(r, SPEC_PATH)).toBe(specMd());
    expect(head(r)).toBe(before);
    expect(sh(r.dir, "status", "--porcelain", "--", SPEC_PATH)).toBe("");
    // The next check finds the spec unchanged: the run stays at gate:plan-approve.
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("defer1 AC-5: r after a human commit writes the approved blob back and commits only the spec as docs(<stage>): restore the approved spec", async () => {
    const r = await toPlanWaiting();
    const approved = r.run().specApproved;
    write(r.dir, SPEC_PATH, changedSpec("\n## Changes\n\n- 2026-11-23 — AC-2: bye in one line.\n"));
    git(r.dir, "add", SPEC_PATH);
    git(r.dir, "commit", "-q", "-m", "docs(b1): spec — read twice");
    const human = head(r);
    await toChangedGate(r, "gate:plan-approve");
    // --resume --answer r: no text after r, so no comment (AC-7).
    expect(await resumeRun({ ...r.opts(), answers: ["r"] }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:plan-approve");
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(RESTORE);
    expect(sh(r.dir, "rev-parse", "HEAD~1")).toBe(human);
    expect(files(r, "HEAD")).toBe(SPEC_PATH);
    expect(headSpec(r)).toBe(approved);
    expect(run.specApproved).toBe(approved);
    expect(read(r, SPEC_PATH)).toBe(specMd());
    expect(status(r)).toBe("");
    expect(run.gates.at(-1)).toMatchObject({ gate: "gate:spec-approve", decision: "restore", comment: null });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
  });

  it("defer1 AC-11: a refused restore commit removes the record, puts the spec back as before, keeps waiting and exits 1", async () => {
    const r = await toPlanWaiting();
    const approved = r.run().specApproved;
    const body = changedSpec("\n## Changes\n\n- 2026-11-23 — AC-2: bye in one line.\n");
    write(r.dir, SPEC_PATH, body);
    git(r.dir, "add", SPEC_PATH);
    git(r.dir, "commit", "-q", "-m", "docs(b1): spec — read twice");
    const human = head(r);
    await toChangedGate(r, "gate:plan-approve");
    const hook = join(r.dir, ".git/hooks/pre-commit");
    write(r.dir, ".git/hooks/pre-commit", "#!/bin/sh\necho 'the hook says no'\nexit 1\n");
    chmodSync(hook, 0o755);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) })).toBe(1);
    const t = text(r);
    expect(t).toContain("The spec commit was refused:\n");
    expect(t).toContain("the hook says no");
    expect(t).toContain(`Fix the cause, then agent-stack run --resume ${r.run().id}.`);
    expect(read(r, SPEC_PATH)).toBe(body);
    expect(head(r)).toBe(human);
    expect(status(r)).toBe("");
    const run = r.run();
    expect(run.next).toBe("gate:spec-approve");
    expect(run.status).toBe("waiting");
    expect(run.specApproved).toBe(approved);
    expect(run.gates.filter((g) => g.gate === "gate:spec-approve").map((g) => g.decision)).toEqual(["approve"]);
    // The cause fixed, the same answer goes through.
    rmSync(hook);
    expect(await resumeRun({ ...r.opts({ gate: ["r"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:plan-approve");
    expect(sh(r.dir, "log", "-1", "--format=%s")).toBe(RESTORE);
  });
});

describe("defer1: the open task after a spec change (AC-4)", () => {
  it("defer1 AC-4: the stop1 case: the spec changes at implement of attempt 2; after a <reason> the open task's base is the spec commit and implement does not undo it", async () => {
    // Attempt 1 writes nothing, so T1's verify is red; attempt 2's call has no response and the run stops at
    // implement:T1. A dead driver's pid, so the next --resume may take the run over.
    const first = [impl({ writes: {} })];
    const r = await toFirstApproval(first);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "a"] }) })).toBe(1);
    expect(r.run().next).toBe("implement:T1");
    expect(task(r, "T1").attempts).toBe(2);
    const base = task(r, "T1").taskBase;
    expect(base).toBe(head(r));
    // The human edits the spec before attempt 2 runs again; the calls so far stay where they are in the script.
    write(r.dir, SPEC_PATH, changedSpec());
    const calls = r.logged().length;
    const done = [
      impl({ model: "opus", writes: { "hello.txt": "hello\n" }, subject: "Add the hello file" }),
      review(),
      impl({ writes: { "bye.txt": "bye\n" }, subject: "Add the bye file" }),
      review(),
    ];
    r.script([scout(), clarify(), spec(), plan(), ...first, ...Array.from({ length: calls - 5 }, () => ({})), ...done]);
    await toChangedGate(r, "implement:T1", LIVE);
    expect(await resumeRun({ ...r.opts({ gate: [`a ${REASON}`], pid: LIVE }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    const specCommit = sh(r.dir, "log", "--format=%H %s", `${base ?? ""}..HEAD`)
      .split("\n")
      .find((l) => l.endsWith(`docs(b1): spec — ${REASON}`))
      ?.split(" ")[0];
    expect(specCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(sh(r.dir, "rev-parse", `${specCommit ?? ""}~1`)).toBe(base);
    expect(task(r, "T1").taskBase).toBe(specCommit);
    const t1 = task(r, "T1").commit ?? "";
    expect(t1).toMatch(/^[0-9a-f]{40}$/);
    expect(sh(r.dir, "rev-parse", `${t1}~1`)).toBe(specCommit);
    expect(files(r, t1)).toBe("hello.txt");
    expect(git(r.dir, "merge-base", "--is-ancestor", specCommit ?? "", "HEAD")).toBe("");
    expect(run.specApproved).toBe(headSpec(r));
    expect(run.tasks.find((t) => t.id === "T1")?.notes.join("\n") ?? "").not.toContain("soft-reset");
  });
});

describe("defer1: the plan is checked against the approved spec (AC-11)", () => {
  it("defer1 AC-11: a criterion no task covers, added while gate:limit waits, does not block --resume; the refusal comes at gate:spec-approve", async () => {
    const r = await toBlockedT1();
    const body = changedSpec("- **AC-3:** WHEN the greeting ends, THE SYSTEM SHALL wave.\n");
    write(r.dir, SPEC_PATH, body);
    const tasks = read(r, TASKS_PATH);
    // --resume reaches gate:limit and shows its card; the plan is read against the approved spec.
    expect(await resumeRun({ ...r.opts({ pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:limit");
    expect(r.run().card?.facts.join("\n")).toContain("T1 verify: test -f hello.txt");
    // A retry goes to implement:T1, which finds the changed spec.
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ gate: ["r"], pid: LIVE }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:spec-approve");
    expect(r.run().returnTo).toBe("implement:T1");
    const before = head(r);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts({ pid: LIVE }), answers: [`a ${REASON}`] })).toBe(1);
    expect(text(r)).toContain(UNCOVERED);
    expect(read(r, SPEC_PATH)).toBe(body);
    expect(read(r, TASKS_PATH)).toBe(tasks);
    expect(head(r)).toBe(before);
    expect(r.run().next).toBe("gate:spec-approve");
  });
});

describe("defer1: the spec file is never in a task commit (AC-14)", () => {
  it("defer1 AC-14: v after a spec edit commits the task without SPEC.md; the next implement shows the spec for approval", async () => {
    const r = await toBlockedT1([review()]);
    write(r.dir, SPEC_PATH, changedSpec());
    expect(await resumeRun({ ...r.opts({ gate: ["v"], pid: LIVE }) }), text(r)).toBe(3);
    const run = r.run();
    const t1 = task(r, "T1").commit ?? "";
    expect(t1).toMatch(/^[0-9a-f]{40}$/);
    expect(files(r, t1)).toBe("hello.txt");
    expect(read(r, SPEC_PATH)).toBe(changedSpec());
    expect(status(r)).toBe(`M ${SPEC_PATH}`);
    expect(run.next).toBe("gate:spec-approve");
    expect(run.returnTo).toBe("implement:T2");
  });

  it("defer1 AC-14: e after a spec edit commits the task without SPEC.md", async () => {
    const r = repo();
    const tasks = [{ ...TWO_TASKS[0]!, verify: "test -f nothere.txt" }, TWO_TASKS[1]!];
    await toPlanApprove(r, [
      plan({ tasks }),
      impl({ status: "BLOCKED", report: "the verify cannot pass", writes: { "hello.txt": "hello\n" } }),
      review(),
      impl({ writes: { "bye.txt": "bye\n" }, subject: "Add the bye file" }),
      review(),
    ]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T1" });
    const body = `${read(r, SPEC_PATH)}\nA human note.\n`;
    write(r.dir, SPEC_PATH, body);
    expect(await resumeRun({ ...r.opts({ gate: ["e test -f hello.txt"] }) }), text(r)).toBe(3);
    expect(r.run().next).toBe("gate:accept");
    for (const id of ["T1", "T2"]) {
      const c = task(r, id).commit ?? "";
      expect(c).toMatch(/^[0-9a-f]{40}$/);
      expect(files(r, c)).not.toContain("SPEC.md");
    }
    expect(files(r, task(r, "T1").commit ?? "")).toBe("hello.txt");
    expect(read(r, SPEC_PATH)).toBe(body);
  });
});
