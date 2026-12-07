import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/engine/index.js";
import { DESC, impl, makeFakeExecutable, repo, review, sh, text, type Json, type Repo } from "./engine-fixture.js";
import { patchRun, plan, prompter, SPEC_PATH, toPlanApprove, twoTasksDone } from "./engine-story-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

/** T1's work when it stops: a new untracked file and a change to a tracked one. */
const T1_WORK = { "hello.txt": "hello\n", "README.md": "# demo\nT1 was here\n" };
const T2_DONE = (): Json[] => [impl({ writes: { "bye.txt": "bye\n" }, subject: "Add the bye file" }), review()];
const REFUSED = "The gate keeps waiting; nothing was applied.";
const NO_REASON = "Answer d and the reason for deferring the task.";
const BAD_REASON = "The reason must be one line of at most 200 characters.";
const OLD_INVALID = "Answer r (retry, text may follow), v (fixed by hand) or c (cancel).";

const patchRel = (r: Repo, task = "T1"): string => `.claude/tmp/runs/${r.run().id}/deferred-${task}.patch`;
const t1 = (r: Repo) => {
  const t = r.run().tasks.find((x) => x.id === "T1");
  if (!t) throw new Error("no T1");
  return t;
};
const base = (r: Repo): string => {
  const b = t1(r).taskBase;
  if (b === null) throw new Error("T1 has no base");
  return b;
};

/** A story run whose plan task T1 reports BLOCKED with its work in the tree: it waits at gate:limit (blocked). */
async function toBlockedT1(r: Repo, after: Json[] = T2_DONE(), work: Record<string, string> = T1_WORK): Promise<void> {
  await toPlanApprove(r, [plan(), impl({ status: "BLOCKED", report: "the key is missing", writes: work }), ...after]);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
  expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T1" });
  r.out.length = 0;
}

/** The patch gives T1's work back on T1's base, and no commit on any ref holds it. */
function expectPatchHoldsT1(r: Repo): void {
  const b = base(r);
  const patch = join(r.dir, patchRel(r));
  expect(existsSync(patch)).toBe(true);
  expect(sh(r.dir, "log", "--all", "--format=%H", "--", "hello.txt")).toBe("");
  expect(sh(r.dir, "log", "--all", "--format=%H", "-G", "T1 was here")).toBe("");
  git(r.dir, "checkout", "-q", "--detach", b);
  git(r.dir, "apply", patch);
  expect(readFileSync(join(r.dir, "hello.txt"), "utf8")).toBe("hello\n");
  expect(readFileSync(join(r.dir, "README.md"), "utf8")).toBe("# demo\nT1 was here\n");
}

/** After the defer: T1 is deferred, T2 committed on T1's base, the run waits at gate:accept. */
function expectDeferredThenT2(r: Repo, reason: string): void {
  const run = r.run();
  expect(run.next).toBe("gate:accept");
  expect(t1(r).deferred).toMatchObject({ reason, limitReason: "blocked", patch: patchRel(r) });
  const t2 = run.tasks.find((x) => x.id === "T2");
  expect(t2?.commit).toMatch(/^[0-9a-f]{40}$/);
  expect(sh(r.dir, "rev-parse", `${t2?.commit ?? ""}~1`)).toBe(base(r));
  expect(existsSync(join(r.dir, "hello.txt"))).toBe(false);
  expect(readFileSync(join(r.dir, "README.md"), "utf8")).toBe("# demo\n");
  expect(run.gates.filter((g) => g.decision === "defer")).toHaveLength(1);
}

describe("defer1: d <reason> at gate:limit", () => {
  it("defer1 AC-1: defer T1 of a two-task plan; T2 commits; the patch applies on T1's base; no commit holds T1's work", async () => {
    const r = repo();
    await toBlockedT1(r);
    expect(await resumeRun({ ...r.opts({ gate: ["d the API key is not there yet"] }) }), text(r)).toBe(3);
    expectDeferredThenT2(r, "the API key is not there yet");
    expect(r.run().gates.at(-1)).toMatchObject({ gate: "gate:limit", decision: "defer", comment: "the API key is not there yet", reason: "blocked" });
    expectPatchHoldsT1(r);
  });

  it("Q1: defer works when .gitignore ignores the whole .claude/ folder", async () => {
    const r = repo();
    write(r.dir, ".gitignore", ".claude/\n");
    git(r.dir, "add", ".gitignore");
    git(r.dir, "commit", "-q", "-m", "chore: ignore .claude");
    await toBlockedT1(r);
    expect(await resumeRun({ ...r.opts({ gate: ["d the API key is not there yet"] }) }), text(r)).toBe(3);
    expectDeferredThenT2(r, "the API key is not there yet");
    expectPatchHoldsT1(r);
  });

  it("defer1 AC-1: deferring the last plan task goes to gate:accept", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), impl({ writes: { "hello.txt": "hello\n" }, subject: "Add the hello file" }), review(), impl({ status: "BLOCKED", report: "stuck", writes: { "bye.txt": "half\n" } })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:T2" });
    expect(await resumeRun({ ...r.opts({ gate: ["d later"] }) }), text(r)).toBe(3);
    const run = r.run();
    expect(run.next).toBe("gate:accept");
    expect(run.tasks.find((t) => t.id === "T2")?.deferred).toMatchObject({ reason: "later", patch: patchRel(r, "T2") });
    expect(existsSync(join(r.dir, "bye.txt"))).toBe(false);
    expect(existsSync(join(r.dir, "hello.txt"))).toBe(true);
  });

  it("defer1 AC-7: --resume --answer 'd <reason>' works and is recorded in run.gates with its text; the reason never reaches a shell", async () => {
    const r = repo();
    await toBlockedT1(r);
    const reason = `$(touch pwned) ${"x".repeat(185)}`;
    expect(reason.length).toBe(200);
    expect(await resumeRun({ ...r.opts(), answers: [`d   ${reason}  `] }), text(r)).toBe(3);
    expectDeferredThenT2(r, reason);
    expect(r.run().gates.find((g) => g.decision === "defer")).toMatchObject({ gate: "gate:limit", comment: reason, reason: "blocked" });
    expect(existsSync(join(r.dir, "pwned"))).toBe(false);
    expectPatchHoldsT1(r);
  });
});

/** What a refused d must leave as it was: the run file, HEAD, T1's work, and no patch. */
interface Before {
  gates: unknown;
  tasks: unknown;
  head: string;
  status: string;
}
const snapshot = (r: Repo): Before => ({ gates: r.run().gates, tasks: r.run().tasks, head: sh(r.dir, "rev-parse", "HEAD"), status: sh(r.dir, "status", "--porcelain", "--untracked-files=all") });

function expectNothingApplied(r: Repo, before: Before): void {
  const run = r.run();
  expect(run.next).toBe("gate:limit");
  expect(run.gates).toEqual(before.gates);
  expect(run.tasks).toEqual(before.tasks);
  expect(sh(r.dir, "rev-parse", "HEAD")).toBe(before.head);
  expect(sh(r.dir, "status", "--porcelain", "--untracked-files=all")).toBe(before.status);
  expect(existsSync(join(r.dir, patchRel(r)))).toBe(false);
}

/** `answer` is refused with `why`: at a terminal the gate asks again (exit 3), under --answer it exits 1. */
async function expectDeferRefused(r: Repo, answer: string, why: string): Promise<void> {
  const before = snapshot(r);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts({ gate: [answer] }) }), text(r)).toBe(3);
  expect(text(r)).toContain(why);
  expectNothingApplied(r, before);
  r.out.length = 0;
  expect(await resumeRun({ ...r.opts(), answers: [answer] }), text(r)).toBe(1);
  expect(text(r)).toContain(`${why} ${REFUSED}`);
  expectNothingApplied(r, before);
}

describe("defer1: refused d answers", () => {
  it("defer1 AC-8: d with no reason is refused; nothing is written or reset", async () => {
    const r = repo();
    await toBlockedT1(r);
    await expectDeferRefused(r, "d", NO_REASON);
    await expectDeferRefused(r, "d    ", NO_REASON);
  });

  it("defer1 AC-8: a reason over 200 characters or with a control character is refused", async () => {
    const r = repo();
    await toBlockedT1(r);
    await expectDeferRefused(r, `d ${"x".repeat(201)}`, BAD_REASON);
    await expectDeferRefused(r, "d bad\u0007reason", BAD_REASON);
    await expectDeferRefused(r, "d one\ttwo", BAD_REASON);
  });

  it("defer1 AC-8: if HEAD is not above the task base, d is refused with the Contract's text and nothing is reset", async () => {
    const r = repo();
    await toBlockedT1(r);
    const b = base(r);
    git(r.dir, "reset", "-q", "--soft", "HEAD~1");
    await expectDeferRefused(r, "d too hard", `HEAD is not above T1's base ${b.slice(0, 7)}; move the branch back, then answer again.`);
    expect(readFileSync(join(r.dir, "hello.txt"), "utf8")).toBe("hello\n");
  });

  it("defer1 AC-8: d for another reason (test-conflict) is refused with that gate's text", async () => {
    const r = repo();
    const conflict = { test: "tests/hello.test.ts:has hello", criterion: "AC-1", reason: "the test wants bye" };
    await toPlanApprove(r, [plan(), impl({ status: "TEST_CONFLICT", conflict, writes: T1_WORK })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "test-conflict" });
    await expectDeferRefused(r, "d too hard", "Answer r and your answer, or c (cancel).");
  });

  it("defer1 AC-8: d for a fix task F<k> is refused with today's text", async () => {
    const r = repo();
    await toPlanApprove(r, [plan(), ...twoTasksDone(), impl({ model: "sonnet", status: "BLOCKED", report: "stuck" })]);
    expect(await resumeRun({ ...r.opts({ gate: ["a", "r", "greet the world"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", limitReason: "blocked", returnTo: "implement:fix-1" });
    const before = r.run();
    expect(await resumeRun({ ...r.opts(), answers: ["d too hard"] })).toBe(1);
    expect(text(r)).toContain(`${OLD_INVALID} ${REFUSED}`);
    expect(r.run().gates).toEqual(before.gates);
    expect(r.run().tasks).toEqual(before.tasks);
  });

  it("defer1 AC-8: d for Q1 in a task run is refused with today's text", async () => {
    const r = repo({ test: "test ! -f bad.txt" });
    r.script([impl({ writes: { "bad.txt": "x\n" } }), impl({ writes: { "bad.txt": "y\n" }, model: "opus" })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC }), text(r)).toBe(3);
    const before = r.run();
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts(), answers: ["d too hard"] })).toBe(1);
    expect(text(r)).toContain(`${OLD_INVALID} ${REFUSED}`);
    expect(r.run().gates).toEqual(before.gates);
    expect(r.run().tasks).toEqual(before.tasks);
    expect(readFileSync(join(r.dir, "bad.txt"), "utf8")).toBe("y\n");
  });
});

describe("defer1: a kill or a failure between the defer steps", () => {
  it("defer1 AC-13: a kill after the run-file write (step 1): --resume saves the patch and resets without asking", async () => {
    const r = repo();
    await toBlockedT1(r);
    const run = r.run();
    const at = new Date().toISOString();
    const record = { gate: "gate:limit", at, decision: "defer", comment: "later", reason: "blocked" as const };
    const deferred = { reason: "later", limitReason: "blocked" as const, at, patch: patchRel(r) };
    patchRun(r, { status: "running", gates: [...run.gates, record], tasks: run.tasks.map((t) => (t.id === "T1" ? { ...t, deferred } : t)) });
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expectDeferredThenT2(r, "later");
    expectPatchHoldsT1(r);
  });

  it("defer1 AC-14: a failed reset exits 1 with the deferral recorded and the patch written; --resume finishes it (a kill after step 2)", async () => {
    const r = repo();
    await toBlockedT1(r);
    const lock = join(r.dir, ".git", "index.lock");
    const p = prompter(["d later"], () => writeFileSync(lock, ""));
    expect(await resumeRun({ ...r.opts(), prompter: p }), text(r)).toBe(1);
    expect(text(r)).toContain("run --resume");
    expect(r.run().next).toBe("gate:limit");
    expect(t1(r).deferred).toMatchObject({ reason: "later", patch: patchRel(r) });
    expect(r.run().gates.at(-1)).toMatchObject({ decision: "defer", comment: "later" });
    expect(existsSync(join(r.dir, "hello.txt"))).toBe(true);
    const saved = readFileSync(join(r.dir, patchRel(r)), "utf8");
    expect(saved).toContain("hello.txt");
    rmSync(lock);
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expectDeferredThenT2(r, "later");
    expect(readFileSync(join(r.dir, patchRel(r)), "utf8")).toBe(saved);
    expectPatchHoldsT1(r);
  });

  it("defer1 AC-14: a failed patch write under --answer exits 1 with the deferral recorded and nothing reset; --resume finishes it", async () => {
    const r = repo();
    await toBlockedT1(r);
    // A folder where the patch's temp file goes: the write fails.
    const blocker = join(r.dir, `${patchRel(r)}.tmp`);
    mkdirSync(join(blocker, "x"), { recursive: true });
    expect(await resumeRun({ ...r.opts(), answers: ["d later"] }), text(r)).toBe(1);
    expect(text(r)).toContain("run --resume");
    expect(t1(r).deferred).toMatchObject({ reason: "later", patch: patchRel(r) });
    expect(r.run().gates.at(-1)).toMatchObject({ decision: "defer", comment: "later" });
    expect(existsSync(join(r.dir, patchRel(r)))).toBe(false);
    expect(readFileSync(join(r.dir, "README.md"), "utf8")).toBe("# demo\nT1 was here\n");
    expect(existsSync(join(r.dir, "hello.txt"))).toBe(true);
    rmSync(blocker, { recursive: true, force: true });
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expectDeferredThenT2(r, "later");
    expectPatchHoldsT1(r);
  });

  it("defer1 AC-13: a kill after the reset (step 3): --resume keeps the patch and goes on", async () => {
    const r = repo();
    await toBlockedT1(r);
    const lock = join(r.dir, ".git", "index.lock");
    const p = prompter(["d later"], () => writeFileSync(lock, ""));
    expect(await resumeRun({ ...r.opts(), prompter: p }), text(r)).toBe(1);
    rmSync(lock);
    const saved = readFileSync(join(r.dir, patchRel(r)), "utf8");
    // The reset as step 3 makes it; the run file still says gate:limit.
    git(r.dir, "reset", "-q", "--hard", base(r));
    git(r.dir, "clean", "-fdq", "-e", ".claude/tmp");
    r.out.length = 0;
    expect(await resumeRun({ ...r.opts() }), text(r)).toBe(3);
    expectDeferredThenT2(r, "later");
    expect(readFileSync(join(r.dir, patchRel(r)), "utf8")).toBe(saved);
    expectPatchHoldsT1(r);
  });
});

describe("defer1: what the patch and the reset hold", () => {
  it("defer1 AC-14: untracked files and commits above the base are in the patch and gone from the tree and the branch; .claude/tmp/ and the spec file are kept", async () => {
    const r = repo();
    await toBlockedT1(r, [impl({ status: "BLOCKED", report: "T2 stuck" })]);
    write(r.dir, "partial.txt", "committed part\n");
    git(r.dir, "add", "partial.txt");
    git(r.dir, "commit", "-q", "-m", "feat(b1): a partial step");
    const partial = sh(r.dir, "rev-parse", "HEAD");
    write(r.dir, "src/new/deep.txt", "deep\n");
    const spec = `${readFileSync(join(r.dir, SPEC_PATH), "utf8")}\nA human note.\n`;
    write(r.dir, SPEC_PATH, spec);
    write(r.dir, ".claude/tmp/B1/keep.txt", "kept\n");
    expect(await resumeRun({ ...r.opts({ gate: ["d later"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", returnTo: "implement:T2" });
    const patch = readFileSync(join(r.dir, patchRel(r)), "utf8");
    for (const f of ["hello.txt", "README.md", "partial.txt", "src/new/deep.txt"]) expect(patch).toContain(`b/${f}`);
    expect(patch).not.toContain("SPEC.md");
    expect(patch).not.toContain(".claude/tmp");
    expect(sh(r.dir, "rev-parse", "HEAD")).not.toBe(partial);
    expect(sh(r.dir, "rev-parse", "HEAD")).toBe(base(r));
    expect(sh(r.dir, "branch", "--contains", partial)).toBe("");
    for (const f of ["hello.txt", "partial.txt", "src/new/deep.txt"]) expect(existsSync(join(r.dir, f))).toBe(false);
    expect(readFileSync(join(r.dir, "README.md"), "utf8")).toBe("# demo\n");
    expect(readFileSync(join(r.dir, SPEC_PATH), "utf8")).toBe(spec);
    expect(readFileSync(join(r.dir, ".claude/tmp/B1/keep.txt"), "utf8")).toBe("kept\n");
    // The patch gives all of it back on T1's base.
    git(r.dir, "checkout", "-q", SPEC_PATH);
    git(r.dir, "checkout", "-q", "--detach", base(r));
    git(r.dir, "apply", join(r.dir, patchRel(r)));
    expect(readFileSync(join(r.dir, "partial.txt"), "utf8")).toBe("committed part\n");
    expect(readFileSync(join(r.dir, "src/new/deep.txt"), "utf8")).toBe("deep\n");
    expect(readFileSync(join(r.dir, "hello.txt"), "utf8")).toBe("hello\n");
  });

  it("defer1 AC-14: an empty task diff gives patch null and no patch file", async () => {
    const r = repo();
    await toBlockedT1(r, [impl({ status: "BLOCKED", report: "T2 stuck" })], {});
    expect(await resumeRun({ ...r.opts({ gate: ["d nothing done"] }) }), text(r)).toBe(3);
    expect(r.run()).toMatchObject({ next: "gate:limit", returnTo: "implement:T2" });
    expect(t1(r).deferred).toMatchObject({ reason: "nothing done", limitReason: "blocked", patch: null });
    expect(existsSync(join(r.dir, patchRel(r)))).toBe(false);
  });
});
